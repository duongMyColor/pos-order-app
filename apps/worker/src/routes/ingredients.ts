/**
 * Nguyên liệu — EP-35 (features/ingredients.md, entities.md §6 Ingredient/IngredientPurchase/IngredientCount).
 * Số lượng nguyên liệu: INTEGER phần nghìn của `unit` (1,5 kg = 1500). Tiền: đồng.
 * Bản này KHÔNG tự trừ nguyên liệu khi bán (Định mức/RECIPE: mở rộng sau) — tồn chỉ tăng khi nhập,
 * đặt lại khi kiểm kê.
 */
import { and, desc, eq, gte, inArray, isNull, lt, lte, sql } from 'drizzle-orm';
import { Hono } from 'hono';
import { businessDate, ErrorCode, LIMITS, startOfBusinessDay, uuidv7 } from '@pos/shared';
import { z } from 'zod';
import type { AppEnv } from '../env';
import type { DB } from '../db/client';
import { schema } from '../db/client';
import { body, err, iso, now } from '../lib/http';
import { denyDisplay, requireBase, requireSession } from '../middleware/auth';
import { idempotent } from '../middleware/idempotency';
import { AuditType, auditStmt } from '../services/audit';
import { approvalInsert } from '../services/approvals';
import { assertBookOpen } from '../services/books-lock';
import { hub } from '../services/hub';
import { isStorePhotoKey } from './uploads';

const s = schema;
const DAY_MS = 86_400_000;
const DAY_RE = /^\d{4}-\d{2}-\d{2}$/;
const dayQ = (v: string | undefined, def: string) => (v && DAY_RE.test(v) ? v : def);
const shiftDay = (day: string, n: number) => new Date(Date.parse(`${day}T00:00:00Z`) + n * DAY_MS).toISOString().slice(0, 10);

/** Danh sách mặc định (ingredients.md "Danh sách nguyên liệu mặc định"). */
const DEFAULTS: Array<{ id: string; name: string; unit: string; low: number; cost: number }> = [
  { id: 'gao', name: 'Gạo', unit: 'kg', low: 10_000, cost: 15_000 },
  { id: 'rausong', name: 'Rau sống', unit: 'kg', low: 3_000, cost: 25_000 },
  { id: 'nuocmam', name: 'Nước mắm', unit: 'lít', low: 2_000, cost: 45_000 },
  { id: 'caphe', name: 'Cà phê', unit: 'kg', low: 500, cost: 200_000 },
  { id: 'bialon', name: 'Bia lon', unit: 'lon', low: 24_000, cost: 13_500 },
  { id: 'nuocngot', name: 'Nước ngọt', unit: 'lon', low: 24_000, cost: 8_000 },
];

export const ingredientRoutes = new Hono<AppEnv>();
ingredientRoutes.use('*', requireSession, denyDisplay);
/** EP-35: quyền "manager" (QL + Chủ). Gắn từng route — không chặn route của module khác mount sau. */
const mgr = requireBase('manager', 'owner');

async function staffNames(db: DB, storeId: string) {
  const rows = await db.select({ id: s.staff.id, name: s.staff.name }).from(s.staff).where(eq(s.staff.store_id, storeId)).all();
  const m = new Map(rows.map((r) => [r.id, r.name]));
  return (id: string | null | undefined) => (id ? m.get(id) ?? '' : null);
}

async function openShift(db: DB, storeId: string) {
  return db.select().from(s.shifts).where(and(eq(s.shifts.store_id, storeId), isNull(s.shifts.closed_at))).orderBy(desc(s.shifts.opened_at)).get();
}

/** Thành tiền 1 dòng: qty (phần nghìn) × đơn giá. */
const lineTotal = (qty: number, unitPrice: number) => Math.round((qty * unitPrice) / 1000);

