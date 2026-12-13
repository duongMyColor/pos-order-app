/**
 * Đối chiếu của chủ + "Đã xử lý" ở Tổng quan (ui/management-panel.md › Tổng quan mục 2, Tiền & Két mục 4;
 * features/fraud-detection.md "Việc chủ cần làm", "Mua thử bí mật"). Quyền report.fraud (mặc định chỉ Chủ).
 *
 * - So đơn Grab/Shopee với app: [✓ Có trên app] / [✕ Không có]. "Không có" → thẻ Khẩn cấp ở Tổng quan (owner_findings của EP-55).
 * - Mua thử bí mật: giờ · số tiền · "Mua gì, ai mua" → tìm đơn khớp ±10 phút, lưu lại (không có đơn → thẻ Khẩn cấp).
 * - Thẻ Khẩn cấp / Nên xem: chủ bấm Đã xử lý, chọn Kết quả (Không sao / Có sai phạm) + ghi chú → lưu server, ghi nhật ký.
 */
import { and, desc, eq, gte, inArray, isNull, sql } from 'drizzle-orm';
import { Hono } from 'hono';
import { businessDate, ErrorCode, uuidv7 } from '@pos/shared';
import { z } from 'zod';
import type { AppEnv } from '../env';
import { schema } from '../db/client';
import { body, err, iso, now } from '../lib/http';
import { denyDisplay, requirePerm, requireSession } from '../middleware/auth';
import { AuditType, auditStmt } from '../services/audit';
import { addDays } from '../services/books-calc';

const s = schema;
export const ownerCheckRoutes = new Hono<AppEnv>();
ownerCheckRoutes.use('/owner-checks/*', requireSession, denyDisplay, requirePerm('report.fraud'));
ownerCheckRoutes.use('/owner-findings/*', requireSession, denyDisplay, requirePerm('report.fraud'));

const APP_SOURCES = ['GrabFood', 'ShopeeFood'];
const n = (v: unknown) => Number(v ?? 0);

// EP-55b: việc đối chiếu chủ còn phải làm — đơn app chưa so (hôm nay + hôm qua) và 5 lần mua thử gần nhất.
ownerCheckRoutes.get('/owner-checks', async (c) => {
  const db = c.get('db');
  const storeId = c.get('device').store_id;
  const today = businessDate(now());
  const [orders, mystery, stats] = await Promise.all([
    db
      .select({ id: s.orders.id, code: s.orders.code, source: s.orders.source, app_code: s.orders.app_code, total: s.orders.total, created_at: s.orders.created_at, business_date: s.orders.business_date })
      .from(s.orders)
      .where(
        and(
          eq(s.orders.store_id, storeId),
          eq(s.orders.type, 'delivery'),
          inArray(s.orders.source, APP_SOURCES),
          sql`${s.orders.status} <> 'void'`,
          isNull(s.orders.app_check),
          gte(s.orders.business_date, addDays(today, -1)),
        ),
      )
      .orderBy(s.orders.created_at)
      .limit(50)
      .all(),
    db.select().from(s.mysteryBuys).where(eq(s.mysteryBuys.store_id, storeId)).orderBy(desc(s.mysteryBuys.created_at)).limit(5).all(),
    db.all<{ n: number; found: number }>(sql`SELECT count(*) AS n, count(order_code) AS found FROM mystery_buys WHERE store_id = ${storeId}`),
  ]);
  return c.json({
    app_orders: orders.map((o) => ({ ...o, created_at: iso(o.created_at) })),
    mystery: mystery.map((m) => ({ id: m.id, day: m.business_date, time: m.buy_time, amount: m.amount, note: m.note, order_code: m.order_code, cashier: m.cashier_name, at: iso(m.created_at) })),
    mystery_total: n(stats[0]?.n),
    mystery_found: n(stats[0]?.found),
  });
});

