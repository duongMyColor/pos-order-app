/**
 * Bán hàng — EP-11, EP-14, EP-15, EP-16, EP-17 (backend/12) + features/pos-order.md, payment.md,
 * customer-loyalty.md, inventory.md. Luồng ARC-04: kiểm quyền → số thứ tự từ StoreHub → 1 batch D1 nguyên tử.
 */
import { and, desc, eq, inArray, isNull, sql } from 'drizzle-orm';
import { Hono, type Context } from 'hono';
import {
  businessDate,
  CartClearedRequest,
  computeTotals,
  DeliveryOrderRequest,
  ErrorCode,
  formatDateTime,
  formatVnd,
  formatWeight,
  LIMITS,
  OrderCreateRequest,
  OrderItemsAddRequest,
  OrderPayRequest,
  OrderVoidRequest,
  paymentCode,
  phoneSchema,
  POINTS,
  PreorderRequest,
  sameLineKey,
  subtotalOf,
  TableMoveRequest,
  TableOrderRequest,
  uuidv7,
  type CartLine,
  type HubEvent,
  type OrderChannel,
  type PaymentInput,
  type QuickOrderRequest,
} from '@pos/shared';
import { z } from 'zod';
import type { AppEnv } from '../env';
import { schema } from '../db/client';
import { body, err, iso, now } from '../lib/http';
import { consumeApprover, denyDisplay, permLevel, requirePerm, requireSession } from '../middleware/auth';
import { idempotent } from '../middleware/idempotency';
import { AuditType, auditStmt } from '../services/audit';
import { assertBookOpen } from '../services/books-lock';
import { loadCatalog, unitSellable, type Catalog } from '../services/catalog';
import {
  assertStock,
  customerPromoUses,
  customerStmts,
  itemInserts,
  kitchenJobs,
  milestoneGiftPrice,
  pointsEarnedOf,
  priceLines,
  printJobInserts,
  promoUsedStmt,
  receiptJob,
  resolveLines,
  stockDeductStmts,
  stockNeed,
  toReceiptLines,
  type Job,
  type Line,
} from '../services/order-core';
import { hub, type PrintJobMsg } from '../services/hub';
import { buildKitchen, buildReceipt, channelLabel, type ReceiptData, type ReceiptLine } from '../services/print';

const s = schema;
export const orderRoutes = new Hono<AppEnv>();
orderRoutes.use('*', requireSession, denyDisplay);

const CLOCK_SKEW_MS = 5 * 60_000;

/** Ngày đã khóa sổ không sửa được (DB-10). */
const assertDayOpen = assertBookOpen;

// ---------------------------------------------------------------- EP-11 Tạo đơn (4 loại — pos-order.md)
type Ctx = {
  c: Context<AppEnv>;
  db: AppEnv['Variables']['db'];
  device: AppEnv['Variables']['device'];
  me: AppEnv['Variables']['session'];
  storeId: string;
  serverNow: number;
  createdAt: number;
  day: string;
  catalog: Catalog;
  store: typeof s.stores.$inferSelect;
  shift: typeof s.shifts.$inferSelect | undefined;
};

async function createOrder(c: Context<AppEnv>, req: OrderCreateRequest) {
  if (c.req.header('Idempotency-Key') !== req.id) throw err.bad('Idempotency-Key phải là id đơn');
  if (req.type === 'preorder' && permLevel(c, 'pos.preorder') !== 'yes') throw err.forbidden('PERM_REQUIRED:pos.preorder', 'Bạn không có quyền nhận đơn hẹn');
  const db = c.get('db');
  const device = c.get('device');
  const storeId = device.store_id;
  const serverNow = now();
  // OFF-05: đơn offline giữ giờ POS; đơn online dùng giờ server.
  const createdAt = req.type === 'quick' && req.offline ? Date.parse(req.created_at) : serverNow;
  const day = businessDate(createdAt);
  await assertDayOpen(c, day);
  const [catalog, store, shift] = await Promise.all([
    loadCatalog(db, storeId),
    db.select().from(s.stores).where(eq(s.stores.id, storeId)).get(),
    db.select().from(s.shifts).where(and(eq(s.shifts.store_id, storeId), isNull(s.shifts.closed_at))).orderBy(desc(s.shifts.opened_at)).get(),
  ]);
  if (!store) throw err.notFound('Không tìm thấy quán');
  const x: Ctx = { c, db, device, me: c.get('session'), storeId, serverNow, createdAt, day, catalog, store, shift };
  switch (req.type) {
    case 'quick':
      return createQuick(x, req);
    case 'table':
      return createTable(x, req);
    case 'preorder':
      return createPreorder(x, req);
    case 'delivery':
      return createDelivery(x, req);
  }
}

orderRoutes.post('/orders', requirePerm('pos.sell'), idempotent, async (c) => createOrder(c, await body(c, OrderCreateRequest)));
// EP-19: tạo đơn hẹn (cùng luồng EP-11, type = preorder).
orderRoutes.post('/preorders', requirePerm('pos.sell'), idempotent, async (c) => createOrder(c, await body(c, PreorderRequest)));

