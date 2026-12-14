/**
 * Kho thành phẩm — EP-30, EP-31, EP-33 (features/inventory.md) + bật/tắt hết món EP-60 (menu-pricing.md "Hết hàng").
 */
import { and, desc, eq, gte, inArray, lte, sql } from 'drizzle-orm';
import { Hono, type Context } from 'hono';
import { businessDate, ErrorCode, LIMITS, SoldOutRequest, startOfBusinessDay, StockInRequest, uuidv7 } from '@pos/shared';
import { z } from 'zod';
import type { AppEnv } from '../env';
import { schema } from '../db/client';
import { body, err, iso, now } from '../lib/http';
import { denyDisplay, requireBase, requirePerm, requireSession } from '../middleware/auth';
import { idempotent } from '../middleware/idempotency';
import { AuditType, auditStmt } from '../services/audit';
import { approvalEffects, approvalInsert } from '../services/approvals';
import { assertBookOpen } from '../services/books-lock';
import { hub } from '../services/hub';
import { buildStockCount } from '../services/print';

const s = schema;
export const stockRoutes = new Hono<AppEnv>();
stockRoutes.use('*', requireSession, denyDisplay);

// EP-33: tồn hiện tại + phiếu kho hôm nay. Giá vốn chỉ trả cho Chủ (SEC-10).
stockRoutes.get('/stock', async (c) => {
  const db = c.get('db');
  const storeId = c.get('device').store_id;
  const owner = c.get('session').base === 'owner';
  const day = c.req.query('date') ?? businessDate(now());
  const [prods, logs] = await db.batch([
    db.select().from(s.finishedProducts).where(eq(s.finishedProducts.store_id, storeId)).orderBy(sql`rowid`),
    db.select().from(s.stockLogs).where(and(eq(s.stockLogs.store_id, storeId), eq(s.stockLogs.business_date, day))).orderBy(desc(s.stockLogs.created_at)),
  ]);
  return c.json({
    products: prods.map((p) => ({
      id: p.id,
      name: p.name,
      qty: p.qty,
      low: p.low,
      per_con: p.per_con,
      sold: p.sold,
      discard: p.discard,
      meal: p.meal,
      keep: p.keep,
      off: p.off,
      /** Lần gần nhất tồn về 0 do bán (cột "Hết hàng lúc"). */
      sold_out_at: p.sold_out_at ? iso(p.sold_out_at) : null,
      ...(owner ? { cost: p.cost } : {}),
    })),
    logs: logs.map((l) => ({ ...l, created_at: iso(l.created_at), updated_at: iso(l.updated_at), voided_at: l.voided_at ? iso(l.voided_at) : null })),
  });
});

// EP-30: nhập lò. Gia cầm gõ số con → gram theo per_con; heo/sườn gõ gram trên cân.
stockRoutes.post('/stock/in', requirePerm('stock.in'), idempotent, async (c) => {
  const req = await body(c, StockInRequest);
  const db = c.get('db');
  const storeId = c.get('device').store_id;
  const me = c.get('session');
  const p = await db.select().from(s.finishedProducts).where(and(eq(s.finishedProducts.store_id, storeId), eq(s.finishedProducts.id, req.product_id))).get();
  if (!p) throw err.notFound('Không tìm thấy mặt hàng');
  let grams: number;
  if (p.per_con) {
    if (!req.con) throw err.bad(`${p.name}: nhập số con`);
    grams = req.con * p.per_con;
  } else {
    if (!req.grams) throw err.bad(`${p.name}: nhập số kg trên cân`);
    grams = req.grams;
  }
  const t = now();
  // BQGQ: tính giá bình quân gia quyền liên hoàn khi nhập lò
  const inputCost = req.unit_cost ?? null;
  const oldQty = p.qty;
  const oldCost = p.cost;
  let newCost = oldCost;
  if (inputCost !== null) {
    const totalOld = oldQty * oldCost;
    const totalNew = grams * inputCost;
    newCost = oldQty + grams > 0 ? Math.round((totalOld + totalNew) / (oldQty + grams)) : inputCost;
  }
  const costChanged = newCost !== oldCost;
  await db.batch([
    db.insert(s.stockLogs).values({ id: req.id, store_id: storeId, business_date: businessDate(t), product_id: p.id, type: 'in', qty: grams, con: p.per_con ? req.con : null, unit_cost: inputCost, reason: req.note ?? '', staff_id: me.staff_id, created_at: t, updated_at: t }),
    db.update(s.finishedProducts).set({ qty: sql`${s.finishedProducts.qty} + ${grams}`, ...(costChanged ? { cost: newCost } : {}), updated_at: t }).where(and(eq(s.finishedProducts.store_id, storeId), eq(s.finishedProducts.id, p.id))),
    auditStmt(db, { store_id: storeId, type: AuditType.STOCK_IN, at: t, staff: { id: me.staff_id, name: me.staff_name }, amount: null, reason: `${p.name}: +${grams} g${req.con ? ` (${req.con} con)` : ''}${costChanged ? ` · giá vốn ${oldCost}→${newCost}₫/kg` : ''}` }),
  ]);
  const qty = p.qty + grams;
  c.executionCtx.waitUntil(hub.broadcast(c.env, storeId, [{ type: 'stock.changed', data: { product_id: p.id, qty, off: p.off } }]).catch(() => undefined));
  return c.json({ product_id: p.id, added: grams, qty, cost: newCost }, 201);
});