// ---------------------------------------------------------------- Bảng nguyên liệu + báo cáo kỳ
// Đầu kỳ | + Nhập vào | ± Kiểm kê | = Cuối kỳ | Đủ dùng (ngày). Mặc định kỳ = 7 ngày gần nhất.
ingredientRoutes.get('/ingredients', mgr, async (c) => {
  const db = c.get('db');
  const storeId = c.get('device').store_id;
  const owner = c.get('session').base === 'owner';
  const t = now();
  const to = dayQ(c.req.query('to'), businessDate(t));
  const from = dayQ(c.req.query('from'), shiftDay(to, -6));
  const startTs = startOfBusinessDay(from);
  const endTs = startOfBusinessDay(to) + DAY_MS;
  // Lượng dùng TB/ngày: các lần kiểm kê trong 60 ngày gần nhất.
  const useFrom = Math.min(startTs, t - 60 * DAY_MS);
  const [items, buys, counts, debt] = await db.batch([
    db.select().from(s.ingredients).where(eq(s.ingredients.store_id, storeId)).orderBy(s.ingredients.name),
    db
      .select({ ingredient_id: s.ingredientPurchases.ingredient_id, qty: s.ingredientPurchases.qty, at: s.ingredientPurchases.created_at })
      .from(s.ingredientPurchases)
      .where(and(eq(s.ingredientPurchases.store_id, storeId), eq(s.ingredientPurchases.void, false), gte(s.ingredientPurchases.created_at, startTs))),
    db
      .select({ ingredient_id: s.ingredientCounts.ingredient_id, diff: s.ingredientCounts.diff, at: s.ingredientCounts.created_at })
      .from(s.ingredientCounts)
      .where(and(eq(s.ingredientCounts.store_id, storeId), gte(s.ingredientCounts.created_at, useFrom)))
      .orderBy(s.ingredientCounts.created_at),
    db
      .select({ total: sql<number>`coalesce(sum(${s.ingredientPurchases.total}), 0)` })
      .from(s.ingredientPurchases)
      .where(and(eq(s.ingredientPurchases.store_id, storeId), eq(s.ingredientPurchases.void, false), eq(s.ingredientPurchases.payment, 'debt'), eq(s.ingredientPurchases.paid, false))),
  ]);
  const rows = items.map((i) => {
    const myBuys = buys.filter((b) => b.ingredient_id === i.id);
    const myCounts = counts.filter((x) => x.ingredient_id === i.id);
    const sumQ = (arr: Array<{ qty: number; at: number }>, a: number, b: number) => arr.filter((x) => x.at >= a && x.at < b).reduce((n, x) => n + x.qty, 0);
    const sumD = (a: number, b: number) => myCounts.filter((x) => x.at >= a && x.at < b).reduce((n, x) => n + x.diff, 0);
    // Đi ngược từ tồn hiện tại: kiểm kê đổi tồn một lượng −diff (diff = máy − thực tế).
    const close = i.stock - sumQ(myBuys, endTs, Infinity) + sumD(endTs, Infinity);
    const added = sumQ(myBuys, startTs, endTs);
    const adjusted = -sumD(startTs, endTs);
    const open = close - added - adjusted;
    // Lượng dùng giữa 2 lần kiểm kê = (thực tế lần trước + nhập giữa kỳ) − thực tế lần này = diff lần này
    // (vì không tự trừ khi bán). Lần đầu lấy mốc ngày tạo nguyên liệu (tồn ban đầu).
    const recent = myCounts.slice(-4);
    let avg: number | null = null;
    if (recent.length) {
      const idx = myCounts.indexOf(recent[0]!);
      const startAt = idx > 0 ? myCounts[idx - 1]!.at : i.created_at;
      const days = Math.max(1, (recent[recent.length - 1]!.at - startAt) / DAY_MS);
      const used = recent.reduce((n, x) => n + x.diff, 0);
      avg = used > 0 ? used / days : null;
    }
    const daysLeft = avg ? Math.round((Math.max(0, close) / avg) * 10) / 10 : null;
    return {
      id: i.id,
      name: i.name,
      unit: i.unit,
      stock: i.stock,
      low: i.low,
      ...(owner ? { cost: i.cost } : {}),
      off: i.off,
      open,
      added,
      adjusted,
      close,
      avg_daily: avg === null ? null : Math.round(avg),
      days_left: daysLeft,
      need_buy: !i.off && i.stock < i.low,
      urgent: !i.off && daysLeft !== null && daysLeft < 1,
    };
  });
  return c.json({ from, to, items: rows, debt_total: Number(debt[0]?.total ?? 0) });
});