/** Bán nhanh (counter / dine_in): trả trước luôn → in HĐ + phiếu bếp → trừ kho. */
async function createQuick(x: Ctx, req: QuickOrderRequest) {
  const { c, db, device, me, storeId, serverNow, createdAt, day, catalog, store, shift } = x;
  const at = Date.parse(req.created_at);
  const clockSkew = Math.abs(at - serverNow) > CLOCK_SKEW_MS && !req.offline;
  // shift-cashier.md: chưa mở ca → POS không thu tiền được. Đơn offline đã thu thật nên vẫn nhận.
  if (!shift && !req.offline) throw err.conflict(ErrorCode.SHIFT_NOT_OPEN, 'Chưa mở ca, chưa thu tiền được');
  const customer = req.customer_id ? await db.select().from(s.customers).where(and(eq(s.customers.id, req.customer_id), eq(s.customers.store_id, storeId))).get() : undefined;
  if (req.customer_id && !customer) throw err.notFound('Không tìm thấy khách hàng');

  const channel: OrderChannel = req.is_dine_in ? 'dine_in' : 'counter';
  const lines = resolveLines(catalog, req.lines, { offline: req.offline });
  const { totals, giftLines } = priceLines(catalog, lines, {
    at: createdAt,
    channel,
    customer: customer ?? null,
    allowRedeem: !req.offline,
    milestoneGiftPrice: milestoneGiftPrice(catalog, store.milestone_gift_item_id),
    promoUses: await customerPromoUses(db, storeId, customer?.id, catalog),
  });
  const mismatch = totals.subtotal !== req.expected.subtotal || totals.total !== req.expected.total || totals.points_used !== req.expected.points_used;
  if (mismatch && !req.offline) {
    throw err.rule(ErrorCode.TOTAL_MISMATCH, 'Giá trên máy đã cũ, vui lòng tải lại menu', { server: { subtotal: totals.subtotal, total: totals.total, points_used: totals.points_used } });
  }
  // OFF-06: đơn offline lệch giá vẫn nhận theo số tiền đã thu thật, gắn cờ price_mismatch.
  const finalLines = mismatch ? lines : [...lines, ...giftLines];
  const total = mismatch ? req.expected.total : totals.total;
  const subtotal = mismatch ? req.expected.subtotal : totals.subtotal;
  const pointsUsed = mismatch ? 0 : totals.points_used;
  const pointsDiscount = mismatch ? 0 : totals.points_discount;
  const promoDiscount = mismatch ? Math.max(0, subtotal - total) : totals.discount?.amount ?? 0;
  const pointsEarned = customer ? pointsEarnedOf(total) : 0;
  const pays = buildPayments(req.payment, total, req.id);

  const need = stockNeed(finalLines);
  if (!req.offline) assertStock(catalog, need);

  // Số thứ tự + mã đơn (RT-03, OFF-04)
  const nums = req.offline && req.queue_no != null
    ? { ...(await hub.seenQueue(c.env, storeId, day, req.queue_no)), queue_no: req.queue_no }
    : await hub.nextNumbers(c.env, storeId, day, true);
  const code = orderCode(day, nums.seq);
  const who = { id: me.staff_id, name: me.staff_name };
  const chLabel = channelLabel('counter', req.is_dine_in);
  const rLines = toReceiptLines(finalLines);
  const pointsAfter = customer ? customer.total_points - customer.used_points - pointsUsed + pointsEarned : 0;
  const discountLabel = mismatch ? 'Giảm giá' : totals.discount?.label ?? null;
  const jobs: Job[] = [
    receiptJob(req.id, {
      store: { name: store.name, address: store.address, phone: store.phone },
      code,
      queue_no: nums.queue_no,
      at: createdAt,
      cashier: me.staff_name,
      channel_label: chLabel,
      lines: rLines,
      subtotal,
      discount: promoDiscount,
      discount_label: discountLabel,
      points_used: pointsUsed,
      points_discount: pointsDiscount,
      total,
      payments: pays.map((p) => ({ method: p.method, amount: p.amount, received: p.received, change: p.change })),
      customer: customer ? { phone: customer.phone, points_earned: pointsEarned, points_after: pointsAfter } : null,
    }, serverNow),
    ...kitchenJobs(catalog, req.id, rLines, { queue_no: nums.queue_no, code, at: createdAt, channel_label: chLabel, is_dine_in: req.is_dine_in }, serverNow),
  ];

  const discountTypes = [totals.discount && !mismatch ? totals.discount.kind : mismatch && promoDiscount ? 'promo' : null, pointsUsed ? 'points' : null].filter(Boolean);
  const stmts: any[] = [
    db.insert(s.orders).values({
      id: req.id,
      store_id: storeId,
      business_date: day,
      code,
      type: 'quick',
      channel,
      customer_id: customer?.id ?? null,
      phone: customer?.phone ?? null,
      is_dine_in: req.is_dine_in,
      queue_no: nums.queue_no,
      status: 'paid',
      subtotal,
      discount: promoDiscount + pointsDiscount,
      discount_type: discountTypes.join('+') || null,
      discount_ref: mismatch ? null : totals.discount?.ref ?? null,
      discount_label: discountLabel,
      points_used: pointsUsed,
      points_discount: pointsDiscount,
      points_earned: pointsEarned,
      total,
      method: req.payment.method,
      mix: req.payment.method === 'mix' ? JSON.stringify({ cash: total - req.payment.qr_amount, qr: req.payment.qr_amount }) : null,
      shift_id: shift?.id ?? null,
      staff_id: me.staff_id,
      device_id: device.id,
      price_mismatch: mismatch,
      synced_at: req.offline ? serverNow : null,
      created_at: createdAt,
      updated_at: serverNow,
    }),
    ...itemInserts(db, storeId, req.id, finalLines, createdAt, serverNow, { status: 'new', deducted: true }),
    ...paymentInserts(db, storeId, req.id, day, shift?.id ?? null, pays, pointsUsed, me.staff_id, createdAt, serverNow),
    ...stockDeductStmts(db, storeId, need, serverNow),
    ...printJobInserts(db, storeId, jobs, serverNow),
    ...promoUsedStmt(db, storeId, mismatch ? null : totals.discount?.ref, serverNow),
    auditStmt(db, { store_id: storeId, type: AuditType.PAYMENT, at: createdAt, staff: who, device_id: device.id, order_id: req.id, order_code: code, amount: total, reason: pays.map((p) => `${p.method}:${p.amount}`).join(', '), data: req.offline ? { offline: true, synced_at: serverNow } : undefined }),
  ];
  if (customer) {
    stmts.push(...customerStmts(db, storeId, customer, req.id, { points_used: pointsUsed, points_earned: pointsEarned, total, at: createdAt, t: serverNow }));
    if (pointsUsed) stmts.push(auditStmt(db, { store_id: storeId, type: AuditType.POINTS_REDEEM, at: createdAt, staff: who, order_id: req.id, order_code: code, amount: pointsDiscount, reason: `${pointsUsed} điểm` }));
  }
  // Nhật ký #8: KM, điểm máy tự áp — để kiểm tra.
  if (totals.discount && !mismatch) {
    stmts.push(auditStmt(db, { store_id: storeId, type: AuditType.AUTO_DISCOUNT, at: createdAt, staff: who, order_id: req.id, order_code: code, amount: totals.discount.value, reason: totals.discount.label }));
  }
  if (mismatch || clockSkew) {
    stmts.push(auditStmt(db, {
      store_id: storeId, type: AuditType.PRICE_MISMATCH, at: serverNow, staff: who, device_id: device.id, order_id: req.id, order_code: code, amount: total,
      reason: mismatch ? 'Giá POS lệch giá server khi đồng bộ offline' : 'Giờ máy POS lệch > 5 phút',
      data: { pos: req.expected, server: { subtotal: totals.subtotal, total: totals.total, points_used: totals.points_used }, pos_time: req.created_at },
    }));
  }
  await db.batch(stmts as [any, ...any[]]);

  const events: HubEvent[] = [
    {
      type: 'order.paid',
      data: {
        order_id: req.id,
        code,
        queue_no: nums.queue_no,
        is_dine_in: req.is_dine_in,
        total,
        customer: customer ? { name: customer.name, is_new: customer.visits === 0, points_earned: pointsEarned, points_after: pointsAfter, visits: customer.visits + 1 } : null,
      },
    },
    ...stockEvents(catalog, need),
  ];
  afterWrite(c, storeId, events, jobs);
  return c.json(
    {
      order: { id: req.id, code, queue_no: nums.queue_no, status: 'paid', subtotal, discount: promoDiscount, discount_label: discountLabel, points_used: pointsUsed, points_discount: pointsDiscount, total, created_at: iso(createdAt), price_mismatch: mismatch },
      change: pays.find((p) => p.method === 'cash')?.change ?? null,
      customer: customer ? { id: customer.id, points_earned: pointsEarned, points_after: pointsAfter, visits: customer.visits + 1 } : null,
      gift_lines: giftLines.map((g) => ({ id: g.id, item_name: g.item_name, unit_name: g.unit_name, qty: g.qty })),
      print_jobs: jobs.map((j) => ({ id: j.job_id, type: j.type, station_id: j.station_id })),
      warnings: clockSkew ? ['CLOCK_SKEW'] : [],
    },
    201,
  );
}

/** Mở bàn (pos-order.md loại 2, DESIGN 3.2): gửi bếp, trừ kho ngay; chưa thanh toán; không gọi số. */
async function createTable(x: Ctx, req: z.infer<typeof TableOrderRequest>) {
  const { c, db, device, me, storeId, serverNow, day, catalog } = x;
  const table = await db.select().from(s.tables).where(and(eq(s.tables.store_id, storeId), eq(s.tables.id, req.table_id))).get();
  if (!table) throw err.notFound('Không tìm thấy bàn');
  await assertTableFree(db, storeId, table.id);
  const lines = resolveLines(catalog, req.lines, { offline: false });
  const need = stockNeed(lines);
  assertStock(catalog, need);
  const nums = await hub.nextNumbers(c.env, storeId, day, false);
  const code = orderCode(day, nums.seq);
  const subtotal = subtotalOf(lines);
  const label = `Bàn ${table.name}`;
  const jobs = kitchenJobs(catalog, req.id, toReceiptLines(lines), { queue_no: null, code, at: serverNow, channel_label: label, is_dine_in: true }, serverNow);
  await db.batch([
    db.insert(s.orders).values({
      id: req.id, store_id: storeId, business_date: day, code, type: 'table', channel: 'table', table_id: table.id, is_dine_in: true,
      queue_no: null, status: 'new', subtotal, total: subtotal, shift_id: x.shift?.id ?? null, staff_id: me.staff_id, device_id: device.id,
      created_at: serverNow, updated_at: serverNow,
    }),
    ...itemInserts(db, storeId, req.id, lines, serverNow, serverNow, { status: 'new', deducted: true }),
    ...stockDeductStmts(db, storeId, need, serverNow),
    ...printJobInserts(db, storeId, jobs, serverNow),
  ] as [any, ...any[]]);
  afterWrite(c, storeId, [{ type: 'order.updated', data: { order_id: req.id, type: 'table' } }, ...stockEvents(catalog, need)], jobs);
  return c.json({ order: { id: req.id, code, status: 'new', table_id: table.id, subtotal, total: subtotal, created_at: iso(serverNow) }, print_jobs: jobs.map((j) => ({ id: j.job_id, type: j.type, station_id: j.station_id })) }, 201);
}