// EP-31: báo bỏ/hỏng hoặc NV ăn (QL duyệt: stock.discard lvl3).
const DiscardRequest = z.object({
  id: z.string().min(1).max(64),
  product_id: z.string().min(1).max(64),
  grams: z.number().int().min(1).max(500_000),
  kind: z.enum(['out', 'meal']),
  reason: z.string().min(1).max(200),
});
stockRoutes.post('/stock/discard', requirePerm('stock.discard'), idempotent, async (c) => {
  const req = await body(c, DiscardRequest);
  const db = c.get('db');
  const storeId = c.get('device').store_id;
  const me = c.get('session');
  const approver = c.get('approver');
  const p = await db.select().from(s.finishedProducts).where(and(eq(s.finishedProducts.store_id, storeId), eq(s.finishedProducts.id, req.product_id))).get();
  if (!p) throw err.notFound('Không tìm thấy mặt hàng');
  const t = now();
  const fp = s.finishedProducts;
  const counterSet = req.kind === 'meal' ? { meal: sql`${fp.meal} + ${req.grams}` } : { discard: sql`${fp.discard} + ${req.grams}` };
  await db.batch([
    db.insert(s.stockLogs).values({ id: req.id, store_id: storeId, business_date: businessDate(t), product_id: p.id, type: req.kind, qty: req.grams, reason: req.reason, staff_id: me.staff_id, approved_by: approver?.id ?? null, created_at: t, updated_at: t }),
    db
      .update(s.finishedProducts)
      .set({ qty: sql`${fp.qty} - ${req.grams}`, ...counterSet, updated_at: t })
      .where(and(eq(s.finishedProducts.store_id, storeId), eq(s.finishedProducts.id, p.id))),
    auditStmt(db, { store_id: storeId, type: AuditType.STOCK_DISCARD, at: t, staff: { id: me.staff_id, name: me.staff_name }, approver, reason: `${p.name} -${req.grams} g (${req.kind === 'meal' ? 'NV ăn' : 'bỏ/hỏng'}): ${req.reason}` }),
  ]);
  const qty = p.qty - req.grams;
  c.executionCtx.waitUntil(hub.broadcast(c.env, storeId, [{ type: 'stock.changed', data: { product_id: p.id, qty, off: p.off } }]).catch(() => undefined));
  return c.json({ product_id: p.id, qty }, 201);
});

// Bật/tắt hết món thủ công (pos.soldOut — NV không có, chủ dự án chốt 12/12/2026).
stockRoutes.patch('/menu/items/:id/availability', requirePerm('pos.soldOut'), async (c) => {
  const req = await body(c, SoldOutRequest);
  const db = c.get('db');
  const storeId = c.get('device').store_id;
  const me = c.get('session');
  const id = c.req.param('id');
  const item = await db.select().from(s.menuItems).where(and(eq(s.menuItems.store_id, storeId), eq(s.menuItems.id, id))).get();
  if (!item) throw err.notFound('Không tìm thấy món');
  const t = now();
  await db.batch([
    db.update(s.menuItems).set({ available: req.available, updated_at: t }).where(and(eq(s.menuItems.store_id, storeId), eq(s.menuItems.id, id))),
    auditStmt(db, { store_id: storeId, type: AuditType.SOLD_OUT, at: t, staff: { id: me.staff_id, name: me.staff_name }, reason: `${item.name}: ${req.available ? 'bật bán' : 'hết món'}` }),
  ]);
  c.executionCtx.waitUntil(hub.broadcast(c.env, storeId, [{ type: 'menu.changed', data: {} }]).catch(() => undefined));
  return c.json({ id, available: req.available });
});