// EP-55c: kết quả so 1 đơn app.
const AppCheck = z.object({ result: z.enum(['ok', 'missing']) });
ownerCheckRoutes.post('/owner-checks/app-orders/:id', async (c) => {
  const { result } = await body(c, AppCheck);
  const db = c.get('db');
  const storeId = c.get('device').store_id;
  const me = c.get('session');
  const o = await db.select().from(s.orders).where(and(eq(s.orders.id, c.req.param('id')), eq(s.orders.store_id, storeId))).get();
  if (!o || o.type !== 'delivery') throw err.notFound('Không tìm thấy đơn app');
  if (o.app_check) throw err.conflict(ErrorCode.CONFLICT, 'Đơn này đã so rồi');
  const t = now();
  await db.batch([
    db.update(s.orders).set({ app_check: result, app_checked_by: me.staff_id, app_checked_at: t, updated_at: t }).where(eq(s.orders.id, o.id)),
    auditStmt(db, {
      store_id: storeId, type: AuditType.APP_CHECK, at: t, staff: { id: me.staff_id, name: me.staff_name }, order_id: o.id, order_code: o.code, amount: o.total,
      reason: result === 'ok' ? `${o.source ?? 'App'}: có trên app` : `${o.source ?? 'App'}: KHÔNG có trên app`,
    }),
  ]);
  return c.json({ ok: true });
});