/** Đơn hẹn (preorder.md): Đã đặt / Đã cọc. Chưa trừ kho, chưa in bếp — làm khi "Gửi bếp". */
async function createPreorder(x: Ctx, req: z.infer<typeof PreorderRequest>) {
  const { c, db, device, me, storeId, serverNow, day, catalog, shift } = x;
  const pickup = Date.parse(req.pickup_at);
  if (pickup < serverNow - 5 * 60_000) throw err.bad('Giờ hẹn đã qua');
  const customer = req.customer_id ? await db.select().from(s.customers).where(and(eq(s.customers.id, req.customer_id), eq(s.customers.store_id, storeId))).get() : undefined;
  if (req.customer_id && !customer) throw err.notFound('Không tìm thấy khách hàng');
  const lines = resolveLines(catalog, req.lines, { offline: false });
  // Giá dự kiến (KM/điểm áp lại khi khách lấy và thanh toán).
  const { totals } = priceLines(catalog, lines, { at: pickup, channel: 'preorder', customer: null, allowRedeem: false, milestoneGiftPrice: null, promoUses: {} });
  if (totals.subtotal !== req.expected.subtotal || totals.total !== req.expected.total) {
    throw err.rule(ErrorCode.TOTAL_MISMATCH, 'Giá trên máy đã cũ, vui lòng tải lại menu', { server: { subtotal: totals.subtotal, total: totals.total } });
  }
  const dep = req.deposit;
  if (dep) {
    if (!shift) throw err.conflict(ErrorCode.SHIFT_NOT_OPEN, 'Chưa mở ca, chưa thu cọc được');
    if (dep.amount <= 0 || dep.amount > totals.total) throw err.bad('Tiền cọc phải lớn hơn 0 và không quá tổng đơn');
    if (dep.method === 'cash' && dep.received < dep.amount) throw err.rule(ErrorCode.CASH_NOT_ENOUGH, 'Khách đưa chưa đủ tiền cọc');
  }
  const nums = await hub.nextNumbers(c.env, storeId, day, false);
  const code = orderCode(day, nums.seq);
  const who = { id: me.staff_id, name: me.staff_name };
  const stmts: any[] = [
    db.insert(s.orders).values({
      id: req.id, store_id: storeId, business_date: day, code, type: 'preorder', channel: 'preorder',
      customer_id: customer?.id ?? null, customer_name: req.customer_name, phone: req.phone ?? customer?.phone ?? null,
      pickup_at: pickup, note: req.note || null, deposit: dep?.amount ?? null, deposit_method: dep?.method ?? null,
      is_dine_in: false, queue_no: null, status: 'new', subtotal: totals.subtotal, discount: totals.discount?.amount ?? 0,
      discount_label: totals.discount?.label ?? null, total: totals.total, shift_id: shift?.id ?? null, staff_id: me.staff_id, device_id: device.id,
      created_at: serverNow, updated_at: serverNow,
    }),
    ...itemInserts(db, storeId, req.id, lines, serverNow, serverNow, { status: 'new', deducted: false }),
  ];
  if (dep) {
    stmts.push(
      db.insert(s.payments).values({
        id: uuidv7(serverNow), store_id: storeId, business_date: day, order_id: req.id, shift_id: shift?.id ?? null, method: dep.method, amount: dep.amount,
        received: dep.method === 'cash' ? dep.received : null, change: dep.method === 'cash' ? dep.received - dep.amount : null,
        qr_code: dep.method === 'qr' ? paymentCode(req.id) : null, is_deposit: true, staff_id: me.staff_id, created_at: serverNow, updated_at: serverNow,
      }),
      auditStmt(db, { store_id: storeId, type: AuditType.PAYMENT, at: serverNow, staff: who, device_id: device.id, order_id: req.id, order_code: code, amount: dep.amount, reason: `Cọc đơn hẹn: ${dep.method}` }),
    );
  }
  await db.batch(stmts as [any, ...any[]]);
  afterWrite(c, storeId, [{ type: 'order.updated', data: { order_id: req.id, type: 'preorder' } }], []);
  return c.json({
    order: { id: req.id, code, status: 'new', pickup_at: iso(pickup), subtotal: totals.subtotal, total: totals.total, deposit: dep?.amount ?? 0, created_at: iso(serverNow) },
    change: dep?.method === 'cash' ? dep.received - dep.amount : null,
    qr_code: dep?.method === 'qr' ? paymentCode(req.id) : null,
  }, 201);
}

/** Giao hàng Grab/Shopee (delivery.md): giá kênh, app trả (quỹ app, không vào két), chỉ in phiếu bếp. */
async function createDelivery(x: Ctx, req: z.infer<typeof DeliveryOrderRequest>) {
  const { c, db, device, me, storeId, serverNow, day, catalog, shift } = x;
  const lines = resolveLines(catalog, req.lines, { offline: false, source: req.source });
  const { totals, giftLines } = priceLines(catalog, lines, { at: serverNow, channel: 'delivery', source: req.source, customer: null, allowRedeem: false, milestoneGiftPrice: null, promoUses: {} });
  if (totals.subtotal !== req.expected.subtotal || totals.total !== req.expected.total) {
    throw err.rule(ErrorCode.TOTAL_MISMATCH, 'Giá trên máy đã cũ, vui lòng tải lại menu', { server: { subtotal: totals.subtotal, total: totals.total } });
  }
  const finalLines = [...lines, ...giftLines];
  const need = stockNeed(finalLines);
  assertStock(catalog, need);
  const nums = await hub.nextNumbers(c.env, storeId, day, false);
  const code = orderCode(day, nums.seq);
  const label = `${req.source} #${req.app_code}`;
  const jobs = kitchenJobs(catalog, req.id, toReceiptLines(finalLines), { queue_no: null, code, at: serverNow, channel_label: label, is_dine_in: false }, serverNow);
  const who = { id: me.staff_id, name: me.staff_name };
  await db.batch([
    db.insert(s.orders).values({
      id: req.id, store_id: storeId, business_date: day, code, type: 'delivery', channel: 'delivery', source: req.source, app_code: req.app_code,
      customer_name: req.customer_name, phone: req.phone ?? null, address: req.address?.trim() || null,
      is_dine_in: false, queue_no: null, status: 'paid', subtotal: totals.subtotal,
      discount: totals.discount?.amount ?? 0, discount_type: totals.discount?.kind ?? null, discount_ref: totals.discount?.ref ?? null,
      discount_label: totals.discount?.label ?? null, total: totals.total, method: 'app', shift_id: shift?.id ?? null, staff_id: me.staff_id, device_id: device.id,
      created_at: serverNow, updated_at: serverNow,
    }),
    ...itemInserts(db, storeId, req.id, finalLines, serverNow, serverNow, { status: 'new', deducted: true }),
    db.insert(s.payments).values({ id: uuidv7(serverNow), store_id: storeId, business_date: day, order_id: req.id, shift_id: shift?.id ?? null, method: 'app', amount: totals.total, staff_id: me.staff_id, created_at: serverNow, updated_at: serverNow }),
    ...stockDeductStmts(db, storeId, need, serverNow),
    ...printJobInserts(db, storeId, jobs, serverNow),
    ...promoUsedStmt(db, storeId, totals.discount?.ref, serverNow),
    auditStmt(db, { store_id: storeId, type: AuditType.PAYMENT, at: serverNow, staff: who, device_id: device.id, order_id: req.id, order_code: code, amount: totals.total, reason: `app:${req.source} #${req.app_code}` }),
  ] as [any, ...any[]]);
  afterWrite(c, storeId, [{ type: 'order.updated', data: { order_id: req.id, type: 'delivery' } }, ...stockEvents(catalog, need)], jobs);
  return c.json({ order: { id: req.id, code, status: 'paid', subtotal: totals.subtotal, total: totals.total, created_at: iso(serverNow) }, print_jobs: jobs.map((j) => ({ id: j.job_id, type: j.type, station_id: j.station_id })) }, 201);
}

// ---------------------------------------------------------------- Phần chung
const orderCode = (day: string, seq: number) => `${day.replace(/-/g, '')}-${String(seq).padStart(3, '0')}`;

type Pay = { method: 'cash' | 'qr'; amount: number; received: number | null; change: number | null; qr_code: string | null };
/** payment.md: tiền mặt (đủ tiền mới xác nhận), QR (NV bấm "Đã nhận đủ"), mix. */
function buildPayments(p: PaymentInput, total: number, orderId: string): Pay[] {
  if (p.method === 'cash') {
    if (p.received < total) throw err.rule(ErrorCode.CASH_NOT_ENOUGH, 'Khách đưa chưa đủ tiền');
    return [{ method: 'cash', amount: total, received: p.received, change: p.received - total, qr_code: null }];
  }
  if (p.method === 'qr') return [{ method: 'qr', amount: total, received: null, change: null, qr_code: paymentCode(orderId) }];
  if (p.qr_amount <= 0 || p.qr_amount >= total) throw err.bad('Số tiền QR phải nhỏ hơn tổng đơn');
  const cashPart = total - p.qr_amount;
  if (p.received < cashPart) throw err.rule(ErrorCode.CASH_NOT_ENOUGH, 'Khách đưa chưa đủ phần tiền mặt');
  return [
    { method: 'qr', amount: p.qr_amount, received: null, change: null, qr_code: paymentCode(orderId) },
    { method: 'cash', amount: cashPart, received: p.received, change: p.received - cashPart, qr_code: null },
  ];
}

function paymentInserts(db: Ctx['db'], storeId: string, orderId: string, day: string, shiftId: string | null, pays: Pay[], pointsUsed: number, staffId: string, at: number, t: number) {
  return pays.map((p) =>
    db.insert(s.payments).values({
      id: uuidv7(at), store_id: storeId, business_date: day, order_id: orderId, shift_id: shiftId, method: p.method, amount: p.amount,
      received: p.received, change: p.change, qr_code: p.qr_code, points_redeemed: pointsUsed || null, staff_id: staffId, created_at: at, updated_at: t,
    }),
  );
}

function stockEvents(catalog: Catalog, need: Map<string, number>): HubEvent[] {
  const ev: HubEvent[] = [];
  for (const [pid, grams] of need) {
    const prod = catalog.stock.find((p) => p.id === pid);
    if (prod) ev.push({ type: 'stock.changed', data: { product_id: pid, qty: prod.qty - grams, off: prod.off } });
  }
  return ev;
}

/** Việc phụ chạy sau (API-09): phát sự kiện + đẩy lệnh in. */
function afterWrite(c: Context<AppEnv>, storeId: string, events: HubEvent[], jobs: Job[]) {
  c.executionCtx.waitUntil(
    Promise.allSettled([
      events.length ? hub.broadcast(c.env, storeId, events) : Promise.resolve(),
      jobs.length ? hub.pushPrint(c.env, storeId, jobs.map(({ job_id, order_id, payload }) => ({ job_id, order_id, payload }))) : Promise.resolve(),
    ]),
  );
}

async function loadOrder(c: Context<AppEnv>) {
  const o = await c.get('db').select().from(s.orders).where(and(eq(s.orders.id, c.req.param('id')!), eq(s.orders.store_id, c.get('device').store_id))).get();
  if (!o) throw err.notFound('Không tìm thấy đơn');
  return o;
}