// ---------------------------------------------------------------- Lịch sử kho (inventory.md "Lịch sử kho")
stockRoutes.get('/stock/history', async (c) => {
  const db = c.get('db');
  const storeId = c.get('device').store_id;
  const to = c.req.query('to') ?? businessDate(now());
  const from = c.req.query('from') ?? to;
  const type = c.req.query('type'); // in | out (bỏ·NV ăn) | count | ingredient
  const rows = type === 'ingredient' ? [] : await db
    .select()
    .from(s.stockLogs)
    .where(
      and(
        eq(s.stockLogs.store_id, storeId),
        gte(s.stockLogs.business_date, from),
        lte(s.stockLogs.business_date, to),
        type === 'in' ? eq(s.stockLogs.type, 'in') : type === 'out' ? inArray(s.stockLogs.type, ['out', 'meal']) : type === 'count' ? eq(s.stockLogs.type, 'count') : undefined,
      ),
    )
    .orderBy(desc(s.stockLogs.created_at))
    .limit(500)
    .all();
  const [staff, prods] = await db.batch([
    db.select({ id: s.staff.id, name: s.staff.name }).from(s.staff).where(eq(s.staff.store_id, storeId)),
    db.select({ id: s.finishedProducts.id, name: s.finishedProducts.name }).from(s.finishedProducts).where(eq(s.finishedProducts.store_id, storeId)),
  ]);
  const nm = (id: string | null) => (id ? staff.find((x) => x.id === id)?.name ?? '' : null);
  const pending = await db.select().from(s.approvalRequests).where(and(eq(s.approvalRequests.store_id, storeId), eq(s.approvalRequests.status, 'pending'), inArray(s.approvalRequests.type, ['stock_edit', 'stock_void']))).all();
  // Bộ lọc "Nguyên liệu" (inventory.md "Lịch sử kho"): phiếu nhập NL + kiểm kê NL. qty = phần nghìn đơn vị.
  const ingRows: any[] = [];
  if (!type || type === 'ingredient') {
    const [ings, buys, cnts] = await db.batch([
      db.select({ id: s.ingredients.id, name: s.ingredients.name, unit: s.ingredients.unit }).from(s.ingredients).where(eq(s.ingredients.store_id, storeId)),
      db.select().from(s.ingredientPurchases).where(and(eq(s.ingredientPurchases.store_id, storeId), gte(s.ingredientPurchases.business_date, from), lte(s.ingredientPurchases.business_date, to))),
      db.select().from(s.ingredientCounts).where(and(eq(s.ingredientCounts.store_id, storeId), gte(s.ingredientCounts.business_date, from), lte(s.ingredientCounts.business_date, to))),
    ]);
    const ing = (id: string) => ings.find((x) => x.id === id);
    for (const b of buys) {
      ingRows.push({
        id: b.id, business_date: b.business_date, product_id: b.ingredient_id, product_name: ing(b.ingredient_id)?.name ?? b.ingredient_id, unit: ing(b.ingredient_id)?.unit ?? '',
        type: 'ing_in', qty: b.qty, con: null, reason: `${b.supplier} · ${b.payment === 'debt' ? 'nợ' : b.payment === 'bank' ? 'CK' : 'tiền mặt'}`, staff_id: b.staff_id, staff_name: nm(b.staff_id),
        approved_name: null, void: b.void, void_reason: b.void_reason, voided_name: nm(b.voided_by), voided_at: null, edit_of: null, old_qty: null, pending: null,
        created_at: iso(b.created_at), updated_at: iso(b.updated_at),
      });
    }
    for (const k of cnts) {
      ingRows.push({
        id: k.id, business_date: k.business_date, product_id: k.ingredient_id, product_name: ing(k.ingredient_id)?.name ?? k.ingredient_id, unit: ing(k.ingredient_id)?.unit ?? '',
        type: 'ing_count', qty: k.actual_qty, con: null, reason: `Máy ${k.system_qty / 1000} → đếm ${k.actual_qty / 1000} (lệch ${-k.diff / 1000})`, staff_id: k.staff_id, staff_name: nm(k.staff_id),
        approved_name: null, void: false, void_reason: null, voided_name: null, voided_at: null, edit_of: null, old_qty: null, pending: null,
        created_at: iso(k.created_at), updated_at: iso(k.updated_at),
      });
    }
  }
  return c.json({
    items: [...ingRows, ...rows.map((l) => ({
      ...l,
      product_name: prods.find((p) => p.id === l.product_id)?.name ?? l.product_id,
      staff_name: nm(l.staff_id),
      approved_name: nm(l.approved_by),
      voided_name: nm(l.voided_by),
      // Phiếu "Đã sửa": dòng mới trỏ về dòng cũ (edit_of) — UI hiện số cũ → số mới.
      old_qty: l.edit_of ? rows.find((x) => x.id === l.edit_of)?.qty ?? null : null,
      pending: pending.find((p) => p.ref_id === l.id)?.type ?? null,
      created_at: iso(l.created_at),
      updated_at: iso(l.updated_at),
      voided_at: l.voided_at ? iso(l.voided_at) : null,
    }))].sort((a, b) => (a.created_at < b.created_at ? 1 : -1)),
  });
});