// "Đã so hết, tất cả đều có": đánh dấu các đơn đang hiện (gửi kèm id, không đụng đơn mới vào sau).
const AppAllOk = z.object({ ids: z.array(z.string().min(1).max(64)).min(1).max(50) });
ownerCheckRoutes.post('/owner-checks/app-orders-all-ok', async (c) => {
  const { ids } = await body(c, AppAllOk);
  const db = c.get('db');
  const storeId = c.get('device').store_id;
  const me = c.get('session');
  const t = now();
  const rows = await db
    .select({ id: s.orders.id, code: s.orders.code })
    .from(s.orders)
    .where(and(eq(s.orders.store_id, storeId), inArray(s.orders.id, ids), eq(s.orders.type, 'delivery'), isNull(s.orders.app_check)))
    .all();
  if (!rows.length) return c.json({ ok: true, count: 0 });
  await db.batch([
    db.update(s.orders).set({ app_check: 'ok', app_checked_by: me.staff_id, app_checked_at: t, updated_at: t }).where(inArray(s.orders.id, rows.map((r) => r.id))),
    auditStmt(db, { store_id: storeId, type: AuditType.APP_CHECK, at: t, staff: { id: me.staff_id, name: me.staff_name }, reason: `Đã so hết, tất cả đều có trên app: ${rows.map((r) => `#${r.code}`).join(', ')}` }),
  ]);
  return c.json({ ok: true, count: rows.length });
});

// EP-55d: Mua thử bí mật — lưu lần mua (kèm ghi chú) + tìm đơn khớp trong ±10 phút, số tiền lệch ≤ 1.000₫ (như prototype).
const MysteryReq = z.object({
  time: z.string().regex(/^\d{1,2}:\d{2}$/, 'Nhập giờ mua (HH:MM)'),
  amount: z.number().int().min(1).max(100_000_000),
  note: z.string().trim().max(100).optional(),
});
ownerCheckRoutes.post('/owner-checks/mystery', async (c) => {
  const req = await body(c, MysteryReq);
  const db = c.get('db');
  const storeId = c.get('device').store_id;
  const me = c.get('session');
  const t = now();
  const day = businessDate(t);
  const [hh, mm] = req.time.split(':').map(Number) as [number, number];
  const at = Date.parse(`${day}T${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}:00Z`) - 25_200_000;
  const win = 10 * 60_000;
  const [rows, shift] = await Promise.all([
    db.all<Record<string, any>>(
      sql`SELECT o.code, o.total, o.created_at, s.name AS staff_name FROM orders o LEFT JOIN staff s ON s.id = o.staff_id
          WHERE o.store_id = ${storeId} AND o.status <> 'void' AND o.created_at BETWEEN ${at - win} AND ${at + win} AND abs(o.total - ${req.amount}) <= 1000
          ORDER BY abs(o.created_at - ${at})`,
    ),
    db.all<{ name: string | null }>(
      sql`SELECT st.name AS name FROM shifts sh LEFT JOIN staff st ON st.id = sh.cashier_id WHERE sh.store_id = ${storeId} AND sh.opened_at <= ${at} AND (sh.closed_at IS NULL OR sh.closed_at >= ${at}) ORDER BY sh.opened_at DESC LIMIT 1`,
    ),
  ]);
  const found = rows[0];
  const cashier = shift[0]?.name ?? null;
  const id = uuidv7(t);
  await db.batch([
    db.insert(s.mysteryBuys).values({ id, store_id: storeId, business_date: day, buy_time: req.time, amount: req.amount, note: req.note || null, order_code: found?.code ?? null, cashier_name: cashier, staff_id: me.staff_id, created_at: t, updated_at: t }),
    auditStmt(db, {
      store_id: storeId, type: AuditType.MYSTERY, at: t, staff: { id: me.staff_id, name: me.staff_name }, amount: req.amount, order_code: found?.code ?? null,
      reason: `Mua thử ${req.time}: ${found ? `có đơn khớp #${found.code}` : `KHÔNG có đơn khớp${cashier ? ` · đứng quầy: ${cashier}` : ''}`}${req.note ? ` · ${req.note}` : ''}`,
    }),
  ]);
  return c.json({ id, status: found ? 'ok' : 'not_found', order_code: found?.code ?? null, staff: found?.staff_name ?? null, cashier }, 201);
});

// EP-55e: thẻ Khẩn cấp / Nên xem đã xử lý (mặc định 30 ngày gần nhất).
ownerCheckRoutes.get('/owner-findings/resolutions', async (c) => {
  const db = c.get('db');
  const storeId = c.get('device').store_id;
  const days = Math.min(90, Math.max(1, Number(c.req.query('days') ?? 30)));
  const from = addDays(businessDate(now()), -(days - 1));
  const rows = await db
    .select()
    .from(s.findingResolutions)
    .where(and(eq(s.findingResolutions.store_id, storeId), gte(s.findingResolutions.business_date, from)))
    .orderBy(desc(s.findingResolutions.created_at))
    .limit(200)
    .all();
  const staff = await db.select({ id: s.staff.id, name: s.staff.name }).from(s.staff).where(eq(s.staff.store_id, storeId)).all();
  return c.json({
    items: rows.map((r) => ({
      id: r.id, day: r.business_date, finding_id: r.finding_id, title: r.title, result: r.result, note: r.note, who: r.who, money: r.money,
      by: staff.find((x) => x.id === r.staff_id)?.name ?? '', at: iso(r.created_at), reopened_at: r.reopened_at ? iso(r.reopened_at) : null,
    })),
  });
});

const Resolve = z.object({
  finding_id: z.string().min(1).max(200),
  title: z.string().trim().min(1).max(300),
  result: z.enum(['ok', 'bad']),
  note: z.string().trim().min(3, 'Ghi ngắn kết quả xử lý trước khi lưu').max(300),
  who: z.string().trim().max(100).optional(),
  money: z.number().int().min(0).max(1_000_000_000).default(0),
});
ownerCheckRoutes.post('/owner-findings/resolve', async (c) => {
  const req = await body(c, Resolve);
  const db = c.get('db');
  const storeId = c.get('device').store_id;
  const me = c.get('session');
  const t = now();
  const dup = await db
    .select({ id: s.findingResolutions.id })
    .from(s.findingResolutions)
    .where(and(eq(s.findingResolutions.store_id, storeId), eq(s.findingResolutions.finding_id, req.finding_id), isNull(s.findingResolutions.reopened_at)))
    .get();
  if (dup) throw err.conflict(ErrorCode.CONFLICT, 'Thông báo này đã xử lý rồi');
  const id = uuidv7(t);
  await db.batch([
    db.insert(s.findingResolutions).values({ id, store_id: storeId, business_date: businessDate(t), finding_id: req.finding_id, title: req.title, result: req.result, note: req.note, who: req.who || null, money: req.money, staff_id: me.staff_id, created_at: t, updated_at: t }),
    auditStmt(db, {
      store_id: storeId, type: AuditType.FINDING_DONE, at: t, staff: { id: me.staff_id, name: me.staff_name }, amount: req.money || null,
      reason: `${req.result === 'bad' ? 'Có sai phạm' : 'Không sao'}: ${req.title} · ${req.note}`,
    }),
  ]);
  return c.json({ ok: true, id }, 201);
});

ownerCheckRoutes.post('/owner-findings/resolutions/:id/reopen', async (c) => {
  const db = c.get('db');
  const storeId = c.get('device').store_id;
  const me = c.get('session');
  const r = await db.select().from(s.findingResolutions).where(and(eq(s.findingResolutions.id, c.req.param('id')), eq(s.findingResolutions.store_id, storeId))).get();
  if (!r) throw err.notFound('Không tìm thấy');
  if (r.reopened_at) return c.json({ ok: true });
  const t = now();
  await db.batch([
    db.update(s.findingResolutions).set({ reopened_at: t, reopened_by: me.staff_id, updated_at: t }).where(eq(s.findingResolutions.id, r.id)),
    auditStmt(db, { store_id: storeId, type: AuditType.FINDING_REOPEN, at: t, staff: { id: me.staff_id, name: me.staff_name }, reason: r.title }),
  ]);
  return c.json({ ok: true });
});