async function assertTableFree(db: Ctx['db'], storeId: string, tableId: string) {
  const busy = await db.select({ id: s.orders.id }).from(s.orders).where(and(eq(s.orders.store_id, storeId), eq(s.orders.table_id, tableId), eq(s.orders.type, 'table'), eq(s.orders.status, 'new'))).get();
  if (busy) throw err.conflict('TABLE_BUSY', 'Bàn đang có khách — chọn bàn này để thêm món');
}

const itemToLine = (i: typeof s.orderItems.$inferSelect): CartLine => ({
  id: i.id, item_id: i.item_id, unit_id: i.unit_id, item_name: i.item_name, unit_name: i.unit_name, qty: i.qty, unit_price: i.unit_price, options: JSON.parse(i.options_json), note: i.note,
});

// ---------------------------------------------------------------- EP-12 Thêm món vào bàn đang mở
orderRoutes.post('/orders/:id/items', requirePerm('pos.sell'), idempotent, async (c) => {
  const req = await body(c, OrderItemsAddRequest);
  const db = c.get('db');
  const storeId = c.get('device').store_id;
  const o = await loadOrder(c);
  if (o.type !== 'table' || o.status !== 'new') throw err.conflict(ErrorCode.CONFLICT, 'Chỉ thêm món vào bàn đang mở');
  const t = now();
  const catalog = await loadCatalog(db, storeId);
  const lines = resolveLines(catalog, req.lines, { offline: false });
  const need = stockNeed(lines);
  assertStock(catalog, need);
  const table = o.table_id ? await db.select().from(s.tables).where(and(eq(s.tables.store_id, storeId), eq(s.tables.id, o.table_id))).get() : undefined;
  const add = subtotalOf(lines);
  // printing.md "Quy tắc in": thêm món vào bàn → phiếu bếp (món mới).
  const jobs = kitchenJobs(catalog, o.id, toReceiptLines(lines), { queue_no: null, code: o.code, at: t, channel_label: `Bàn ${table?.name ?? o.table_id} · thêm món`, is_dine_in: true }, t);
  await db.batch([
    ...itemInserts(db, storeId, o.id, lines, t, t, { status: 'new', deducted: true }),
    db.update(s.orders).set({ subtotal: sql`${s.orders.subtotal} + ${add}`, total: sql`${s.orders.total} + ${add}`, updated_at: t }).where(eq(s.orders.id, o.id)),
    ...stockDeductStmts(db, storeId, need, t),
    ...printJobInserts(db, storeId, jobs, t),
  ] as [any, ...any[]]);
  afterWrite(c, storeId, [{ type: 'order.updated', data: { order_id: o.id, type: 'table' } }, ...stockEvents(catalog, need)], jobs);
  return c.json({ ok: true, added: add, print_jobs: jobs.map((j) => ({ id: j.job_id, type: j.type, station_id: j.station_id })) }, 201);
});

// ---------------------------------------------------------------- Chuyển bàn
orderRoutes.post('/orders/:id/move', requirePerm('pos.sell'), async (c) => {
  const req = await body(c, TableMoveRequest);
  const db = c.get('db');
  const storeId = c.get('device').store_id;
  const o = await loadOrder(c);
  if (o.type !== 'table' || o.status !== 'new') throw err.conflict(ErrorCode.CONFLICT, 'Chỉ chuyển bàn đang mở');
  const table = await db.select().from(s.tables).where(and(eq(s.tables.store_id, storeId), eq(s.tables.id, req.table_id))).get();
  if (!table) throw err.notFound('Không tìm thấy bàn');
  if (table.id === o.table_id) return c.json({ ok: true });
  await assertTableFree(db, storeId, table.id);
  const t = now();
  await db.update(s.orders).set({ table_id: table.id, updated_at: t }).where(eq(s.orders.id, o.id)).run();
  afterWrite(c, storeId, [{ type: 'order.updated', data: { order_id: o.id, type: 'table' } }], []);
  return c.json({ ok: true });
});

// ---------------------------------------------------------------- Đơn hẹn: Gửi bếp (in phiếu bếp + trừ kho)
async function sendPreorderToKitchen(c: Context<AppEnv>, o: typeof s.orders.$inferSelect, catalog: Catalog, t: number) {
  const db = c.get('db');
  const storeId = o.store_id;
  const items = (await db.select().from(s.orderItems).where(eq(s.orderItems.order_id, o.id)).all()).filter((i) => i.status !== 'void' && !i.stock_deducted);
  const lines: Line[] = items.map((i) => {
    const unit = catalog.units.find((u) => u.id === i.unit_id);
    const item = catalog.items.find((x) => x.id === i.item_id);
    return { ...itemToLine(i), station_id: i.station_id ?? item?.station_id ?? null, stock: unit?.stock ?? [] };
  });
  const need = stockNeed(lines);
  assertStock(catalog, need);
  const pickup = o.pickup_at ? formatDateTime(o.pickup_at).slice(-5) : '';
  const jobs = kitchenJobs(catalog, o.id, toReceiptLines(lines), { queue_no: null, code: o.code, at: t, channel_label: `Hẹn ${pickup} · ${o.customer_name ?? ''}`, is_dine_in: false, note: o.note }, t);
  const stmts: any[] = [
    ...stockDeductStmts(db, storeId, need, t),
    ...printJobInserts(db, storeId, jobs, t),
    db.update(s.orderItems).set({ status: 'cooking', stock_deducted: true, updated_at: t }).where(and(eq(s.orderItems.order_id, o.id), eq(s.orderItems.stock_deducted, false), sql`${s.orderItems.status} <> 'void'`)),
    db.update(s.orders).set({ kitchen_at: t, updated_at: t }).where(eq(s.orders.id, o.id)),
  ];
  return { stmts, jobs, need };
}

orderRoutes.post('/orders/:id/kitchen', requirePerm('pos.sell'), async (c) => {
  const o = await loadOrder(c);
  if (o.type !== 'preorder' || o.status !== 'new') throw err.conflict(ErrorCode.CONFLICT, 'Chỉ gửi bếp đơn hẹn đang chờ');
  if (o.kitchen_at) throw err.conflict(ErrorCode.CONFLICT, 'Đơn đã gửi bếp');
  const t = now();
  const catalog = await loadCatalog(c.get('db'), o.store_id);
  const { stmts, jobs, need } = await sendPreorderToKitchen(c, o, catalog, t);
  await c.get('db').batch(stmts as [any, ...any[]]);
  afterWrite(c, o.store_id, [{ type: 'order.updated', data: { order_id: o.id, type: 'preorder' } }, ...stockEvents(catalog, need)], jobs);
  return c.json({ ok: true, print_jobs: jobs.map((j) => ({ id: j.job_id, type: j.type, station_id: j.station_id })) });
});