const IngredientCreate = z.object({
  id: z.string().regex(/^[\w-]{1,64}$/).optional(),
  name: z.string().trim().min(1).max(60),
  unit: z.string().trim().min(1).max(10),
  /** Phần nghìn của unit. */
  low: z.number().int().min(0).max(1_000_000_000),
  stock: z.number().int().min(0).max(1_000_000_000).default(0),
  cost: z.number().int().min(0).max(100_000_000).default(0),
});
ingredientRoutes.post('/ingredients', mgr, async (c) => {
  const req = await body(c, IngredientCreate);
  const db = c.get('db');
  const storeId = c.get('device').store_id;
  const me = c.get('session');
  const t = now();
  const id = req.id ?? uuidv7(t);
  const dup = await db.select({ id: s.ingredients.id }).from(s.ingredients).where(and(eq(s.ingredients.store_id, storeId), eq(s.ingredients.id, id))).get();
  if (dup) throw err.conflict(ErrorCode.CONFLICT, 'Mã nguyên liệu đã có');
  // Giá vốn ước: chỉ Chủ đặt (SEC-10).
  const cost = me.base === 'owner' ? req.cost : 0;
  await db.batch([
    db.insert(s.ingredients).values({ id, store_id: storeId, name: req.name, unit: req.unit, stock: req.stock, low: req.low, cost, created_at: t, updated_at: t }),
    auditStmt(db, { store_id: storeId, type: AuditType.SETTINGS, at: t, staff: { id: me.staff_id, name: me.staff_name }, reason: `Thêm nguyên liệu ${req.name} (${req.unit}), tồn ban đầu ${req.stock / 1000}` }),
  ]);
  return c.json({ ok: true, id }, 201);
});

// Tạo danh sách mặc định khi quán chưa có nguyên liệu nào.
ingredientRoutes.post('/ingredients/defaults', mgr, async (c) => {
  const db = c.get('db');
  const storeId = c.get('device').store_id;
  const me = c.get('session');
  const any = await db.select({ id: s.ingredients.id }).from(s.ingredients).where(eq(s.ingredients.store_id, storeId)).get();
  if (any) throw err.conflict(ErrorCode.CONFLICT, 'Quán đã có danh sách nguyên liệu');
  const t = now();
  await db.batch([
    ...DEFAULTS.map((d) => db.insert(s.ingredients).values({ ...d, cost: me.base === 'owner' ? d.cost : 0, store_id: storeId, stock: 0, created_at: t, updated_at: t })),
    auditStmt(db, { store_id: storeId, type: AuditType.SETTINGS, at: t, staff: { id: me.staff_id, name: me.staff_name }, reason: 'Tạo danh sách nguyên liệu mặc định' }),
  ] as unknown as [any, ...any[]]);
  return c.json({ ok: true, count: DEFAULTS.length }, 201);
});

// Sửa thông tin (không sửa tồn — tồn chỉ đổi qua nhập hàng / kiểm kê).
const IngredientPatch = z.object({
  name: z.string().trim().min(1).max(60).optional(),
  unit: z.string().trim().min(1).max(10).optional(),
  low: z.number().int().min(0).max(1_000_000_000).optional(),
  cost: z.number().int().min(0).max(100_000_000).optional(),
  off: z.boolean().optional(),
});
ingredientRoutes.patch('/ingredients/:id', mgr, async (c) => {
  const req = await body(c, IngredientPatch);
  const db = c.get('db');
  const storeId = c.get('device').store_id;
  const me = c.get('session');
  const id = c.req.param('id');
  const cur = await db.select().from(s.ingredients).where(and(eq(s.ingredients.store_id, storeId), eq(s.ingredients.id, id))).get();
  if (!cur) throw err.notFound('Không tìm thấy nguyên liệu');
  if (req.cost !== undefined && me.base !== 'owner') throw err.forbidden(ErrorCode.FORBIDDEN, 'Chỉ Chủ sửa giá vốn');
  const t = now();
  const changes = Object.entries(req).filter(([, v]) => v !== undefined);
  if (!changes.length) return c.json({ ok: true, id });
  await db.batch([
    db.update(s.ingredients).set({ ...req, updated_at: t }).where(and(eq(s.ingredients.store_id, storeId), eq(s.ingredients.id, id))),
    auditStmt(db, { store_id: storeId, type: AuditType.SETTINGS, at: t, staff: { id: me.staff_id, name: me.staff_name }, reason: `Sửa nguyên liệu ${cur.name}: ${changes.map(([k, v]) => `${k}=${String(v)}`).join(', ')}` }),
  ]);
  return c.json({ ok: true, id });
});