// ---------------------------------------------------------------- Sửa / Hủy phiếu kho (inventory.md) → hàng đợi duyệt
// QL: phiếu của mình trong 30 phút, gửi duyệt (approval-workflow.md "Chỉnh sửa / Void phiếu kho: Luôn").
// Chủ: mọi phiếu, làm ngay.
const StockEditRequest = z.object({ qty: z.number().int().min(1).max(500_000), reason: z.string().min(1).max(200) });
const StockVoidRequest = z.object({ reason: z.string().min(1).max(200) });

async function stockChange(c: Context<AppEnv>, kind: 'stock_edit' | 'stock_void', reason: string, newQty?: number) {
  const db = c.get('db');
  const me = c.get('session');
  const storeId = c.get('device').store_id;
  const log = await db.select().from(s.stockLogs).where(and(eq(s.stockLogs.id, c.req.param('id')!), eq(s.stockLogs.store_id, storeId))).get();
  if (!log) throw err.notFound('Không tìm thấy phiếu kho');
  if (log.void) throw err.conflict(ErrorCode.CONFLICT, 'Phiếu đã sửa hoặc đã hủy');
  if (log.type === 'count') throw err.conflict(ErrorCode.CONFLICT, 'Phiếu chốt kho không sửa được');
  await assertBookOpen(c, log.business_date);
  const t = now();
  if (me.base !== 'owner') {
    if (log.staff_id !== me.staff_id) throw err.forbidden(ErrorCode.FORBIDDEN, 'Quản lý chỉ sửa/hủy phiếu của mình');
    if (t - log.created_at > LIMITS.STOCK_EDIT_MINUTES * 60_000) throw err.forbidden(ErrorCode.FORBIDDEN, `Quá ${LIMITS.STOCK_EDIT_MINUTES} phút — nhờ Chủ sửa`);
  }
  const dup = await db.select({ id: s.approvalRequests.id }).from(s.approvalRequests).where(and(eq(s.approvalRequests.ref_id, log.id), eq(s.approvalRequests.status, 'pending'))).get();
  if (dup) throw err.conflict(ErrorCode.CONFLICT, 'Phiếu này đang chờ duyệt');
  const prod = await db.select({ name: s.finishedProducts.name }).from(s.finishedProducts).where(and(eq(s.finishedProducts.store_id, storeId), eq(s.finishedProducts.id, log.product_id))).get();
  const who = { id: me.staff_id, name: me.staff_name };
  const label = `${prod?.name ?? log.product_id} ${log.type} ${log.qty} g${kind === 'stock_edit' ? ` → ${newQty} g` : ' (hủy)'}: ${reason}`;
  const ap = approvalInsert(db, { store_id: storeId, type: kind, ref_id: log.id, payload: { new_qty: newQty, new_id: uuidv7(t), reason }, amount: null, reason: label, by: who, approver_base: 'manager', t });
  if (me.base !== 'owner') {
    await db.batch([ap.stmt, auditStmt(db, { store_id: storeId, type: kind === 'stock_edit' ? AuditType.STOCK_EDIT : AuditType.STOCK_VOID, at: t, staff: who, reason: `Gửi duyệt: ${label}` })]);
    c.executionCtx.waitUntil(hub.broadcast(c.env, storeId, [{ type: 'approval.requested', data: { request_id: ap.id, type: kind, amount: null, by: me.staff_name } }]).catch(() => undefined));
    return c.json({ ok: true, status: 'pending', approval_id: ap.id, message: 'Đã gửi yêu cầu duyệt' }, 202);
  }
  // Chủ: ghi yêu cầu đã duyệt luôn để lịch sử thống nhất.
  const fake = { id: ap.id, store_id: storeId, type: kind, ref_id: log.id, payload: JSON.stringify({ new_qty: newQty, new_id: uuidv7(t), reason }), requested_by: me.staff_id } as typeof s.approvalRequests.$inferSelect;
  const fx = await approvalEffects(db, fake, 'approved', me.staff_id, null, t);
  await db.batch([...fx.stmts as any[], auditStmt(db, { store_id: storeId, type: kind === 'stock_edit' ? AuditType.STOCK_EDIT : AuditType.STOCK_VOID, at: t, staff: who, reason: label })] as unknown as [any, ...any[]]);
  const p = await db.select().from(s.finishedProducts).where(and(eq(s.finishedProducts.store_id, storeId), eq(s.finishedProducts.id, log.product_id))).get();
  if (p) c.executionCtx.waitUntil(hub.broadcast(c.env, storeId, [{ type: 'stock.changed', data: { product_id: p.id, qty: p.qty, off: p.off } }]).catch(() => undefined));
  return c.json({ ok: true, status: 'done' });
}
stockRoutes.post('/stock/logs/:id/edit', requirePerm('stock.edit'), async (c) => {
  const req = await body(c, StockEditRequest);
  return stockChange(c, 'stock_edit', req.reason, req.qty);
});
stockRoutes.post('/stock/logs/:id/void', requirePerm('stock.void'), async (c) => {
  const req = await body(c, StockVoidRequest);
  return stockChange(c, 'stock_void', req.reason);
});