// ---------------------------------------------------------------- EP-13 Thanh toán bàn / phần còn lại đơn hẹn
orderRoutes.post('/orders/:id/payments', requirePerm('pos.sell'), idempotent, async (c) => {
  const req = await body(c, OrderPayRequest);
  const db = c.get('db');
  const device = c.get('device');
  const me = c.get('session');
  const storeId = device.store_id;
  const o = await loadOrder(c);
  const isTable = o.type === 'table' && o.status === 'new';
  const isPre = o.type === 'preorder' && (o.status === 'new' || o.status === 'ready');
  if (!isTable && !isPre) throw err.conflict(ErrorCode.CONFLICT, 'Đơn này không cần thanh toán thêm');
  const t = now();
  const day = businessDate(t);
  await assertDayOpen(c, day);
  const [catalog, store, shift, items, customer] = await Promise.all([
    loadCatalog(db, storeId),
    db.select().from(s.stores).where(eq(s.stores.id, storeId)).get(),
    db.select().from(s.shifts).where(and(eq(s.shifts.store_id, storeId), isNull(s.shifts.closed_at))).orderBy(desc(s.shifts.opened_at)).get(),
    db.select().from(s.orderItems).where(eq(s.orderItems.order_id, o.id)).all(),
    req.customer_id ? db.select().from(s.customers).where(and(eq(s.customers.id, req.customer_id), eq(s.customers.store_id, storeId))).get() : Promise.resolve(undefined),
  ]);
  if (!store) throw err.notFound('Không tìm thấy quán');
  if (!shift) throw err.conflict(ErrorCode.SHIFT_NOT_OPEN, 'Chưa mở ca, chưa thu tiền được');
  if (req.customer_id && !customer) throw err.notFound('Không tìm thấy khách hàng');
  const live = items.filter((i) => i.status !== 'void');
  const lines: Line[] = live.map((i) => ({ ...itemToLine(i), station_id: i.station_id, stock: catalog.units.find((u) => u.id === i.unit_id)?.stock ?? [] }));
  // Áp KM, điểm lúc thanh toán (DESIGN 3.2 bước 3) — giá món giữ theo lúc gọi.
  const { totals, giftLines } = priceLines(catalog, lines, {
    at: t,
    channel: o.channel,
    customer: customer ?? null,
    allowRedeem: true,
    milestoneGiftPrice: milestoneGiftPrice(catalog, store.milestone_gift_item_id),
    promoUses: await customerPromoUses(db, storeId, customer?.id, catalog),
  });
  if (totals.subtotal !== req.expected.subtotal || totals.total !== req.expected.total || totals.points_used !== req.expected.points_used) {
    throw err.rule(ErrorCode.TOTAL_MISMATCH, 'Số tiền đã thay đổi, vui lòng tải lại đơn', { server: { subtotal: totals.subtotal, total: totals.total, points_used: totals.points_used } });
  }
  const paidBefore = (await db.select().from(s.payments).where(eq(s.payments.order_id, o.id)).all()).reduce((a, p) => a + p.amount, 0);
  const deposit = o.type === 'preorder' ? paidBefore : 0;
  const due = Math.max(0, totals.total - deposit);
  // Cọc dư (KM / điểm lúc lấy làm tổng < cọc) → trả lại khách.
  const excess = Math.max(0, deposit - totals.total);
  const excessMethod = req.excess_refund === 'ck' ? 'qr' : 'cash';
  const pays = due > 0 ? buildPayments(req.payment, due, o.id) : [];
  const pointsEarned = customer ? pointsEarnedOf(totals.total) : 0;
  const pointsAfter = customer ? customer.total_points - customer.used_points - totals.points_used + pointsEarned : 0;
  const who = { id: me.staff_id, name: me.staff_name };

  const stmts: any[] = [];
  const jobs: Job[] = [];
  let need = new Map<string, number>();
  // Đơn hẹn chưa gửi bếp → gửi luôn (in phiếu bếp + trừ kho).
  if (o.type === 'preorder' && !o.kitchen_at) {
    const k = await sendPreorderToKitchen(c, o, catalog, t);
    stmts.push(...k.stmts);
    jobs.push(...k.jobs);
    need = k.need;
  }
  // Món tặng thêm lúc thanh toán: vẫn gửi bếp, trừ kho.
  if (giftLines.length) {
    const gNeed = stockNeed(giftLines);
    assertStock(catalog, new Map([...gNeed].map(([k, v]) => [k, v + (need.get(k) ?? 0)])));
    for (const [k, v] of gNeed) need.set(k, (need.get(k) ?? 0) + v);
    stmts.push(...itemInserts(db, storeId, o.id, giftLines, t, t, { status: 'new', deducted: true }), ...stockDeductStmts(db, storeId, gNeed, t));
    jobs.push(...kitchenJobs(catalog, o.id, toReceiptLines(giftLines), { queue_no: null, code: o.code, at: t, channel_label: 'KM tặng', is_dine_in: o.is_dine_in }, t));
  }
  const table = o.table_id ? await db.select().from(s.tables).where(and(eq(s.tables.store_id, storeId), eq(s.tables.id, o.table_id))).get() : undefined;
  const info = o.type === 'table' ? [`Bàn: ${table?.name ?? o.table_id}`] : [`Hẹn: ${o.pickup_at ? formatDateTime(o.pickup_at) : ''}`, `Khách: ${o.customer_name ?? ''}`];
  if (excess) info.push(`Trả lại cọc dư: ${formatVnd(excess)} (${excessMethod === 'cash' ? 'tiền mặt' : 'chuyển khoản'})`);
  jobs.push(receiptJob(o.id, {
    store: { name: store.name, address: store.address, phone: store.phone },
    code: o.code,
    queue_no: null,
    at: t,
    cashier: me.staff_name,
    channel_label: channelLabel(o.channel, o.is_dine_in),
    info,
    lines: toReceiptLines([...lines, ...giftLines]),
    subtotal: totals.subtotal,
    discount: totals.discount?.amount ?? 0,
    discount_label: totals.discount?.label ?? null,
    points_used: totals.points_used,
    points_discount: totals.points_discount,
    total: totals.total,
    deposit: deposit || undefined,
    payments: pays.map((p) => ({ method: p.method, amount: p.amount, received: p.received, change: p.change })),
    customer: customer ? { phone: customer.phone, points_earned: pointsEarned, points_after: pointsAfter } : null,
  }, t));
  const method: 'cash' | 'qr' | 'mix' = pays.length === 2 ? 'mix' : pays[0]?.method ?? (o.deposit_method === 'qr' ? 'qr' : 'cash');
  stmts.push(
    db.update(s.orders).set({
      status: o.type === 'table' ? 'paid' : 'completed',
      subtotal: totals.subtotal,
      discount: (totals.discount?.amount ?? 0) + totals.points_discount,
      discount_type: [totals.discount?.kind, totals.points_used ? 'points' : null].filter(Boolean).join('+') || null,
      discount_ref: totals.discount?.ref ?? null,
      discount_label: totals.discount?.label ?? null,
      points_used: totals.points_used,
      points_discount: totals.points_discount,
      points_earned: pointsEarned,
      total: totals.total,
      method,
      mix: req.payment.method === 'mix' && pays.length === 2 ? JSON.stringify({ cash: pays[1]!.amount, qr: pays[0]!.amount }) : null,
      customer_id: customer?.id ?? o.customer_id,
      phone: customer?.phone ?? o.phone,
      shift_id: shift.id,
      closed_at: t,
      ready_at: o.ready_at ?? t,
      updated_at: t,
    }).where(eq(s.orders.id, o.id)),
    ...paymentInserts(db, storeId, o.id, day, shift.id, pays, totals.points_used, me.staff_id, t, t),
    ...printJobInserts(db, storeId, jobs, t),
    ...promoUsedStmt(db, storeId, totals.discount?.ref, t),
    auditStmt(db, { store_id: storeId, type: AuditType.PAYMENT, at: t, staff: who, device_id: device.id, order_id: o.id, order_code: o.code, amount: due, reason: pays.map((p) => `${p.method}:${p.amount}`).join(', ') || 'Đã cọc đủ' }),
    ...(excess
      ? [
          db.insert(s.payments).values({ id: uuidv7(t), store_id: storeId, business_date: day, order_id: o.id, shift_id: shift.id, method: excessMethod, amount: -excess, is_refund: true, staff_id: me.staff_id, created_at: t, updated_at: t }),
          auditStmt(db, { store_id: storeId, type: AuditType.REFUND, at: t, staff: who, device_id: device.id, order_id: o.id, order_code: o.code, amount: excess, reason: `Trả lại cọc dư đơn #${o.code}: ${excessMethod === 'cash' ? 'tiền mặt' : 'CK'}` }),
        ]
      : []),
  );
  if (o.type === 'preorder') stmts.push(db.update(s.orderItems).set({ status: 'served', updated_at: t }).where(and(eq(s.orderItems.order_id, o.id), sql`${s.orderItems.status} <> 'void'`)));
  if (customer) {
    stmts.push(...customerStmts(db, storeId, customer, o.id, { points_used: totals.points_used, points_earned: pointsEarned, total: totals.total, at: t, t }));
    if (totals.points_used) stmts.push(auditStmt(db, { store_id: storeId, type: AuditType.POINTS_REDEEM, at: t, staff: who, order_id: o.id, order_code: o.code, amount: totals.points_discount, reason: `${totals.points_used} điểm` }));
  }
  if (totals.discount) stmts.push(auditStmt(db, { store_id: storeId, type: AuditType.AUTO_DISCOUNT, at: t, staff: who, order_id: o.id, order_code: o.code, amount: totals.discount.value, reason: totals.discount.label }));
  await db.batch(stmts as [any, ...any[]]);
  afterWrite(c, storeId, [
    { type: 'order.updated', data: { order_id: o.id, type: o.type } },
    { type: 'order.paid', data: { order_id: o.id, code: o.code, queue_no: null, is_dine_in: o.is_dine_in, total: totals.total, customer: customer ? { name: customer.name, is_new: customer.visits === 0, points_earned: pointsEarned, points_after: pointsAfter, visits: customer.visits + 1 } : null } },
    ...stockEvents(catalog, need),
  ], jobs);
  return c.json({
    ok: true,
    order: { id: o.id, code: o.code, status: o.type === 'table' ? 'paid' : 'completed', total: totals.total, deposit, due, excess_refund: excess },
    change: pays.find((p) => p.method === 'cash')?.change ?? null,
    customer: customer ? { id: customer.id, points_earned: pointsEarned, points_after: pointsAfter, visits: customer.visits + 1 } : null,
    print_jobs: jobs.map((j) => ({ id: j.job_id, type: j.type, station_id: j.station_id })),
  });
});

// ---------------------------------------------------------------- EP-18 Sơ đồ bàn
orderRoutes.get('/tables', requirePerm('pos.sell'), async (c) => {
  const db = c.get('db');
  const storeId = c.get('device').store_id;
  const [areas, tables, open] = await db.batch([
    db.select().from(s.areas).where(eq(s.areas.store_id, storeId)),
    db.select().from(s.tables).where(eq(s.tables.store_id, storeId)),
    db.select().from(s.orders).where(and(eq(s.orders.store_id, storeId), eq(s.orders.type, 'table'), eq(s.orders.status, 'new'))),
  ]);
  const t = now();
  const items = open.length ? await db.select().from(s.orderItems).where(inArray(s.orderItems.order_id, open.map((o) => o.id))).all() : [];
  return c.json({
    areas: areas.map((a) => ({ id: a.id, name: a.name })),
    items: tables.map((tb) => {
      const o = open.find((x) => x.table_id === tb.id);
      return {
        id: tb.id,
        area_id: tb.area_id,
        name: tb.name,
        seats: tb.seats,
        order: o
          ? {
              id: o.id,
              code: o.code,
              subtotal: o.subtotal,
              opened_at: iso(o.created_at),
              minutes: Math.floor((t - o.created_at) / 60_000),
              // pos-order.md: bàn mở > 90 phút → cảnh báo.
              warn: t - o.created_at > LIMITS.TABLE_WARN_MINUTES * 60_000,
              lines: items.filter((i) => i.order_id === o.id).map((i) => ({ ...itemToLine(i), status: i.status })),
            }
          : null,
      };
    }),
  });
});