// ---------------------------------------------------------------- Phiếu nhập
ingredientRoutes.get('/ingredients/purchases', mgr, async (c) => {
  const db = c.get('db');
  const storeId = c.get('device').store_id;
  const to = dayQ(c.req.query('to'), businessDate(now()));
  const from = dayQ(c.req.query('from'), shiftDay(to, -6));
  // ?unpaid=1: mọi phiếu ghi nợ chưa trả (mục "Nợ NCC").
  const unpaid = c.req.query('unpaid') === '1';
  const ip = s.ingredientPurchases;
  const rows = await db
    .select()
    .from(ip)
    .where(
      and(
        eq(ip.store_id, storeId),
        unpaid ? and(eq(ip.payment, 'debt'), eq(ip.paid, false), eq(ip.void, false)) : and(gte(ip.business_date, from), lte(ip.business_date, to)),
      ),
    )
    .orderBy(desc(ip.created_at))
    .limit(1000)
    .all();
  const batchIds = [...new Set(rows.map((r) => r.batch_id))];
  const [nm, ings, aps] = await Promise.all([
    staffNames(db, storeId),
    db.select({ id: s.ingredients.id, name: s.ingredients.name, unit: s.ingredients.unit }).from(s.ingredients).where(eq(s.ingredients.store_id, storeId)).all(),
    batchIds.length
      ? db
          .select({ ref_id: s.approvalRequests.ref_id, status: s.approvalRequests.status, decided_name: s.approvalRequests.decided_name })
          .from(s.approvalRequests)
          .where(and(eq(s.approvalRequests.store_id, storeId), eq(s.approvalRequests.type, 'ingredient_purchase'), inArray(s.approvalRequests.ref_id, batchIds)))
          .all()
      : Promise.resolve([] as Array<{ ref_id: string; status: string; decided_name: string | null }>),
  ]);
  const batches = batchIds.map((bid) => {
    const lines = rows.filter((r) => r.batch_id === bid);
    const h = lines[0]!;
    const ap = aps.find((a) => a.ref_id === bid);
    return {
      batch_id: bid,
      day: h.business_date,
      created_at: iso(h.created_at),
      supplier: h.supplier,
      payment: h.payment,
      paid: h.paid,
      paid_at: h.paid_at ? iso(h.paid_at) : null,
      photo: h.photo,
      staff_name: nm(h.staff_id),
      total: lines.reduce((n, l) => n + l.total, 0),
      void: h.void,
      void_reason: h.void_reason,
      voided_name: nm(h.voided_by),
      approval: ap ? { status: ap.status, decided_name: ap.decided_name } : null,
      lines: lines.map((l) => {
        const ing = ings.find((x) => x.id === l.ingredient_id);
        return { id: l.id, ingredient_id: l.ingredient_id, name: ing?.name ?? l.ingredient_id, unit: ing?.unit ?? '', qty: l.qty, unit_price: l.unit_price, total: l.total };
      }),
    };
  });
  return c.json({ from, to, items: batches, debt_total: unpaid ? batches.reduce((n, b) => n + b.total, 0) : undefined });
});