// ---------------------------------------------------------------- EP-32 Chốt kho cuối ngày (inventory.md "Chốt kho cuối ngày")
const StockCheckRequest = z.object({
  id: z.string().min(1).max(64),
  rows: z
    .array(
      z.object({
        product_id: z.string().min(1).max(64),
        /** Cân thực (gram). */
        actual: z.number().int().min(0).max(500_000),
        /** Giữ sang mai (gram); phần còn lại = Bỏ đi. Món không giữ qua đêm: máy điền 0. */
        keep: z.number().int().min(0).max(500_000),
        note: z.string().max(200).optional(),
      }),
    )
    .min(1)
    .max(50),
  /** Ảnh phần bỏ cuối ngày (bắt buộc khi có bỏ). */
  photo: z.string().max(200).nullable().optional(),
  note: z.string().max(300).optional(),
});
stockRoutes.post('/stock/checks', requirePerm('stock.close'), idempotent, async (c) => {
  const req = await body(c, StockCheckRequest);
  const db = c.get('db');
  const me = c.get('session');
  const storeId = c.get('device').store_id;
  const t = now();
  const day = businessDate(t);
  await assertBookOpen(c, day);
  const done = await db.select({ id: s.stockCounts.id }).from(s.stockCounts).where(and(eq(s.stockCounts.store_id, storeId), eq(s.stockCounts.business_date, day))).get();
  if (done) throw err.conflict(ErrorCode.CONFLICT, 'Hôm nay đã chốt kho');
  const [prods, ins] = await db.batch([
    db.select().from(s.finishedProducts).where(eq(s.finishedProducts.store_id, storeId)).orderBy(sql`rowid`),
    db
      .select({ product_id: s.stockLogs.product_id, qty: sql<number>`coalesce(sum(${s.stockLogs.qty}), 0)` })
      .from(s.stockLogs)
      .where(and(eq(s.stockLogs.store_id, storeId), eq(s.stockLogs.business_date, day), eq(s.stockLogs.type, 'in'), eq(s.stockLogs.void, false)))
      .groupBy(s.stockLogs.product_id),
  ]);
  const who = { id: me.staff_id, name: me.staff_name };
  const stmts: any[] = [];
  const printRows: Array<{ name: string; pos: number; actual: number }> = [];
  const result: Array<{ product_id: string; pos: number; actual: number; variance: number; variance_pct: number; discard: number; keep: number }> = [];
  let anyDiscard = false;
  for (const r of req.rows) {
    const p = prods.find((x) => x.id === r.product_id);
    if (!p) throw err.notFound(`Không tìm thấy mặt hàng ${r.product_id}`);
    if (r.keep > r.actual) throw err.bad(`${p.name}: giữ lại không được lớn hơn cân thực`);
    if (!p.keep && r.keep > 0 && !r.note?.trim()) throw err.bad(`${p.name}: món không giữ qua đêm — ghi lý do khi giữ lại`);
    const pos = Math.max(0, p.qty);
    const variance = pos - r.actual;
    const inQty = ins.find((x) => x.product_id === p.id)?.qty ?? 0;
    // Hao hụt = (Máy tính còn − Cân thực) / Tổng nhập trong ngày (phần nghìn).
    const pct = inQty > 0 ? Math.round((variance * 1000) / inQty) : 0;
    if (Math.abs(pct) > 50 && !(r.note?.trim() || req.note?.trim())) throw err.rule(ErrorCode.VALIDATION, `${p.name}: lệch ${(pct / 10).toFixed(1)}% > 5% — cân lại lần 2 và ghi lý do`);
    const discard = r.actual - r.keep;
    if (discard > 0) anyDiscard = true;
    stmts.push(
      db.insert(s.stockCounts).values({
        id: uuidv7(t), store_id: storeId, business_date: day, product_id: p.id, pos_qty: pos, actual_qty: r.actual, variance, variance_pct: pct, in_qty: inQty,
        discard_qty: discard, keep_qty: r.keep, note: r.note?.trim() || req.note?.trim() || null, photo: req.photo ?? null, closed_by: me.staff_id, confirmed_by: me.staff_id, closed_at: t, created_at: t, updated_at: t,
      }),
      db.insert(s.stockLogs).values({ id: uuidv7(t), store_id: storeId, business_date: day, product_id: p.id, type: 'count', qty: r.actual, reason: `Chốt kho: máy ${pos} g, cân ${r.actual} g, giữ ${r.keep} g${r.note ? ` — ${r.note}` : ''}`, staff_id: me.staff_id, photo: req.photo ?? null, created_at: t, updated_at: t }),
      // Tồn đặt lại = phần giữ sang mai; ghi hao hụt + bỏ cuối ngày.
      db
        .update(s.finishedProducts)
        .set({ qty: r.keep, shrink: sql`${s.finishedProducts.shrink} + ${variance}`, discard: sql`${s.finishedProducts.discard} + ${discard}`, updated_at: t })
        .where(and(eq(s.finishedProducts.store_id, storeId), eq(s.finishedProducts.id, p.id))),
    );
    printRows.push({ name: p.name, pos, actual: r.actual });
    result.push({ product_id: p.id, pos, actual: r.actual, variance, variance_pct: pct, discard, keep: r.keep });
  }
  if (anyDiscard && !req.photo) throw err.rule(ErrorCode.VALIDATION, 'Phần bỏ cuối ngày: phải chụp ảnh');
  const payload = buildStockCount({ day, by: me.staff_name, rows: printRows, note: req.note ?? null });
  const jobId = uuidv7(t);
  stmts.push(
    db.insert(s.printJobs).values({ id: jobId, store_id: storeId, type: 'stock', status: 'pending', payload, created_at: t, updated_at: t }),
    auditStmt(db, { store_id: storeId, type: AuditType.STOCK_COUNT, at: t, staff: who, reason: result.map((x) => `${x.product_id}: ${x.variance} g (${(x.variance_pct / 10).toFixed(1)}%)`).join(', '), data: { rows: result } }),
  );
  await db.batch(stmts as [any, ...any[]]);
  const events: any[] = result.map((x) => ({ type: 'stock.changed', data: { product_id: x.product_id, qty: x.keep, off: prods.find((p) => p.id === x.product_id)?.off ?? false } }));
  c.executionCtx.waitUntil(Promise.allSettled([hub.broadcast(c.env, storeId, events), hub.pushPrint(c.env, storeId, [{ job_id: jobId, order_id: null, payload }])]));
  return c.json({ ok: true, rows: result }, 201);
});

