/**
 * Thịt sống — EP-34 (features/raw-meat.md, entities.md §5 RawMeat/RawBuy/RawLoss/RawCount/RawHistory).
 * Dòng kiểm soát: Mua vào → Vào lò (StockMove type=in, cột `con`) → Đếm tủ → Đối chiếu trại.
 * Trả tiền két / chuyển khoản → máy tự ghi Sổ chi (expenses.ref_type = 'raw_buy', danh mục nhapthit).
 */
import { and, desc, eq, gte, inArray, isNull, lte, sql } from 'drizzle-orm';
import { Hono, type Context } from 'hono';
import { businessDate, ErrorCode, uuidv7 } from '@pos/shared';
import { z } from 'zod';
import type { AppEnv } from '../env';
import type { DB } from '../db/client';
import { schema } from '../db/client';
import { body, err, iso, now } from '../lib/http';
import { denyDisplay, requireBase, requirePerm, requireSession } from '../middleware/auth';
import { idempotent } from '../middleware/idempotency';
import { AuditType, auditStmt } from '../services/audit';
import { assertBookOpen } from '../services/books-lock';
import { isStorePhotoKey } from './uploads';

const s = schema;
export const rawRoutes = new Hono<AppEnv>();
rawRoutes.use('*', requireSession, denyDisplay);