const PurchaseRequest = z.object({
  /** Mã phiếu (UUIDv7 do client tạo). */
  batch_id: z.string().min(1).max(64),
  supplier: z.string().trim().min(1).max(100),
  payment: z.enum(['cash', 'bank', 'debt']),
  /** Ảnh hóa đơn (khuyến khích). */
  photo: z.string().max(200).nullable().optional(),
  lines: z
    .array(
      z.object({
        ingredient_id: z.string().min(1).max(64),
        /** Phần nghìn của unit. */
        qty: z.number().int().min(1).max(1_000_000_000),
        unit_price: z.number().int().min(0).max(100_000_000),
      }),
    )
    .min(1)
    .max(50),
});
ingredientRoutes.post('/ingredients/purchases', mgr, idempotent, async (c) => {
  const req = await body(c, PurchaseRequest);
  const db = c.get('db');
  const storeId = c.get('device').store_id;
  const me = c.get('session');
  if (req.photo && !isStorePhotoKey(storeId, req.photo)) throw err.bad('Ảnh hóa đơn không hợp lệ');
  const t = now();
  const day = businessDate(t);
  await assertBookOpen(c, day);
  const dup = await db.select({ id: s.ingredientPurchases.id }).from(s.ingredientPurchases).where(and(eq(s.ingredientPurchases.store_id, storeId), eq(s.ingredientPurchases.batch_id, req.batch_id))).get();
  if (dup) throw err.conflict(ErrorCode.CONFLICT, 'Phiếu nhập đã lưu');
  const ings = await db.select().from(s.ingredients).where(and(eq(s.ingredients.store_id, storeId), inArray(s.ingredients.id, req.lines.map((l) => l.ingredient_id)))).all();
  for (const l of req.lines) if (!ings.some((i) => i.id === l.ingredient_id)) throw err.notFound(`Không tìm thấy nguyên liệu ${l.ingredient_id}`);
  const shift = req.payment === 'cash' ? await openShift(db, storeId) : null;
  if (req.payment === 'cash' && !shift) throw err.conflict(ErrorCode.SHIFT_NOT_OPEN, 'Chưa mở ca — không trả tiền két được');
  const paid = req.payment !== 'debt';
  const lines = req.lines.map((l) => ({ ...l, total: lineTotal(l.qty, l.unit_price) }));
  const total = lines.reduce((n, l) => n + l.total, 0);
  const who = { id: me.staff_id, name: me.staff_name };
  const names = lines.map((l) => ings.find((i) => i.id === l.ingredient_id)!.name);
  const stmts: any[] = [];
  lines.forEach((l, k) => {
    stmts.push(
      db.insert(s.ingredientPurchases).values({
        id: uuidv7(t + k),
        store_id: storeId,
        business_date: day,
        batch_id: req.batch_id,
        ingredient_id: l.ingredient_id,
        qty: l.qty,
        unit_price: l.unit_price,
        total: l.total,
        supplier: req.supplier,
        payment: req.payment,
        paid,
        paid_at: paid ? t : null,
        photo: req.photo ?? null,
        staff_id: me.staff_id,
        created_at: t,
        updated_at: t,
      }),
      // Tồn cộng đúng số vừa nhập.
      db
        .update(s.ingredients)
        .set({ stock: sql`${s.ingredients.stock} + ${l.qty}`, updated_at: t })
        .where(and(eq(s.ingredients.store_id, storeId), eq(s.ingredients.id, l.ingredient_id))),
    );
  });
  let expenseId: string | null = null;
  if (paid && total > 0) {
    // Trả tiền két / chuyển khoản hôm nay → máy tự ghi 1 dòng Sổ chi (không ghi tay thêm, tránh trừ 2 lần).
    expenseId = uuidv7(t);
    stmts.push(
      db.insert(s.expenses).values({
        id: expenseId,
        store_id: storeId,
        business_date: day,
        shift_id: req.payment === 'cash' ? shift!.id : null,
        category: 'nhapphu',
        description: `Nhập NL ${req.supplier}: ${names.join(', ')}`.slice(0, 200),
        amount: total,
        source: req.payment === 'cash' ? 'cash' : 'bank',
        photo: req.photo ?? null,
        recipient: req.payment === 'bank' ? req.supplier : null,
        staff_id: me.staff_id,
        status: 'done',
        ref_type: 'ingredient_purchase',
        ref_id: req.batch_id,
        created_at: t,
        updated_at: t,
      }),
    );
  }
  // Phiếu > 2.000.000₫: gửi chủ duyệt, hàng vẫn vào kho ngay.
  let approvalId: string | null = null;
  if (total > LIMITS.INGREDIENT_OWNER_APPROVE && me.base !== 'owner') {
    const ap = approvalInsert(db, {
      store_id: storeId,
      type: 'ingredient_purchase',
      ref_id: req.batch_id,
      payload: { supplier: req.supplier, payment: req.payment, photo: req.photo ?? null, lines: lines.map((l, k) => ({ ...l, name: names[k] })) },
      amount: total,
      reason: `Phiếu nhập NL ${req.supplier} > ${LIMITS.INGREDIENT_OWNER_APPROVE.toLocaleString('vi-VN')}₫`,
      by: who,
      approver_base: 'owner',
      t,
    });
    approvalId = ap.id;
    stmts.push(ap.stmt);
  }
  stmts.push(
    auditStmt(db, {
      store_id: storeId,
      type: AuditType.ING_BUY,
      at: t,
      staff: who,
      amount: total,
      reason: `${req.supplier} (${req.payment === 'debt' ? 'ghi nợ' : req.payment === 'cash' ? 'tiền két' : 'chuyển khoản'}): ${names.join(', ')}${approvalId ? ' — gửi chủ duyệt' : ''}`,
      data: { batch_id: req.batch_id, lines },
    }),
  );
  await db.batch(stmts as [any, ...any[]]);
  if (approvalId) {
    c.executionCtx.waitUntil(hub.broadcast(c.env, storeId, [{ type: 'approval.requested', data: { request_id: approvalId, type: 'ingredient_purchase', amount: total, by: me.staff_name } }]).catch(() => undefined));
  }
  return c.json({ ok: true, batch_id: req.batch_id, total, expense_id: expenseId, approval_id: approvalId, message: approvalId ? 'Đã nhập kho — phiếu > 2 triệu đã gửi chủ duyệt' : 'Đã nhập kho' }, 201);
});