// ---------------------------------------------------------------- Bảng hao hụt 7 ngày + Gợi ý quay ngày mai
stockRoutes.get('/stock/shrink', async (c) => {
  const db = c.get('db');
  const storeId = c.get('device').store_id;
  const days = Math.min(31, Math.max(1, Number(c.req.query('days') ?? 7)));
  const today = businessDate(now());
  const from = businessDate(now() - days * 86_400_000);
  const rows = await db.select().from(s.stockCounts).where(and(eq(s.stockCounts.store_id, storeId), gte(s.stockCounts.business_date, from), lte(s.stockCounts.business_date, today))).orderBy(s.stockCounts.business_date).all();
  return c.json({
    items: rows.map((r) => ({ day: r.business_date, product_id: r.product_id, pos: r.pos_qty, actual: r.actual_qty, variance: r.variance, variance_pct: r.variance_pct, in_qty: r.in_qty, discard: r.discard_qty, keep: r.keep_qty, note: r.note, photo: r.photo })),
  });
});

stockRoutes.get('/stock/suggest', async (c) => {
  const db = c.get('db');
  const storeId = c.get('device').store_id;
  const t = now();
  const tomorrow = businessDate(t + 86_400_000);
  const lastWeekSame = businessDate(t + 86_400_000 - 7 * 86_400_000);
  const [prods, sum, counts, pre] = await db.batch([
    db.select().from(s.finishedProducts).where(eq(s.finishedProducts.store_id, storeId)).orderBy(sql`rowid`),
    db.select().from(s.dailySummaries).where(and(eq(s.dailySummaries.store_id, storeId), eq(s.dailySummaries.business_date, lastWeekSame))),
    db.select().from(s.stockCounts).where(and(eq(s.stockCounts.store_id, storeId), eq(s.stockCounts.business_date, lastWeekSame))),
    db.select({ id: s.orders.id }).from(s.orders).where(and(eq(s.orders.store_id, storeId), eq(s.orders.type, 'preorder'), eq(s.orders.status, 'new'), sql`${s.orders.pickup_at} >= ${startOfBusinessDay(tomorrow)}`, sql`${s.orders.pickup_at} < ${startOfBusinessDay(tomorrow) + 86_400_000}`)),
  ]);
  const sold = sum[0] ? (JSON.parse(sum[0].sold_json) as Record<string, number>) : {};
  // Đơn đặt trước ngày mai: cộng gram theo quy đổi.
  const preGrams = new Map<string, number>();
  if (pre.length) {
    const items = await db.select().from(s.orderItems).where(inArray(s.orderItems.order_id, pre.map((o) => o.id))).all();
    const us = await db.select().from(s.unitStock).where(eq(s.unitStock.store_id, storeId)).all();
    for (const i of items.filter((x) => x.status !== 'void')) for (const u of us.filter((x) => x.unit_id === i.unit_id)) preGrams.set(u.product_id, (preGrams.get(u.product_id) ?? 0) + u.grams * i.qty);
  }
  return c.json({
    day: tomorrow,
    based_on: lastWeekSame,
    items: prods.map((p) => {
      const cnt = counts.find((x) => x.product_id === p.id);
      let base = sold[p.id] ?? 0;
      const lastWeek = base;
      const notes: string[] = [];
      // Hết sớm (chốt kho tuần trước còn 0) → +15%; hàng bỏ > 5% → −10%.
      if (cnt && cnt.actual_qty === 0 && base > 0) {
        base = Math.round(base * 1.15);
        notes.push('hết sớm → +15%');
      } else if (cnt && cnt.in_qty > 0 && cnt.discard_qty * 1000 > cnt.in_qty * 50) {
        base = Math.round(base * 0.9);
        notes.push('bỏ > 5% → −10%');
      }
      const preQ = preGrams.get(p.id) ?? 0;
      if (preQ) notes.push(`đơn hẹn +${preQ} g`);
      const grams = base + preQ;
      return { product_id: p.id, name: p.name, grams, con: p.per_con ? Math.ceil(grams / p.per_con) : null, sold_last_week: lastWeek, notes };
    }),
  });
});