const DAY_RE = /^\d{4}-\d{2}-\d{2}$/;
const dayQ = (v: string | undefined, def: string) => (v && DAY_RE.test(v) ? v : def);
const shiftDay = (day: string, n: number) => new Date(Date.parse(`${day}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);

interface RawType {
  id: string;
  name: string;
  per_con: number;
}

/**
 * Loại thịt sống của quán. Bảng raw_meats chưa có dữ liệu → lấy theo thành phẩm gia cầm (có per_con):
 * id trùng thành phẩm ("vitquay", "gaquay") để lấy "Vào lò" từ stock_logs (entities.md).
 */
async function rawTypes(db: DB, storeId: string): Promise<Array<RawType & { stored: boolean }>> {
  const [raws, prods] = await db.batch([
    db.select().from(s.rawMeats).where(eq(s.rawMeats.store_id, storeId)),
    db.select({ id: s.finishedProducts.id, name: s.finishedProducts.name, per_con: s.finishedProducts.per_con }).from(s.finishedProducts).where(eq(s.finishedProducts.store_id, storeId)),
  ]);
  const out: Array<RawType & { stored: boolean }> = raws.map((r) => ({ id: r.id, name: r.name, per_con: r.per_con, stored: true }));
  for (const p of prods) {
    if (!p.per_con || out.some((r) => r.id === p.id)) continue;
    out.push({ id: p.id, name: `${p.name.replace(/\s*quay$/i, '')} sống`, per_con: p.per_con, stored: false });
  }
  return out;
}

async function staffNames(db: DB, storeId: string) {
  const rows = await db.select({ id: s.staff.id, name: s.staff.name }).from(s.staff).where(eq(s.staff.store_id, storeId)).all();
  const m = new Map(rows.map((r) => [r.id, r.name]));
  return (id: string | null | undefined) => (id ? m.get(id) ?? '' : null);
}

async function openShift(db: DB, storeId: string) {
  return db.select().from(s.shifts).where(and(eq(s.shifts.store_id, storeId), isNull(s.shifts.closed_at))).orderBy(desc(s.shifts.opened_at)).get();
}

export interface RawHistoryRow {
  day: string;
  raw_id: string;
  bought: number;
  used: number;
  loss: number;
  /** Tồn đầu ngày (= số đếm tủ hôm trước nếu có, không thì "Phải còn" hôm trước). */
  opening: number;
  /** Phải còn = đầu ngày + Mua vào − Vào lò − Chết/hỏng. */
  expected: number;
  counted: number | null;
  /** Đếm được − Phải còn (âm = thiếu con). */
  diff: number | null;
  counted_by: string | null;
  counted_at: number | null;
}

/**
 * RawHistory (entities.md) — bảng tính từ RawBuy, StockMove(in), RawLoss, RawCount; "Phải còn" cộng dồn từ ngày trước.
 * Ngày đã đếm tủ: ngày sau bắt đầu từ số đếm thực tế (lệch đã báo ở ngày đó, không cộng dồn lại).
 */
async function rawHistory(db: DB, storeId: string, ids: string[], to: string): Promise<RawHistoryRow[]> {
  if (!ids.length) return [];
  const [buys, used, losses, counts] = await db.batch([
    db
      .select({ day: s.rawBuys.business_date, raw_id: s.rawBuys.raw_id, n: sql<number>`coalesce(sum(${s.rawBuys.con}), 0)` })
      .from(s.rawBuys)
      .where(and(eq(s.rawBuys.store_id, storeId), eq(s.rawBuys.void, false), lte(s.rawBuys.business_date, to)))
      .groupBy(s.rawBuys.business_date, s.rawBuys.raw_id),
    db
      .select({ day: s.stockLogs.business_date, raw_id: s.stockLogs.product_id, n: sql<number>`coalesce(sum(${s.stockLogs.con}), 0)` })
      .from(s.stockLogs)
      .where(and(eq(s.stockLogs.store_id, storeId), eq(s.stockLogs.type, 'in'), eq(s.stockLogs.void, false), inArray(s.stockLogs.product_id, ids), lte(s.stockLogs.business_date, to)))
      .groupBy(s.stockLogs.business_date, s.stockLogs.product_id),
    db
      .select({ day: s.rawLosses.business_date, raw_id: s.rawLosses.raw_id, n: sql<number>`coalesce(sum(${s.rawLosses.con}), 0)` })
      .from(s.rawLosses)
      .where(and(eq(s.rawLosses.store_id, storeId), lte(s.rawLosses.business_date, to)))
      .groupBy(s.rawLosses.business_date, s.rawLosses.raw_id),
    db
      .select()
      .from(s.rawCounts)
      .where(and(eq(s.rawCounts.store_id, storeId), lte(s.rawCounts.business_date, to)))
      .orderBy(s.rawCounts.created_at),
  ]);
  const k = (day: string, raw: string) => `${day}|${raw}`;
  const mB = new Map(buys.map((x) => [k(x.day, x.raw_id), Number(x.n)]));
  const mU = new Map(used.map((x) => [k(x.day, x.raw_id), Number(x.n)]));
  const mL = new Map(losses.map((x) => [k(x.day, x.raw_id), Number(x.n)]));
  // Đếm lại trong ngày: lấy lần đếm sau cùng.
  const mC = new Map<string, (typeof counts)[number]>();
  for (const c of counts) mC.set(k(c.business_date, c.raw_id), c);
  const days = [...new Set([...buys, ...used, ...losses].map((x) => x.day).concat(counts.map((x) => x.business_date)))].sort();
  const out: RawHistoryRow[] = [];
  for (const raw of ids) {
    let carry = 0;
    for (const day of days) {
      const bought = mB.get(k(day, raw)) ?? 0;
      const u = mU.get(k(day, raw)) ?? 0;
      const loss = mL.get(k(day, raw)) ?? 0;
      const cnt = mC.get(k(day, raw));
      if (!bought && !u && !loss && !cnt) continue;
      const expected = carry + bought - u - loss;
      out.push({
        day,
        raw_id: raw,
        bought,
        used: u,
        loss,
        opening: carry,
        expected,
        counted: cnt ? cnt.counted : null,
        diff: cnt ? cnt.counted - expected : null,
        counted_by: cnt?.staff_id ?? null,
        counted_at: cnt?.created_at ?? null,
      });
      carry = cnt ? cnt.counted : expected;
    }
  }
  return out;
}

/** "Phải còn" hiện tại của từng loại (dùng khi đếm tủ). */
async function expectedNow(db: DB, storeId: string, ids: string[], day: string) {
  const rows = await rawHistory(db, storeId, ids, day);
  const m = new Map<string, number>();
  for (const id of ids) {
    const mine = rows.filter((r) => r.raw_id === id);
    const last = mine[mine.length - 1];
    if (!last) m.set(id, 0);
    else if (last.day === day) m.set(id, last.expected);
    else m.set(id, last.counted ?? last.expected);
  }
  return m;
}

/** "1 người làm cả 2 đầu": người ghi phiếu mua = người nhập lò cùng loại, cùng ngày (raw-meat.md "Nhập lò → Kiểm soát"). */
async function sameHandsAlerts(db: DB, storeId: string, from: string, to: string) {
  const rows = await db
    .select({ day: s.rawBuys.business_date, raw_id: s.rawBuys.raw_id, staff_id: s.rawBuys.staff_id })
    .from(s.rawBuys)
    .innerJoin(
      s.stockLogs,
      and(
        eq(s.stockLogs.store_id, s.rawBuys.store_id),
        eq(s.stockLogs.business_date, s.rawBuys.business_date),
        eq(s.stockLogs.product_id, s.rawBuys.raw_id),
        eq(s.stockLogs.staff_id, s.rawBuys.staff_id),
        eq(s.stockLogs.type, 'in'),
        eq(s.stockLogs.void, false),
      ),
    )
    .where(and(eq(s.rawBuys.store_id, storeId), eq(s.rawBuys.void, false), gte(s.rawBuys.business_date, from), lte(s.rawBuys.business_date, to)))
    .groupBy(s.rawBuys.business_date, s.rawBuys.raw_id, s.rawBuys.staff_id)
    .all();
  return rows;
}

function pubBuy(b: typeof s.rawBuys.$inferSelect, nm: (id: string | null | undefined) => string | null, typeName: (id: string) => string) {
  return {
    id: b.id,
    day: b.business_date,
    raw_id: b.raw_id,
    raw_name: typeName(b.raw_id),
    con: b.con,
    amount: b.amount,
    supplier: b.supplier,
    payment: b.payment,
    paid: b.paid,
    paid_at: b.paid_at ? iso(b.paid_at) : null,
    photo: b.photo,
    staff_id: b.staff_id,
    staff_name: nm(b.staff_id),
    flag: b.flag ? (JSON.parse(b.flag) as unknown) : null,
    farm_checked: b.farm_checked,
    void: b.void,
    void_reason: b.void_reason,
    voided_name: nm(b.voided_by),
    created_at: iso(b.created_at),
  };
}

// ---------------------------------------------------------------- Tổng quan tab Thịt sống
rawRoutes.get('/raw-meat', requirePerm('stock.raw'), async (c) => {
  const db = c.get('db');
  const storeId = c.get('device').store_id;
  const today = businessDate(now());
  const types = await rawTypes(db, storeId);
  const ids = types.map((t) => t.id);
  const [hist, sup, debt] = await Promise.all([
    rawHistory(db, storeId, ids, today),
    db.selectDistinct({ supplier: s.rawBuys.supplier }).from(s.rawBuys).where(eq(s.rawBuys.store_id, storeId)).orderBy(s.rawBuys.supplier).all(),
    db
      .select({ supplier: s.rawBuys.supplier, amount: sql<number>`coalesce(sum(${s.rawBuys.amount}), 0)`, n: sql<number>`count(*)` })
      .from(s.rawBuys)
      .where(and(eq(s.rawBuys.store_id, storeId), eq(s.rawBuys.void, false), eq(s.rawBuys.payment, 'debt'), eq(s.rawBuys.paid, false)))
      .groupBy(s.rawBuys.supplier)
      .all(),
  ]);
  const exp = await expectedNow(db, storeId, ids, today);
  return c.json({
    day: today,
    types: types.map(({ stored: _s, ...t }) => t),
    today: types.map((t) => {
      const r = hist.find((h) => h.raw_id === t.id && h.day === today);
      return { raw_id: t.id, name: t.name, bought: r?.bought ?? 0, used: r?.used ?? 0, loss: r?.loss ?? 0, opening: r?.opening ?? exp.get(t.id) ?? 0, expected: exp.get(t.id) ?? 0, counted: r?.counted ?? null, diff: r?.diff ?? null };
    }),
    suppliers: sup.map((x) => x.supplier),
    debts: debt.map((d) => ({ supplier: d.supplier, amount: Number(d.amount), count: Number(d.n) })),
    debt_total: debt.reduce((a, d) => a + Number(d.amount), 0),
  });
});

// ---------------------------------------------------------------- Phiếu mua
rawRoutes.get('/raw-meat/purchases', requirePerm('stock.raw'), async (c) => {
  const db = c.get('db');
  const storeId = c.get('device').store_id;
  const today = businessDate(now());
  const to = dayQ(c.req.query('to'), today);
  const from = dayQ(c.req.query('from'), shiftDay(to, -6));
  const supplier = c.req.query('supplier');
  // ?unchecked=1: phiếu chưa đối chiếu trại (bảng đối chiếu, mọi ngày).
  const unchecked = c.req.query('unchecked') === '1';
  const rows = await db
    .select()
    .from(s.rawBuys)
    .where(
      and(
        eq(s.rawBuys.store_id, storeId),
        unchecked ? and(eq(s.rawBuys.farm_checked, false), eq(s.rawBuys.void, false)) : and(gte(s.rawBuys.business_date, from), lte(s.rawBuys.business_date, to)),
        supplier ? eq(s.rawBuys.supplier, supplier) : undefined,
      ),
    )
    .orderBy(desc(s.rawBuys.created_at))
    .limit(500)
    .all();
  const nm = await staffNames(db, storeId);
  const types = await rawTypes(db, storeId);
  const tn = (id: string) => types.find((t) => t.id === id)?.name ?? id;
  return c.json({ from, to, items: rows.map((b) => pubBuy(b, nm, tn)) });
});

const RawBuyRequest = z.object({
  id: z.string().min(1).max(64),
  raw_id: z.string().min(1).max(64),
  con: z.number().int().min(1).max(10_000),
  amount: z.number().int().min(1).max(1_000_000_000),
  supplier: z.string().trim().min(1).max(100),
  /** Mặc định "Ghi nợ, chủ trả". */
  payment: z.enum(['debt', 'cash', 'bank']).default('debt'),
  /** Khóa ảnh phiếu giao (EP-36) — bắt buộc. */
  photo: z.string().min(1).max(200),
});
rawRoutes.post('/raw-meat/purchases', requirePerm('stock.raw'), idempotent, async (c) => {
  const req = await body(c, RawBuyRequest);
  const db = c.get('db');
  const storeId = c.get('device').store_id;
  const me = c.get('session');
  if (!isStorePhotoKey(storeId, req.photo)) throw err.bad('Phải chụp ảnh phiếu giao (có chữ ký người giao)');
  const t = now();
  const day = businessDate(t);
  await assertBookOpen(c, day);
  const types = await rawTypes(db, storeId);
  const type = types.find((x) => x.id === req.raw_id);
  if (!type) throw err.notFound('Không tìm thấy loại thịt sống');
  const shift = req.payment === 'cash' ? await openShift(db, storeId) : null;
  if (req.payment === 'cash' && !shift) throw err.conflict(ErrorCode.SHIFT_NOT_OPEN, 'Chưa mở ca — không trả tiền két được');
  // Kiểm tra chéo: người mua ≠ người nhập lò. Cùng 1 người → báo chủ (nhật ký + Tổng quan/Gian lận).
  const roasted = await db
    .select({ id: s.stockLogs.id })
    .from(s.stockLogs)
    .where(and(eq(s.stockLogs.store_id, storeId), eq(s.stockLogs.business_date, day), eq(s.stockLogs.product_id, type.id), eq(s.stockLogs.type, 'in'), eq(s.stockLogs.staff_id, me.staff_id), eq(s.stockLogs.void, false)))
    .get();
  const who = { id: me.staff_id, name: me.staff_name };
  const paid = req.payment !== 'debt';
  const stmts: any[] = [];
  if (!type.stored) {
    stmts.push(db.insert(s.rawMeats).values({ id: type.id, store_id: storeId, name: type.name, per_con: type.per_con, created_at: t, updated_at: t }).onConflictDoNothing());
  }
  stmts.push(
    db.insert(s.rawBuys).values({
      id: req.id,
      store_id: storeId,
      business_date: day,
      raw_id: type.id,
      con: req.con,
      amount: req.amount,
      supplier: req.supplier,
      payment: req.payment,
      paid,
      paid_at: paid ? t : null,
      photo: req.photo,
      staff_id: me.staff_id,
      created_at: t,
      updated_at: t,
    }),
  );
  let expenseId: string | null = null;
  if (paid) {
    expenseId = uuidv7(t);
    stmts.push(
      db.insert(s.expenses).values({
        id: expenseId,
        store_id: storeId,
        business_date: day,
        shift_id: req.payment === 'cash' ? shift!.id : null,
        category: 'nhapthit',
        description: `Mua ${type.name} ${req.con} con — ${req.supplier}`,
        amount: req.amount,
        source: req.payment === 'cash' ? 'cash' : 'bank',
        photo: req.photo,
        recipient: req.payment === 'bank' ? req.supplier : null,
        staff_id: me.staff_id,
        status: 'done',
        ref_type: 'raw_buy',
        ref_id: req.id,
        created_at: t,
        updated_at: t,
      }),
    );
  }
  const payLabel = req.payment === 'debt' ? 'ghi nợ' : req.payment === 'cash' ? 'tiền két' : 'chuyển khoản';
  stmts.push(
    auditStmt(db, {
      store_id: storeId,
      type: AuditType.RAW_BUY,
      at: t,
      staff: who,
      amount: req.amount,
      reason: `${type.name} ${req.con} con — ${req.supplier} (${payLabel})${roasted ? ' — CẢNH BÁO: 1 người làm cả 2 đầu (mua + nhập lò)' : ''}`,
      data: { raw_buy_id: req.id, raw_id: type.id, con: req.con, payment: req.payment, same_hands: !!roasted },
    }),
  );
  await db.batch(stmts as [any, ...any[]]);
  return c.json({ ok: true, id: req.id, expense_id: expenseId, same_hands: !!roasted, message: roasted ? 'Đã ghi. Máy báo chủ: 1 người làm cả 2 đầu (mua + nhập lò)' : 'Đã ghi phiếu mua' }, 201);
});

// Hủy phiếu mua (raw-meat.md: "Lỗi gõ → hủy phiếu, tạo mới"). Khoản chi máy tự ghi được gỡ theo.
const VoidRequest = z.object({ reason: z.string().trim().min(1).max(200) });
rawRoutes.post('/raw-meat/purchases/:id/void', requirePerm('stock.raw'), async (c) => {
  const { reason } = await body(c, VoidRequest);
  const db = c.get('db');
  const storeId = c.get('device').store_id;
  const me = c.get('session');
  const b = await db.select().from(s.rawBuys).where(and(eq(s.rawBuys.id, c.req.param('id')), eq(s.rawBuys.store_id, storeId))).get();
  if (!b) throw err.notFound('Không tìm thấy phiếu mua');
  if (b.void) throw err.conflict(ErrorCode.CONFLICT, 'Phiếu đã hủy');
  if (b.farm_checked) throw err.conflict(ErrorCode.CONFLICT, 'Phiếu đã đối chiếu trại — không hủy được');
  if (b.payment === 'debt' && b.paid) throw err.conflict(ErrorCode.CONFLICT, 'Phiếu ghi nợ đã trả — không hủy được');
  await assertBookOpen(c, b.business_date);
  const exp = await db
    .select()
    .from(s.expenses)
    .where(and(eq(s.expenses.store_id, storeId), eq(s.expenses.ref_type, 'raw_buy'), eq(s.expenses.ref_id, b.id), isNull(s.expenses.voided_at)))
    .all();
  for (const x of exp) {
    if (!x.shift_id) continue;
    const sh = await db.select({ closed_at: s.shifts.closed_at }).from(s.shifts).where(eq(s.shifts.id, x.shift_id)).get();
    if (sh?.closed_at) throw err.conflict(ErrorCode.CONFLICT, 'Ca trả tiền két đã chốt — không hủy được phiếu (khoản chi đã tính vào két)');
  }
  const t = now();
  await db.batch([
    db.update(s.rawBuys).set({ void: true, void_reason: reason, voided_by: me.staff_id, updated_at: t }).where(eq(s.rawBuys.id, b.id)),
    db
      .update(s.expenses)
      .set({ voided_at: t, voided_by: me.staff_id, void_reason: `Hủy phiếu mua thịt sống: ${reason}`, updated_at: t })
      .where(and(eq(s.expenses.store_id, storeId), eq(s.expenses.ref_type, 'raw_buy'), eq(s.expenses.ref_id, b.id), isNull(s.expenses.voided_at))),
    auditStmt(db, { store_id: storeId, type: AuditType.RAW_VOID, at: t, staff: { id: me.staff_id, name: me.staff_name }, amount: b.amount, reason: `${b.raw_id} ${b.con} con — ${b.supplier}: ${reason}`, data: { raw_buy_id: b.id } }),
  ]);
  return c.json({ ok: true, expense_voided: exp.length > 0 });
});

// ---------------------------------------------------------------- Chết / hỏng
const RawLossRequest = z.object({
  id: z.string().min(1).max(64),
  raw_id: z.string().min(1).max(64),
  con: z.number().int().min(1).max(10_000),
  reason: z.string().trim().min(1).max(200),
  /** Ảnh gửi chủ — bắt buộc. */
  photo: z.string().min(1).max(200),
});
rawRoutes.post('/raw-meat/losses', requirePerm('stock.raw'), idempotent, async (c) => {
  const req = await body(c, RawLossRequest);
  const db = c.get('db');
  const storeId = c.get('device').store_id;
  const me = c.get('session');
  if (!isStorePhotoKey(storeId, req.photo)) throw err.bad('Phải chụp ảnh con chết/hỏng gửi chủ');
  const t = now();
  const day = businessDate(t);
  await assertBookOpen(c, day);
  const type = (await rawTypes(db, storeId)).find((x) => x.id === req.raw_id);
  if (!type) throw err.notFound('Không tìm thấy loại thịt sống');
  await db.batch([
    db.insert(s.rawLosses).values({ id: req.id, store_id: storeId, business_date: day, raw_id: type.id, con: req.con, reason: req.reason, photo: req.photo, staff_id: me.staff_id, created_at: t, updated_at: t }),
    auditStmt(db, { store_id: storeId, type: AuditType.RAW_LOSS, at: t, staff: { id: me.staff_id, name: me.staff_name }, reason: `${type.name} chết/hỏng ${req.con} con: ${req.reason}`, data: { raw_loss_id: req.id, raw_id: type.id, con: req.con, photo: req.photo } }),
  ]);
  return c.json({ ok: true, id: req.id }, 201);
});

rawRoutes.get('/raw-meat/losses', requirePerm('stock.raw'), async (c) => {
  const db = c.get('db');
  const storeId = c.get('device').store_id;
  const to = dayQ(c.req.query('to'), businessDate(now()));
  const from = dayQ(c.req.query('from'), shiftDay(to, -6));
  const rows = await db
    .select()
    .from(s.rawLosses)
    .where(and(eq(s.rawLosses.store_id, storeId), gte(s.rawLosses.business_date, from), lte(s.rawLosses.business_date, to)))
    .orderBy(desc(s.rawLosses.created_at))
    .all();
  const nm = await staffNames(db, storeId);
  return c.json({ from, to, items: rows.map((r) => ({ id: r.id, day: r.business_date, raw_id: r.raw_id, con: r.con, reason: r.reason, photo: r.photo, staff_name: nm(r.staff_id), created_at: iso(r.created_at) })) });
});

// ---------------------------------------------------------------- Đếm tủ cuối ngày
const RawCountRequest = z.object({
  rows: z.array(z.object({ raw_id: z.string().min(1).max(64), counted: z.number().int().min(0).max(100_000) })).min(1).max(20),
  note: z.string().max(300).optional(),
});
rawRoutes.post('/raw-meat/counts', requirePerm('stock.raw'), idempotent, async (c) => {
  const req = await body(c, RawCountRequest);
  const db = c.get('db');
  const storeId = c.get('device').store_id;
  const me = c.get('session');
  const t = now();
  const day = businessDate(t);
  await assertBookOpen(c, day);
  const types = await rawTypes(db, storeId);
  for (const r of req.rows) if (!types.some((x) => x.id === r.raw_id)) throw err.notFound(`Không tìm thấy loại ${r.raw_id}`);
  const exp = await expectedNow(db, storeId, req.rows.map((r) => r.raw_id), day);
  const who = { id: me.staff_id, name: me.staff_name };
  const stmts: any[] = [];
  const result = req.rows.map((r) => {
    const expected = exp.get(r.raw_id) ?? 0;
    return { raw_id: r.raw_id, name: types.find((x) => x.id === r.raw_id)!.name, expected, counted: r.counted, diff: r.counted - expected };
  });
  for (const r of result) {
    const ty = types.find((x) => x.id === r.raw_id)!;
    if (!ty.stored) stmts.push(db.insert(s.rawMeats).values({ id: ty.id, store_id: storeId, name: ty.name, per_con: ty.per_con, created_at: t, updated_at: t }).onConflictDoNothing());
    stmts.push(db.insert(s.rawCounts).values({ id: uuidv7(t), store_id: storeId, business_date: day, raw_id: r.raw_id, counted: r.counted, expected: r.expected, staff_id: me.staff_id, created_at: t, updated_at: t }));
  }
  const short = result.filter((r) => r.diff < 0);
  stmts.push(
    auditStmt(db, {
      store_id: storeId,
      type: AuditType.RAW_COUNT,
      at: t,
      staff: who,
      reason:
        result.map((r) => `${r.name}: phải còn ${r.expected}, đếm ${r.counted}${r.diff ? ` (${r.diff > 0 ? '+' : ''}${r.diff})` : ''}`).join('; ') +
        (short.length ? ' — THIẾU CON, kiểm tra số nhập lò' : '') +
        (req.note ? ` — ${req.note}` : ''),
      data: { rows: result, short: short.length > 0 },
    }),
  );
  await db.batch(stmts as [any, ...any[]]);
  return c.json({ ok: true, rows: result, short: short.length > 0 }, 201);
});

// ---------------------------------------------------------------- Bảng đối chiếu các ngày (RawHistory)
rawRoutes.get('/raw-meat/history', requirePerm('stock.raw'), async (c) => {
  const db = c.get('db');
  const storeId = c.get('device').store_id;
  const to = dayQ(c.req.query('to'), businessDate(now()));
  const from = dayQ(c.req.query('from'), shiftDay(to, -13));
  const types = await rawTypes(db, storeId);
  const [rows, nm, alerts] = await Promise.all([rawHistory(db, storeId, types.map((t) => t.id), to), staffNames(db, storeId), sameHandsAlerts(db, storeId, from, to)]);
  return c.json({
    from,
    to,
    items: rows
      .filter((r) => r.day >= from)
      .sort((a, b) => (a.day === b.day ? a.raw_id.localeCompare(b.raw_id) : b.day.localeCompare(a.day)))
      .map((r) => ({
        ...r,
        name: types.find((t) => t.id === r.raw_id)?.name ?? r.raw_id,
        counted_by: nm(r.counted_by),
        counted_at: r.counted_at ? iso(r.counted_at) : null,
        same_hands: alerts.some((a) => a.day === r.day && a.raw_id === r.raw_id),
      })),
    alerts: alerts.map((a) => ({ ...a, staff_name: nm(a.staff_id) })),
  });
});

// "1 người làm cả 2 đầu" (fraud-detection.md "Từ thịt sống").
rawRoutes.get('/raw-meat/alerts', requirePerm('stock.raw'), async (c) => {
  const db = c.get('db');
  const storeId = c.get('device').store_id;
  const to = dayQ(c.req.query('to'), businessDate(now()));
  const from = dayQ(c.req.query('from'), shiftDay(to, -6));
  const [rows, nm] = await Promise.all([sameHandsAlerts(db, storeId, from, to), staffNames(db, storeId)]);
  return c.json({ from, to, items: rows.map((a) => ({ ...a, staff_name: nm(a.staff_id), message: '1 người làm cả 2 đầu (mua + nhập lò)' })) });
});

// ---------------------------------------------------------------- Đối chiếu trại & Trả tiền (Chủ)
const FarmReconcileRequest = z.object({
  supplier: z.string().trim().min(1).max(100),
  /** Các phiếu mua đối chiếu với hóa đơn trại này. */
  buy_ids: z.array(z.string().min(1).max(64)).min(1).max(200),
  invoice_con: z.number().int().min(0).max(1_000_000),
  invoice_amount: z.number().int().min(0).max(10_000_000_000),
  /** Chủ trả phần ghi nợ bằng: chuyển khoản (mặc định) hoặc tiền két. */
  method: z.enum(['bank', 'cash']).default('bank'),
});
rawRoutes.post('/raw-meat/farm-reconcile', requireBase('owner'), idempotent, async (c) => {
  const req = await body(c, FarmReconcileRequest);
  return farmReconcile(c, req);
});

async function farmReconcile(c: Context<AppEnv>, req: z.infer<typeof FarmReconcileRequest>) {
  const db = c.get('db');
  const storeId = c.get('device').store_id;
  const me = c.get('session');
  const t = now();
  const day = businessDate(t);
  const buys = await db.select().from(s.rawBuys).where(and(eq(s.rawBuys.store_id, storeId), inArray(s.rawBuys.id, req.buy_ids))).all();
  if (buys.length !== new Set(req.buy_ids).size) throw err.notFound('Có phiếu mua không tồn tại');
  for (const b of buys) {
    if (b.supplier !== req.supplier) throw err.bad(`Phiếu ${b.business_date} không thuộc nhà cung cấp ${req.supplier}`);
    if (b.void) throw err.conflict(ErrorCode.CONFLICT, `Phiếu ${b.business_date} đã hủy`);
    if (b.farm_checked) throw err.conflict(ErrorCode.CONFLICT, `Phiếu ${b.business_date} đã đối chiếu`);
  }
  const con = buys.reduce((a, b) => a + b.con, 0);
  const amount = buys.reduce((a, b) => a + b.amount, 0);
  const who = { id: me.staff_id, name: me.staff_name };
  const matched = con === req.invoice_con && amount === req.invoice_amount;
  if (!matched) {
    // Lệch → báo đỏ, chưa cho trả. Ghi cờ lệch lên các phiếu để xem lại (ảnh phiếu giao, hỏi quản lý).
    const flag = JSON.stringify({ invoice_con: req.invoice_con, invoice_amount: req.invoice_amount, pos_con: con, pos_amount: amount, at: t, by: me.staff_id });
    await db.batch([
      db.update(s.rawBuys).set({ flag, updated_at: t }).where(and(eq(s.rawBuys.store_id, storeId), inArray(s.rawBuys.id, req.buy_ids))),
      auditStmt(db, { store_id: storeId, type: AuditType.DEBT_PAY, at: t, staff: who, amount: req.invoice_amount, reason: `Đối chiếu trại ${req.supplier} LỆCH: máy ${con} con/${amount}₫, hóa đơn ${req.invoice_con} con/${req.invoice_amount}₫ — chưa trả`, data: { buy_ids: req.buy_ids } }),
    ]);
    return c.json({ ok: true, matched: false, pos_con: con, pos_amount: amount, diff_con: req.invoice_con - con, diff_amount: req.invoice_amount - amount, message: 'Lệch với hóa đơn trại — chưa cho trả. Xem ảnh phiếu giao, hỏi quản lý' });
  }
  const debts = buys.filter((b) => b.payment === 'debt' && !b.paid);
  const pay = debts.reduce((a, b) => a + b.amount, 0);
  if (pay > 0) await assertBookOpen(c, day);
  const shift = req.method === 'cash' && pay > 0 ? await openShift(db, storeId) : null;
  if (req.method === 'cash' && pay > 0 && !shift) throw err.conflict(ErrorCode.SHIFT_NOT_OPEN, 'Chưa mở ca — không trả tiền két được');
  const stmts: any[] = [
    db
      .update(s.rawBuys)
      .set({ farm_checked: true, flag: null, updated_at: t })
      .where(and(eq(s.rawBuys.store_id, storeId), inArray(s.rawBuys.id, req.buy_ids))),
  ];
  if (debts.length) {
    stmts.push(
      db
        .update(s.rawBuys)
        .set({ paid: true, paid_at: t, updated_at: t })
        .where(and(eq(s.rawBuys.store_id, storeId), inArray(s.rawBuys.id, debts.map((b) => b.id)))),
    );
    // Trả nợ → máy ghi Sổ chi hôm nay (bookkeeping.md "Công nợ"). 1 dòng chi cho mỗi phiếu nợ để truy được phiếu gốc.
    for (const b of debts) {
      stmts.push(
        db.insert(s.expenses).values({
          id: uuidv7(t),
          store_id: storeId,
          business_date: day,
          shift_id: req.method === 'cash' ? shift!.id : null,
          category: 'nhapthit',
          description: `Trả nợ trại ${b.supplier} — phiếu ${b.business_date} (${b.con} con)`,
          amount: b.amount,
          source: req.method,
          photo: b.photo,
          recipient: req.method === 'bank' ? b.supplier : null,
          staff_id: me.staff_id,
          status: 'done',
          ref_type: 'debt_pay',
          ref_id: b.id,
          created_at: t,
          updated_at: t,
        }),
      );
    }
  }
  stmts.push(
    auditStmt(db, {
      store_id: storeId,
      type: AuditType.DEBT_PAY,
      at: t,
      staff: who,
      amount: pay,
      reason: `Đối chiếu trại ${req.supplier} KHỚP: ${con} con/${amount}₫${pay ? ` — trả nợ ${pay}₫ (${req.method === 'bank' ? 'chuyển khoản' : 'tiền két'})` : ''}`,
      data: { buy_ids: req.buy_ids, paid_ids: debts.map((b) => b.id) },
    }),
  );
  await db.batch(stmts as [any, ...any[]]);
  return c.json({ ok: true, matched: true, pos_con: con, pos_amount: amount, paid: pay, message: pay ? 'Khớp — đã ghi trả nợ vào Sổ chi' : 'Khớp — không còn nợ' });
}