// ---------------------------------------------------------------- EP-19 Đơn hẹn
orderRoutes.get('/preorders', requirePerm('pos.sell'), async (c) => {
  const db = c.get('db');
  const storeId = c.get('device').store_id;
  const t = now();
  // Mặc định: đơn chưa hoàn tất + đơn trong 24h qua (preorder.md "Danh sách đơn hẹn trong ngày").
  const rows = await db
    .select()
    .from(s.orders)
    .where(and(eq(s.orders.store_id, storeId), eq(s.orders.type, 'preorder'), sql`(${s.orders.status} IN ('new','ready') OR ${s.orders.pickup_at} >= ${t - 24 * 3600_000})`))
    .orderBy(s.orders.pickup_at)
    .limit(300)
    .all();
  const ids = rows.map((o) => o.id);
  const items = ids.length ? await db.select().from(s.orderItems).where(inArray(s.orderItems.order_id, ids)).all() : [];
  const pays = ids.length ? await db.select().from(s.payments).where(inArray(s.payments.order_id, ids)).all() : [];
  return c.json({
    items: rows.map((o) => {
      const paid = pays.filter((p) => p.order_id === o.id && p.is_deposit).reduce((a, p) => a + p.amount, 0);
      const late = (o.status === 'new' || o.status === 'ready') && o.pickup_at != null && t > o.pickup_at + LIMITS.PREORDER_LATE_MINUTES * 60_000;
      return {
        id: o.id,
        code: o.code,
        customer_name: o.customer_name,
        phone: o.phone,
        customer_id: o.customer_id,
        pickup_at: o.pickup_at ? iso(o.pickup_at) : null,
        note: o.note,
        status: o.status,
        // DESIGN 3.5: Đã đặt → Đã cọc → Sẵn sàng giao → Hoàn tất / Hủy.
        stage: o.status === 'void' ? 'cancelled' : o.status === 'completed' ? 'done' : o.status === 'ready' ? 'ready' : paid > 0 ? 'deposited' : 'booked',
        late,
        kitchen_at: o.kitchen_at ? iso(o.kitchen_at) : null,
        subtotal: o.subtotal,
        total: o.total,
        deposit: paid,
        deposit_method: o.deposit_method,
        lines: items.filter((i) => i.order_id === o.id && i.status !== 'void').map(itemToLine),
      };
    }),
  });
});

const PreorderPatch = z.object({
  pickup_at: z.string().datetime().optional(),
  note: z.string().max(200).optional(),
  customer_name: z.string().min(1).max(60).optional(),
  phone: phoneSchema.nullable().optional(),
});
orderRoutes.patch('/preorders/:id', requirePerm('pos.preorder'), async (c) => {
  const req = await body(c, PreorderPatch);
  const o = await loadOrder(c);
  if (o.type !== 'preorder' || (o.status !== 'new' && o.status !== 'ready')) throw err.conflict(ErrorCode.CONFLICT, 'Đơn hẹn đã hoàn tất hoặc đã hủy');
  const t = now();
  await c.get('db').update(s.orders).set({
    ...(req.pickup_at ? { pickup_at: Date.parse(req.pickup_at) } : {}),
    ...(req.note !== undefined ? { note: req.note || null } : {}),
    ...(req.customer_name ? { customer_name: req.customer_name } : {}),
    ...(req.phone !== undefined ? { phone: req.phone } : {}),
    updated_at: t,
  }).where(eq(s.orders.id, o.id)).run();
  afterWrite(c, o.store_id, [{ type: 'order.updated', data: { order_id: o.id, type: 'preorder' } }], []);
  return c.json({ ok: true });
});

// ---------------------------------------------------------------- EP-17 Lịch sử đơn
orderRoutes.get('/orders', async (c) => {
  const db = c.get('db');
  const storeId = c.get('device').store_id;
  const day = c.req.query('date') ?? businessDate(now());
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) throw err.bad('Ngày không hợp lệ');
  const orders = await db
    .select()
    .from(s.orders)
    .where(and(eq(s.orders.store_id, storeId), eq(s.orders.business_date, day)))
    .orderBy(desc(s.orders.created_at))
    .limit(500)
    .all();
  const ids = orders.map((o) => o.id);
  const [items, pays, jobs] = ids.length
    ? await db.batch([
        db.select().from(s.orderItems).where(inArray(s.orderItems.order_id, ids)),
        db.select().from(s.payments).where(inArray(s.payments.order_id, ids)),
        db
          .select({ id: s.printJobs.id, order_id: s.printJobs.order_id, type: s.printJobs.type, status: s.printJobs.status, error: s.printJobs.error })
          .from(s.printJobs)
          .where(inArray(s.printJobs.order_id, ids)),
      ])
    : [[], [], []];
  return c.json({
    items: orders.map((o) => ({
      id: o.id,
      code: o.code,
      queue_no: o.queue_no,
      type: o.type,
      channel: o.channel,
      is_dine_in: o.is_dine_in,
      status: o.status,
      subtotal: o.subtotal,
      discount: o.discount,
      discount_label: o.discount_label,
      points_used: o.points_used,
      points_earned: o.points_earned,
      total: o.total,
      method: o.method,
      staff_id: o.staff_id,
      price_mismatch: o.price_mismatch,
      table_id: o.table_id,
      source: o.source,
      app_code: o.app_code,
      customer_name: o.customer_name,
      pickup_at: o.pickup_at ? iso(o.pickup_at) : null,
      deposit: o.deposit,
      created_at: iso(o.created_at),
      ready_at: o.ready_at ? iso(o.ready_at) : null,
      voided_at: o.voided_at ? iso(o.voided_at) : null,
      void_reason: o.void_reason,
      lines: items
        .filter((i) => i.order_id === o.id)
        .map((i) => ({ id: i.id, item_name: i.item_name, unit_name: i.unit_name, qty: i.qty, unit_price: i.unit_price, options: JSON.parse(i.options_json), note: i.note, status: i.status })),
      payments: pays.filter((p) => p.order_id === o.id).map((p) => ({ method: p.method, amount: p.amount, received: p.received, change: p.change, is_refund: p.is_refund, qr_unmatched: p.qr_unmatched })),
      print_jobs: jobs.filter((j) => j.order_id === o.id),
    })),
    next_cursor: null,
  });
});

// ---------------------------------------------------------------- EP-15 Chặt xong / khách đã nhận
async function setOrderStatus(c: Context<AppEnv>, status: 'ready' | 'completed') {
  const db = c.get('db');
  const storeId = c.get('device').store_id;
  const id = c.req.param('id')!;
  const o = await db.select().from(s.orders).where(and(eq(s.orders.id, id), eq(s.orders.store_id, storeId))).get();
  if (!o) throw err.notFound('Không tìm thấy đơn');
  if (o.status === 'void') throw err.conflict(ErrorCode.CONFLICT, 'Đơn đã hủy');
  // Bàn / đơn hẹn: khách lấy = thanh toán (EP-13), không đóng đơn ở đây.
  if (status === 'completed' && (o.type === 'table' || o.type === 'preorder') && o.status !== 'paid' && o.status !== 'completed') throw err.conflict(ErrorCode.CONFLICT, 'Đơn chưa thanh toán');
  if (status === 'ready' && o.type === 'preorder' && !o.kitchen_at) throw err.conflict(ErrorCode.CONFLICT, 'Đơn hẹn chưa gửi bếp');
  if (status === 'ready' && o.type === 'table') throw err.conflict(ErrorCode.CONFLICT, 'Đơn bàn phục vụ tại bàn');
  const t = now();
  await db.batch([
    db
      .update(s.orders)
      .set(status === 'ready' ? { status, ready_at: o.ready_at ?? t, updated_at: t } : { status, closed_at: t, ready_at: o.ready_at ?? t, updated_at: t })
      .where(eq(s.orders.id, id)),
    db
      .update(s.orderItems)
      .set({ status: status === 'ready' ? 'ready' : 'served', updated_at: t })
      .where(and(eq(s.orderItems.order_id, id), sql`${s.orderItems.status} <> 'void'`)),
  ]);
  const ev: HubEvent =
    status === 'ready'
      ? {
          type: 'order.ready',
          data: { order_id: id, queue_no: o.queue_no, ...(o.type === 'preorder' ? { preorder: { name: o.customer_name ?? '', pickup_at: o.pickup_at ? iso(o.pickup_at) : '' } } : {}) },
        }
      : { type: 'order.served', data: { order_id: id, queue_no: o.queue_no } };
  c.executionCtx.waitUntil(hub.broadcast(c.env, storeId, [ev]).catch(() => undefined));
  return c.json({ ok: true, status });
}
orderRoutes.post('/orders/:id/ready', requirePerm('pos.sell'), (c) => setOrderStatus(c, 'ready'));
orderRoutes.post('/orders/:id/served', requirePerm('pos.sell'), (c) => setOrderStatus(c, 'completed'));