// Hủy phiếu (không sửa trực tiếp): giữ lại, gạch ngang, ghi người hủy; khoản chi tự gỡ.
const VoidRequest = z.object({ reason: z.string().trim().min(1).max(200) });
ingredientRoutes.post('/ingredients/purchases/:batch/void', mgr, async (c) => {
  const { reason } = await body(c, VoidRequest);
  const db = c.get('db');
  const storeId = c.get('device').store_id;
  const me = c.get('session');
  const batch = c.req.param('batch');
  const lines = await db.select().from(s.ingredientPurchases).where(and(eq(s.ingredientPurchases.store_id, storeId), eq(s.ingredientPurchases.batch_id, batch))).all();
  if (!lines.length) throw err.notFound('Không tìm thấy phiếu nhập');
  const h = lines[0]!;
  if (h.void) throw err.conflict(ErrorCode.CONFLICT, 'Phiếu đã hủy');
  if (h.payment === 'debt' && h.paid) throw err.conflict(ErrorCode.CONFLICT, 'Phiếu ghi nợ đã trả — không hủy được');
  await assertBookOpen(c, h.business_date);
  const exp = await db
    .select()
    .from(s.expenses)
    .where(and(eq(s.expenses.store_id, storeId), eq(s.expenses.ref_type, 'ingredient_purchase'), eq(s.expenses.ref_id, batch), isNull(s.expenses.voided_at)))
    .all();
  for (const x of exp) {
    if (!x.shift_id) continue;
    const sh = await db.select({ closed_at: s.shifts.closed_at }).from(s.shifts).where(eq(s.shifts.id, x.shift_id)).get();
    if (sh?.closed_at) throw err.conflict(ErrorCode.CONFLICT, 'Ca trả tiền két đã chốt — không hủy được phiếu (khoản chi đã tính vào két)');
  }
  const t = now();
  const total = lines.reduce((n, l) => n + l.total, 0);
  const stmts: any[] = [
    db.update(s.ingredientPurchases).set({ void: true, void_reason: reason, voided_by: me.staff_id, updated_at: t }).where(and(eq(s.ingredientPurchases.store_id, storeId), eq(s.ingredientPurchases.batch_id, batch))),
    ...lines.map((l) =>
      db
        .update(s.ingredients)
        .set({ stock: sql`${s.ingredients.stock} - ${l.qty}`, updated_at: t })
        .where(and(eq(s.ingredients.store_id, storeId), eq(s.ingredients.id, l.ingredient_id))),
    ),
    db
      .update(s.expenses)
      .set({ voided_at: t, voided_by: me.staff_id, void_reason: `Hủy phiếu nhập NL: ${reason}`, updated_at: t })
      .where(and(eq(s.expenses.store_id, storeId), eq(s.expenses.ref_type, 'ingredient_purchase'), eq(s.expenses.ref_id, batch), isNull(s.expenses.voided_at))),
    // Yêu cầu duyệt còn chờ → đóng lại (phiếu đã hủy).
    db
      .update(s.approvalRequests)
      .set({ status: 'rejected', decided_by: me.staff_id, decided_name: me.staff_name, decided_at: t, decision_reason: `Phiếu nhập đã hủy: ${reason}`, updated_at: t })
      .where(and(eq(s.approvalRequests.store_id, storeId), eq(s.approvalRequests.type, 'ingredient_purchase'), eq(s.approvalRequests.ref_id, batch), eq(s.approvalRequests.status, 'pending'))),
    auditStmt(db, { store_id: storeId, type: AuditType.ING_VOID, at: t, staff: { id: me.staff_id, name: me.staff_name }, amount: total, reason: `Hủy phiếu nhập ${h.supplier}: ${reason}`, data: { batch_id: batch } }),
  ];
  await db.batch(stmts as [any, ...any[]]);
  return c.json({ ok: true, expense_voided: exp.length > 0 });
});