// ---------------------------------------------------------------- Danh mục & ngưỡng (Kho › Danh mục & ngưỡng, theo prototype)
// Chủ: thêm / sửa / ngưng mặt hàng, giá vốn/kg (SEC-10). QL: chỉ sửa tên, ngưỡng sắp hết, giữ qua đêm. Mọi thay đổi ghi nhật ký kiểm soát.
const mgrOrOwner = requireBase('owner', 'manager');
const ProductCreate = z.object({
  name: z.string().trim().min(1).max(60),
  /** Gram mỗi con; null = bán theo kg. */
  per_con: z.number().int().min(1).max(100_000).nullable(),
  low: z.number().int().min(0).max(1_000_000),
  keep: z.boolean().default(false),
  cost: z.number().int().min(0).max(100_000_000).default(0),
});
stockRoutes.post('/stock/products', requireBase('owner'), async (c) => {
  const req = await body(c, ProductCreate);
  const db = c.get('db');
  const storeId = c.get('device').store_id;
  const me = c.get('session');
  const t = now();
  const id = uuidv7(t);
  const cost = me.base === 'owner' ? req.cost : 0;
  await db.batch([
    db.insert(s.finishedProducts).values({ id, store_id: storeId, name: req.name, per_con: req.per_con, low: req.low, keep: req.keep, cost, qty: 0, created_at: t, updated_at: t }),
    auditStmt(db, { store_id: storeId, type: AuditType.PRODUCT_EDIT, at: t, staff: { id: me.staff_id, name: me.staff_name }, reason: `Thêm mặt hàng kho ${req.name}` }),
  ]);
  return c.json({ ok: true, id }, 201);
});