// ---------------------------------------------------------------- EP-16 In lại
const ReprintRequest = z.object({ reason: z.string().min(1).max(200) });
orderRoutes.post('/orders/:id/reprint', requirePerm('pos.reprint'), async (c) => {
  const { reason } = await body(c, ReprintRequest);
  const db = c.get('db');
  const storeId = c.get('device').store_id;
  const me = c.get('session');
  const id = c.req.param('id');
  const t = now();
  const o = await db.select().from(s.orders).where(and(eq(s.orders.id, id), eq(s.orders.store_id, storeId))).get();
  if (!o) throw err.notFound('Không tìm thấy đơn');
  const [items, pays, prevJobs, store, cashier, cust] = await db.batch([
    db.select().from(s.orderItems).where(eq(s.orderItems.order_id, id)),
    db.select().from(s.payments).where(and(eq(s.payments.order_id, id), eq(s.payments.is_refund, false))),
    db.select({ reprint: s.printJobs.reprint }).from(s.printJobs).where(and(eq(s.printJobs.order_id, id), eq(s.printJobs.type, 'receipt'))),
    db.select().from(s.stores).where(eq(s.stores.id, storeId)),
    db.select({ name: s.staff.name }).from(s.staff).where(eq(s.staff.id, o.staff_id)),
    o.customer_id ? db.select().from(s.customers).where(eq(s.customers.id, o.customer_id)) : db.select().from(s.customers).where(sql`0`),
  ]);
  const n = Math.max(0, ...prevJobs.map((j) => j.reprint)) + 1;
  const approver = c.get('approver');
  const st = store[0]!;
  const payload = buildReceipt({
    store: { name: st.name, address: st.address, phone: st.phone },
    code: o.code,
    queue_no: o.queue_no,
    at: o.created_at,
    cashier: cashier[0]?.name ?? '',
    channel_label: channelLabel(o.channel === 'dine_in' ? 'counter' : o.channel, o.is_dine_in),
    info: o.type === 'preorder' ? [`Hẹn: ${o.pickup_at ? formatDateTime(o.pickup_at) : ''}`, `Khách: ${o.customer_name ?? ''}`] : o.type === 'delivery' ? [`${o.source} #${o.app_code}`] : undefined,
    deposit: o.type === 'preorder' ? pays.filter((p) => p.is_deposit).reduce((a, p) => a + p.amount, 0) || undefined : undefined,
    lines: items.filter((i) => i.status !== 'void').map((i) => ({ item_name: i.item_name, unit_name: i.unit_name, qty: i.qty, unit_price: i.unit_price, options: JSON.parse(i.options_json), note: i.note, station_id: i.station_id })),
    subtotal: o.subtotal,
    discount: o.discount - o.points_discount,
    discount_label: o.discount_label,
    points_used: o.points_used,
    points_discount: o.points_discount,
    total: o.total,
    payments: pays.filter((p) => !p.is_deposit).map((p) => ({ method: p.method, amount: p.amount, received: p.received, change: p.change })),
    customer: cust[0] ? { phone: cust[0].phone, points_earned: o.points_earned, points_after: cust[0].total_points - cust[0].used_points } : null,
    reprint: { n, by: approver?.name ?? me.staff_name, reason, at: t },
  });
  const jobId = uuidv7(t);
  await db.batch([
    db.insert(s.printJobs).values({ id: jobId, store_id: storeId, order_id: id, type: 'receipt', status: 'pending', reprint: n, payload, created_at: t, updated_at: t }),
    auditStmt(db, { store_id: storeId, type: AuditType.REPRINT, at: t, staff: { id: me.staff_id, name: me.staff_name }, approver, device_id: c.get('device').id, order_id: id, order_code: o.code, amount: o.total, reason: `Lần ${n}: ${reason}` }),
  ]);
  c.executionCtx.waitUntil(hub.pushPrint(c.env, storeId, [{ job_id: jobId, order_id: id, payload }]).catch(() => undefined));
  return c.json({ print_job: { id: jobId, n } });
});

// ---------------------------------------------------------------- EP-14 Hủy hóa đơn đã thu
orderRoutes.post('/orders/:id/void', idempotent, async (c) => {
  const req = await body(c, OrderVoidRequest);
  const db = c.get('db');
  const device = c.get('device');
  const storeId = device.store_id;
  const me = c.get('session');
  const id = c.req.param('id');
  const t = now();
  const o = await db.select().from(s.orders).where(and(eq(s.orders.id, id), eq(s.orders.store_id, storeId))).get();
  if (!o) throw err.notFound('Không tìm thấy đơn');
  if (o.status === 'void') throw err.conflict(ErrorCode.CONFLICT, 'Đơn đã hủy');
  await assertDayOpen(c, o.business_date);
  if (req.item_ids?.length) return voidItems(c, o, req);
  const openTable = o.type === 'table' && o.status === 'new';
  const openPre = o.type === 'preorder' && (o.status === 'new' || o.status === 'ready');

  // Quyền (auth-permissions.md): hủy đơn hẹn → pos.preCancel; bàn đang mở (món đã gửi bếp) → pos.itemVoid;
  // HĐ đã thu → pos.voidBill, "Hàng bỏ + Trả tiền mặt → cần Chủ duyệt" (pos-order.md).
  const perm = openPre ? 'pos.preCancel' : openTable ? 'pos.itemVoid' : 'pos.voidBill';
  let approver: { id: string; name: string } | null = null;
  if (perm === 'pos.voidBill' && req.stock_mode === 'waste' && req.refund_mode === 'cash' && me.base !== 'owner') {
    approver = await consumeApprover(c, 'owner:pos.voidBill');
  } else {
    const lvl = permLevel(c, perm);
    if (lvl === 'no') throw err.forbidden(`PERM_REQUIRED:${perm}`, 'Bạn không có quyền hủy đơn này');
    if (lvl === 'ask') approver = await consumeApprover(c, perm);
  }

  const [items, pays, cust, shift] = await db.batch([
    db.select().from(s.orderItems).where(eq(s.orderItems.order_id, id)),
    db.select().from(s.payments).where(eq(s.payments.order_id, id)),
    o.customer_id ? db.select().from(s.customers).where(eq(s.customers.id, o.customer_id)) : db.select().from(s.customers).where(sql`0`),
    db.select().from(s.shifts).where(and(eq(s.shifts.store_id, storeId), isNull(s.shifts.closed_at))).orderBy(desc(s.shifts.opened_at)).limit(1),
  ]);
  const unitStock = await db.select().from(s.unitStock).where(eq(s.unitStock.store_id, storeId)).all();
  const back = new Map<string, number>();
  for (const i of items.filter((x) => x.stock_deducted && x.status !== 'void')) {
    for (const us of unitStock.filter((u) => u.unit_id === i.unit_id)) back.set(us.product_id, (back.get(us.product_id) ?? 0) + us.grams * i.qty);
  }
  const paid = pays.filter((p) => !p.is_refund).reduce((a, p) => a + p.amount, 0);
  const who = { id: me.staff_id, name: me.staff_name };
  const day = businessDate(t);

  const stmts: any[] = [
    db.update(s.orders).set({ status: 'void', voided_at: t, voided_by: me.staff_id, void_reason: req.reason, updated_at: t }).where(eq(s.orders.id, id)),
    db.update(s.orderItems).set({ status: 'void', void_reason: req.reason, updated_at: t }).where(eq(s.orderItems.order_id, id)),
    auditStmt(db, { store_id: storeId, type: openPre ? AuditType.PREORDER_CANCEL : AuditType.BILL_VOID, at: t, staff: who, approver, device_id: device.id, order_id: id, order_code: o.code, amount: o.total, reason: req.reason, data: { stock_mode: req.stock_mode, refund_mode: req.refund_mode } }),
  ];
  if (req.refund_mode !== 'none' && paid > 0) {
    if ((req.refund_mode === 'cash' || req.refund_mode === 'mix') && !shift[0]) throw err.conflict(ErrorCode.SHIFT_NOT_OPEN, 'Chưa mở ca, chưa trả tiền mặt được');
    // payment.md / approval-workflow.md "Bill Void": trả mặt / CK / mix / qua app.
    const parts: Array<{ method: 'cash' | 'qr' | 'app'; amount: number }> =
      req.refund_mode === 'cash' ? [{ method: 'cash', amount: paid }]
      : req.refund_mode === 'ck' ? [{ method: 'qr', amount: paid }]
      : req.refund_mode === 'app' ? [{ method: 'app', amount: paid }]
      : (() => {
          const cashPart = req.mix_cash ?? 0;
          if (cashPart <= 0 || cashPart >= paid) throw err.bad('Phần tiền mặt phải lớn hơn 0 và nhỏ hơn số hoàn');
          return [{ method: 'cash' as const, amount: cashPart }, { method: 'qr' as const, amount: paid - cashPart }];
        })();
    for (const p of parts) {
      stmts.push(db.insert(s.payments).values({ id: uuidv7(t), store_id: storeId, business_date: day, order_id: id, shift_id: shift[0]?.id ?? null, method: p.method, amount: -p.amount, is_refund: true, staff_id: me.staff_id, created_at: t, updated_at: t }));
    }
    stmts.push(auditStmt(db, { store_id: storeId, type: AuditType.REFUND, at: t, staff: who, approver, order_id: id, order_code: o.code, amount: paid, reason: openPre ? `Hoàn cọc đơn #${o.code}: ${req.refund_mode}` : req.refund_mode }));
  }
  for (const [pid, grams] of back) {
    if (req.stock_mode === 'back') {
      stmts.push(db.update(s.finishedProducts).set({ qty: sql`${s.finishedProducts.qty} + ${grams}`, sold: sql`${s.finishedProducts.sold} - ${grams}`, updated_at: t }).where(and(eq(s.finishedProducts.store_id, storeId), eq(s.finishedProducts.id, pid))));
    } else {
      stmts.push(
        db.update(s.finishedProducts).set({ sold: sql`${s.finishedProducts.sold} - ${grams}`, discard: sql`${s.finishedProducts.discard} + ${grams}`, updated_at: t }).where(and(eq(s.finishedProducts.store_id, storeId), eq(s.finishedProducts.id, pid))),
        db.insert(s.stockLogs).values({ id: uuidv7(t), store_id: storeId, business_date: day, product_id: pid, type: 'out', qty: grams, reason: `Hủy HĐ #${o.code}: ${req.reason}`, staff_id: me.staff_id, approved_by: approver?.id ?? null, created_at: t, updated_at: t }),
      );
    }
  }
  const c0 = openTable || openPre ? undefined : cust[0]; // điểm chỉ cộng khi đã thanh toán
  if (c0) {
    const avail = c0.total_points - c0.used_points;
    stmts.push(
      db.update(s.customers).set({
        total_points: sql`${s.customers.total_points} - ${o.points_earned}`,
        used_points: sql`${s.customers.used_points} - ${o.points_used}`,
        visits: sql`max(${s.customers.visits} - 1, 0)`,
        spent: sql`${s.customers.spent} - ${o.total}`,
        updated_at: t,
      }).where(eq(s.customers.id, c0.id)),
    );
    // Sửa điểm bằng dòng điều chỉnh (point_logs chỉ ghi thêm).
    if (o.points_earned) stmts.push(db.insert(s.pointLogs).values({ id: uuidv7(t), store_id: storeId, customer_id: c0.id, order_id: id, type: 'earn', points: -o.points_earned, balance_after: avail - o.points_earned, created_at: t, updated_at: t }));
    if (o.points_used) stmts.push(db.insert(s.pointLogs).values({ id: uuidv7(t), store_id: storeId, customer_id: c0.id, order_id: id, type: 'redeem', points: o.points_used, balance_after: avail - o.points_earned + o.points_used, created_at: t, updated_at: t }));
  }
  await db.batch(stmts as [any, ...any[]]);

  const events: HubEvent[] = [{ type: 'order.voided', data: { order_id: id, code: o.code, reason: req.reason, by: me.staff_name } }];
  if (req.stock_mode === 'back' && back.size) {
    const prods = await db.select().from(s.finishedProducts).where(eq(s.finishedProducts.store_id, storeId)).all();
    for (const pid of back.keys()) {
      const p = prods.find((x) => x.id === pid);
      if (p) events.push({ type: 'stock.changed', data: { product_id: pid, qty: p.qty, off: p.off } });
    }
  }
  c.executionCtx.waitUntil(hub.broadcast(c.env, storeId, events).catch(() => undefined));
  return c.json({ ok: true, refund: req.refund_mode !== 'none' ? paid : 0 });
});