// Trả nợ nhà cung cấp: Chuyển khoản / Tiền két → máy ghi khoản chi vào Sổ chi hôm nay.
const PayRequest = z.object({ method: z.enum(['bank', 'cash']) });
ingredientRoutes.post('/ingredients/purchases/:batch/pay', mgr, idempotent, async (c) => {
  const { method } = await body(c, PayRequest);
  const db = c.get('db');
  const storeId = c.get('device').store_id;
  const me = c.get('session');
  const batch = c.req.param('batch');
  const lines = await db.select().from(s.ingredientPurchases).where(and(eq(s.ingredientPurchases.store_id, storeId), eq(s.ingredientPurchases.batch_id, batch))).all();
  if (!lines.length) throw err.notFound('Không tìm thấy phiếu nhập');
  const h = lines[0]!;
  if (h.void) throw err.conflict(ErrorCode.CONFLICT, 'Phiếu đã hủy');
  if (h.payment !== 'debt') throw err.conflict(ErrorCode.CONFLICT, 'Phiếu không ghi nợ');
  if (h.paid) throw err.conflict(ErrorCode.CONFLICT, 'Phiếu đã trả');
  const t = now();
  const day = businessDate(t);
  await assertBookOpen(c, day);
  const shift = method === 'cash' ? await openShift(db, storeId) : null;
  if (method === 'cash' && !shift) throw err.conflict(ErrorCode.SHIFT_NOT_OPEN, 'Chưa mở ca — không trả tiền két được');
  const total = lines.reduce((n, l) => n + l.total, 0);
  const expenseId = uuidv7(t);
  await db.batch([
    db.update(s.ingredientPurchases).set({ paid: true, paid_at: t, updated_at: t }).where(and(eq(s.ingredientPurchases.store_id, storeId), eq(s.ingredientPurchases.batch_id, batch))),
    db.insert(s.expenses).values({
      id: expenseId,
      store_id: storeId,
      business_date: day,
      shift_id: method === 'cash' ? shift!.id : null,
      category: 'nhapphu',
      description: `Trả nợ NL ${h.supplier} — phiếu ${h.business_date}`,
      amount: total,
      source: method,
      photo: h.photo,
      recipient: method === 'bank' ? h.supplier : null,
      staff_id: me.staff_id,
      status: 'done',
      ref_type: 'debt_pay',
      ref_id: batch,
      created_at: t,
      updated_at: t,
    }),
    auditStmt(db, { store_id: storeId, type: AuditType.DEBT_PAY, at: t, staff: { id: me.staff_id, name: me.staff_name }, amount: total, reason: `Trả nợ NL ${h.supplier} (${method === 'bank' ? 'chuyển khoản' : 'tiền két'})`, data: { batch_id: batch } }),
  ]);
  return c.json({ ok: true, batch_id: batch, amount: total, expense_id: expenseId });
});