const ProductPatch = ProductCreate.partial().extend({ off: z.boolean().optional() });
stockRoutes.patch('/stock/products/:id', mgrOrOwner, async (c) => {
  const req = await body(c, ProductPatch);
  const db = c.get('db');
  const storeId = c.get('device').store_id;
  const me = c.get('session');
  const id = c.req.param('id');
  const cur = await db.select().from(s.finishedProducts).where(and(eq(s.finishedProducts.store_id, storeId), eq(s.finishedProducts.id, id))).get();
  if (!cur) throw err.notFound('Không tìm thấy mặt hàng');
  if (me.base !== 'owner' && (req.cost !== undefined || req.off !== undefined || (req.per_con !== undefined && req.per_con !== cur.per_con))) {
    throw err.forbidden(ErrorCode.FORBIDDEN, 'Giá vốn, kg mỗi con, ngưng mặt hàng do chủ cửa hàng làm');
  }
  const changes = Object.entries(req).filter(([k, v]) => v !== undefined && (cur as Record<string, unknown>)[k] !== v);
  if (!changes.length) return c.json({ ok: true, id });
  const t = now();
  const LABEL: Record<string, string> = { name: 'tên', per_con: 'g/con', low: 'ngưỡng (g)', keep: 'giữ qua đêm', cost: 'giá vốn/kg', off: 'ngưng' };
  await db.batch([
    db.update(s.finishedProducts).set({ ...Object.fromEntries(changes), updated_at: t }).where(and(eq(s.finishedProducts.store_id, storeId), eq(s.finishedProducts.id, id))),
    auditStmt(db, {
      store_id: storeId, type: AuditType.PRODUCT_EDIT, at: t, staff: { id: me.staff_id, name: me.staff_name },
      reason: `${cur.name}: ${changes.map(([k, v]) => `${LABEL[k] ?? k} ${String((cur as Record<string, unknown>)[k] ?? '—')} → ${String(v ?? '—')}`).join(', ')}`,
    }),
  ]);
  if (req.off !== undefined) c.executionCtx.waitUntil(hub.broadcast(c.env, storeId, [{ type: 'stock.changed', data: { product_id: id, qty: cur.qty, off: req.off } }]).catch(() => undefined));
  return c.json({ ok: true, id });
});