/** Hủy món đã gửi bếp trên bàn đang mở / đơn hẹn chưa thanh toán (approval-workflow.md: luôn cần QL/Chủ). */
async function voidItems(c: Context<AppEnv>, o: typeof s.orders.$inferSelect, req: z.infer<typeof OrderVoidRequest>) {
  const db = c.get('db');
  const device = c.get('device');
  const me = c.get('session');
  const storeId = device.store_id;
  const t = now();
  const editable = (o.type === 'table' && o.status === 'new') || (o.type === 'preorder' && (o.status === 'new' || o.status === 'ready'));
  if (!editable) throw err.conflict(ErrorCode.CONFLICT, 'Chỉ hủy món trên đơn chưa thanh toán — đơn đã thu thì hủy cả hóa đơn');
  const items = (await db.select().from(s.orderItems).where(eq(s.orderItems.order_id, o.id)).all()).filter((i) => req.item_ids!.includes(i.id) && i.status !== 'void');
  if (!items.length) throw err.bad('Không có món nào để hủy');
  const sent = items.some((i) => i.stock_deducted || o.type === 'table');
  let approver: { id: string; name: string } | null = null;
  if (sent) {
    const lvl = permLevel(c, 'pos.itemVoid');
    if (lvl === 'no') throw err.forbidden('PERM_REQUIRED:pos.itemVoid', 'Bạn không có quyền hủy món');
    if (lvl === 'ask') approver = await consumeApprover(c, 'pos.itemVoid');
  }
  const unitStock = await db.select().from(s.unitStock).where(eq(s.unitStock.store_id, storeId)).all();
  const back = new Map<string, number>();
  for (const i of items.filter((x) => x.stock_deducted)) {
    for (const us of unitStock.filter((u) => u.unit_id === i.unit_id)) back.set(us.product_id, (back.get(us.product_id) ?? 0) + us.grams * i.qty);
  }
  const minus = items.reduce((a, i) => a + i.qty * (i.unit_price + (JSON.parse(i.options_json) as Array<{ extra_price: number }>).reduce((x, op) => x + op.extra_price, 0)), 0);
  const day = businessDate(t);
  const who = { id: me.staff_id, name: me.staff_name };
  const stmts: any[] = [
    db.update(s.orderItems).set({ status: 'void', void_reason: req.reason, updated_at: t }).where(inArray(s.orderItems.id, items.map((i) => i.id))),
    db.update(s.orders).set({ subtotal: sql`max(${s.orders.subtotal} - ${minus}, 0)`, total: sql`max(${s.orders.total} - ${minus}, 0)`, updated_at: t }).where(eq(s.orders.id, o.id)),
    auditStmt(db, {
      store_id: storeId, type: AuditType.ITEM_VOID, at: t, staff: who, approver, device_id: device.id, order_id: o.id, order_code: o.code, amount: minus,
      reason: `${items.map((i) => `${i.item_name} ${i.unit_name} x${i.qty}`).join(', ')} — ${req.reason}`, data: { stock_mode: req.stock_mode },
    }),
  ];
  for (const [pid, grams] of back) {
    if (req.stock_mode === 'back') {
      stmts.push(db.update(s.finishedProducts).set({ qty: sql`${s.finishedProducts.qty} + ${grams}`, sold: sql`${s.finishedProducts.sold} - ${grams}`, updated_at: t }).where(and(eq(s.finishedProducts.store_id, storeId), eq(s.finishedProducts.id, pid))));
    } else {
      stmts.push(
        db.update(s.finishedProducts).set({ sold: sql`${s.finishedProducts.sold} - ${grams}`, discard: sql`${s.finishedProducts.discard} + ${grams}`, updated_at: t }).where(and(eq(s.finishedProducts.store_id, storeId), eq(s.finishedProducts.id, pid))),
        db.insert(s.stockLogs).values({ id: uuidv7(t), store_id: storeId, business_date: day, product_id: pid, type: 'out', qty: grams, reason: `Hủy món #${o.code}: ${req.reason}`, staff_id: me.staff_id, approved_by: approver?.id ?? null, created_at: t, updated_at: t }),
      );
    }
  }
  await db.batch(stmts as [any, ...any[]]);
  const events: HubEvent[] = [{ type: 'order.updated', data: { order_id: o.id, type: o.type } }];
  if (req.stock_mode === 'back' && back.size) {
    const prods = await db.select().from(s.finishedProducts).where(eq(s.finishedProducts.store_id, storeId)).all();
    for (const pid of back.keys()) {
      const p = prods.find((x) => x.id === pid);
      if (p) events.push({ type: 'stock.changed', data: { product_id: pid, qty: p.qty, off: p.off } });
    }
  }
  c.executionCtx.waitUntil(hub.broadcast(c.env, storeId, events).catch(() => undefined));
  return c.json({ ok: true, removed: minus });
}

// ---------------------------------------------------------------- Xóa đơn chưa thanh toán (pos-order.md "Xóa đơn")
orderRoutes.post('/pos/cart-cleared', idempotent, async (c) => {
  const req = await body(c, CartClearedRequest);
  const db = c.get('db');
  const device = c.get('device');
  const me = c.get('session');
  const t = now();
  const day = businessDate(t);
  const [{ n } = { n: 0 }] = await db
    .select({ n: sql<number>`count(*)` })
    .from(s.auditLog)
    .where(and(eq(s.auditLog.store_id, device.store_id), eq(s.auditLog.business_date, day), eq(s.auditLog.type, AuditType.CART_CLEAR), eq(s.auditLog.staff_id, me.staff_id)))
    .all();
  // Tự do 3 lần/ngày, từ lần 4 cần PIN quản lý.
  let approver: { id: string; name: string } | null = null;
  if (n >= LIMITS.VOID_CART_FREE_PER_DAY && me.base !== 'owner' && me.base !== 'manager') {
    approver = await consumeApprover(c, 'pos.clearCart');
  }
  await auditStmt(db, {
    store_id: device.store_id,
    type: AuditType.CART_CLEAR,
    at: t,
    staff: { id: me.staff_id, name: me.staff_name },
    approver,
    device_id: device.id,
    amount: req.amount,
    reason: req.items,
    data: { n: n + 1 },
  }).run();
  return c.json({ ok: true, count_today: n + 1, free_left: Math.max(0, LIMITS.VOID_CART_FREE_PER_DAY - n - 1) });
});