// ---------------------------------------------------------------- Kiểm kê
const CheckRequest = z.object({
  rows: z
    .array(
      z.object({
        ingredient_id: z.string().min(1).max(64),
        /** Thực tế, phần nghìn của unit. */
        actual: z.number().int().min(0).max(1_000_000_000),
      }),
    )
    .min(1)
    .max(100),
});
ingredientRoutes.post('/ingredients/checks', mgr, idempotent, async (c) => {
  const req = await body(c, CheckRequest);
  const db = c.get('db');
  const storeId = c.get('device').store_id;
  const me = c.get('session');
  const t = now();
  const day = businessDate(t);
  await assertBookOpen(c, day);
  const ings = await db.select().from(s.ingredients).where(and(eq(s.ingredients.store_id, storeId), inArray(s.ingredients.id, req.rows.map((r) => r.ingredient_id)))).all();
  const result: Array<{ ingredient_id: string; name: string; unit: string; system_qty: number; actual_qty: number; diff: number }> = [];
  const stmts: any[] = [];
  req.rows.forEach((r, k) => {
    const i = ings.find((x) => x.id === r.ingredient_id);
    if (!i) throw err.notFound(`Không tìm thấy nguyên liệu ${r.ingredient_id}`);
    // Chênh lệch = máy tính còn − thực tế; tồn đặt lại bằng thực tế.
    const diff = i.stock - r.actual;
    result.push({ ingredient_id: i.id, name: i.name, unit: i.unit, system_qty: i.stock, actual_qty: r.actual, diff });
    stmts.push(
      db.insert(s.ingredientCounts).values({ id: uuidv7(t + k), store_id: storeId, business_date: day, ingredient_id: i.id, system_qty: i.stock, actual_qty: r.actual, diff, staff_id: me.staff_id, created_at: t, updated_at: t }),
      db.update(s.ingredients).set({ stock: r.actual, updated_at: t }).where(and(eq(s.ingredients.store_id, storeId), eq(s.ingredients.id, i.id))),
    );
  });
  stmts.push(
    auditStmt(db, {
      store_id: storeId,
      type: AuditType.ING_COUNT,
      at: t,
      staff: { id: me.staff_id, name: me.staff_name },
      reason: result.map((r) => `${r.name}: máy ${r.system_qty / 1000}, thực ${r.actual_qty / 1000} ${r.unit}`).join('; '),
      data: { rows: result },
    }),
  );
  await db.batch(stmts as [any, ...any[]]);
  return c.json({ ok: true, rows: result }, 201);
});

ingredientRoutes.get('/ingredients/checks', mgr, async (c) => {
  const db = c.get('db');
  const storeId = c.get('device').store_id;
  const to = dayQ(c.req.query('to'), businessDate(now()));
  const from = dayQ(c.req.query('from'), shiftDay(to, -29));
  const ic = s.ingredientCounts;
  const rows = await db
    .select()
    .from(ic)
    .where(and(eq(ic.store_id, storeId), gte(ic.created_at, startOfBusinessDay(from)), lt(ic.created_at, startOfBusinessDay(to) + DAY_MS)))
    .orderBy(desc(ic.created_at))
    .limit(1000)
    .all();
  const [nm, ings] = await Promise.all([staffNames(db, storeId), db.select({ id: s.ingredients.id, name: s.ingredients.name, unit: s.ingredients.unit }).from(s.ingredients).where(eq(s.ingredients.store_id, storeId)).all()]);
  return c.json({
    from,
    to,
    items: rows.map((r) => {
      const i = ings.find((x) => x.id === r.ingredient_id);
      return { id: r.id, day: r.business_date, ingredient_id: r.ingredient_id, name: i?.name ?? r.ingredient_id, unit: i?.unit ?? '', system_qty: r.system_qty, actual_qty: r.actual_qty, diff: r.diff, staff_name: nm(r.staff_id), created_at: iso(r.created_at) };
    }),
  });
});
