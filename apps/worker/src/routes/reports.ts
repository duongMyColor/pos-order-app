/** EP-51 nhật ký, EP-52 Tổng quan, EP-56 giao dịch ngân hàng (PAY-04). */
import { and, desc, eq, inArray, sql } from 'drizzle-orm';
import { Hono } from 'hono';
import { businessDate } from '@pos/shared';
import { z } from 'zod';
import type { AppEnv } from '../env';
import { schema } from '../db/client';
import { body, err, iso, now } from '../lib/http';
import { denyDisplay, requireBase, requirePerm, requireSession } from '../middleware/auth';
import { idempotent } from '../middleware/idempotency';
import { AuditType, auditStmt } from '../services/audit';
import { soldIn } from '../services/books-calc';

const s = schema;
export const reportRoutes = new Hono<AppEnv>();
reportRoutes.use('*', requireSession, denyDisplay);

/** Sự kiện cảnh báo hiện ở Tổng quan (auth-permissions.md: hủy HĐ, lệch két… đều báo về Tổng quan). */
const ALERT_TYPES = [
  AuditType.BILL_VOID,
  AuditType.PIN_LOCKED,
  AuditType.PRICE_MISMATCH,
  AuditType.QR_UNMATCHED,
  AuditType.STAFF_PHONE,
  AuditType.SHIFT_CLOSE,
  AuditType.REPRINT,
];

// EP-52
reportRoutes.get('/reports/dashboard', requirePerm('report.revenue'), async (c) => {
  const db = c.get('db');
  const storeId = c.get('device').store_id;
  const day = c.req.query('date') ?? businessDate(now());
  const [ord, pay, prods, alerts, unmatched] = await db.batch([
    db
      .select({
        orders: sql<number>`count(case when ${s.orders.status} <> 'void' then 1 end)`,
        revenue: sql<number>`coalesce(sum(case when ${s.orders.status} <> 'void' then ${s.orders.total} end), 0)`,
        discount: sql<number>`coalesce(sum(case when ${s.orders.status} <> 'void' then ${s.orders.discount} end), 0)`,
        voided: sql<number>`count(case when ${s.orders.status} = 'void' then 1 end)`,
        with_phone: sql<number>`count(case when ${s.orders.status} <> 'void' and ${s.orders.customer_id} is not null then 1 end)`,
      })
      .from(s.orders)
      .where(and(eq(s.orders.store_id, storeId), eq(s.orders.business_date, day))),
    db
      .select({ method: s.payments.method, total: sql<number>`coalesce(sum(${s.payments.amount}), 0)` })
      .from(s.payments)
      .where(and(eq(s.payments.store_id, storeId), eq(s.payments.business_date, day)))
      .groupBy(s.payments.method),
    db.select().from(s.finishedProducts).where(eq(s.finishedProducts.store_id, storeId)).orderBy(sql`rowid`),
    db
      .select()
      .from(s.auditLog)
      .where(and(eq(s.auditLog.store_id, storeId), eq(s.auditLog.business_date, day), inArray(s.auditLog.type, ALERT_TYPES)))
      .orderBy(desc(s.auditLog.created_at))
      .limit(50),
    db
      .select({ n: sql<number>`count(*)` })
      .from(s.payments)
      .where(and(eq(s.payments.store_id, storeId), eq(s.payments.qr_unmatched, true), sql`${s.payments.bank_ref} is null`)),
  ]);
  // Thẻ "Loại đơn & thanh toán" + "Món bán chạy" cho cả QL (management-panel.md v0.3 › Tổng quan). Chỉ doanh thu, không có lãi/giá vốn.
  // KPI "Doanh thu" của QL: so với hôm qua (management-panel.md › Tổng quan Quản lý mục 3).
  const yday = businessDate(Date.parse(`${day}T12:00:00Z`) - 86_400_000);
  const [channels, top, ydayRev] = await Promise.all([
    db.all<{ channel: string; n: number; total: number }>(sql`SELECT o.channel AS channel, count(*) AS n, sum(o.total) AS total FROM orders o WHERE ${soldIn(storeId, day, day)} GROUP BY 1`),
    db.all<{ name: string; qty: number; revenue: number }>(
      sql`SELECT max(oi.item_name) AS name, sum(oi.qty) AS qty, sum(oi.qty * oi.unit_price) AS revenue FROM order_items oi JOIN orders o ON o.id = oi.order_id
          WHERE ${soldIn(storeId, day, day)} AND oi.status <> 'void' GROUP BY oi.item_id ORDER BY revenue DESC LIMIT 8`,
    ),
    db.all<{ total: number | null }>(sql`SELECT sum(total) AS total FROM orders WHERE store_id = ${storeId} AND business_date = ${yday} AND status <> 'void'`),
  ]);
  const o = ord[0]!;
  const by = Object.fromEntries(pay.map((p) => [p.method, p.total]));
  const num = (v: unknown) => Number(v ?? 0);
  return c.json({
    date: day,
    orders: o.orders,
    revenue: o.revenue,
    revenue_yesterday: num(ydayRev[0]?.total),
    avg: o.orders ? Math.round(o.revenue / o.orders) : 0,
    discount: o.discount,
    voided: o.voided,
    loyalty_rate: o.orders ? Math.round((o.with_phone * 1000) / o.orders) : 0,
    cash: by.cash ?? 0,
    qr: by.qr ?? 0,
    qr_unmatched: unmatched[0]?.n ?? 0,
    channels: Object.fromEntries(channels.map((x) => [x.channel, { orders: num(x.n), revenue: num(x.total) }])),
    funds: { cash: num(by.cash) + num(by.cod), bank: num(by.qr) + num(by.mix), app: num(by.app) },
    top_items: top.map((x) => ({ name: x.name, qty: num(x.qty), revenue: num(x.revenue) })),
    stock: prods.map((p) => ({ id: p.id, name: p.name, qty: p.qty, low: p.low, sold: p.sold, discard: p.discard, off: p.off })),
    alerts: alerts
      .filter((a) => a.type !== AuditType.SHIFT_CLOSE || (a.data && JSON.parse(a.data).alert))
      .map((a) => ({ id: a.id, type: a.type, staff: a.staff_name, approver: a.approver_name, order_code: a.order_code, amount: a.amount, reason: a.reason, at: iso(a.created_at) })),
  });
});

// EP-51: nhật ký chỉ đọc.
reportRoutes.get('/audit-log', requireBase('owner', 'manager'), async (c) => {
  const day = c.req.query('date') ?? businessDate(now());
  const rows = await c
    .get('db')
    .select()
    .from(s.auditLog)
    .where(and(eq(s.auditLog.store_id, c.get('device').store_id), eq(s.auditLog.business_date, day)))
    .orderBy(desc(s.auditLog.created_at))
    .limit(500)
    .all();
  return c.json({
    items: rows.map((a) => ({ ...a, data: a.data ? JSON.parse(a.data) : null, created_at: iso(a.created_at), updated_at: undefined })),
    next_cursor: null,
  });
});

// EP-56: giao dịch ngân hàng chưa khớp, gán vào đơn (PAY-04).
reportRoutes.get('/bank-transactions', requirePerm('cash.approve'), async (c) => {
  const status = c.req.query('status') ?? 'unmatched';
  const rows = await c
    .get('db')
    .select()
    .from(s.bankTransactions)
    .where(and(eq(s.bankTransactions.store_id, c.get('device').store_id), eq(s.bankTransactions.status, status as 'unmatched')))
    .orderBy(desc(s.bankTransactions.received_at))
    .limit(200)
    .all();
  return c.json({ items: rows.map(({ raw: _r, ...x }) => ({ ...x, received_at: iso(x.received_at), created_at: iso(x.created_at), updated_at: iso(x.updated_at) })), next_cursor: null });
});

const AssignRequest = z.object({ order_id: z.string().min(1).max(64), reason: z.string().min(1).max(200) });
reportRoutes.post('/bank-transactions/:id/assign', requirePerm('cash.approve'), idempotent, async (c) => {
  const req = await body(c, AssignRequest);
  const db = c.get('db');
  const storeId = c.get('device').store_id;
  const me = c.get('session');
  const tx = await db.select().from(s.bankTransactions).where(and(eq(s.bankTransactions.id, c.req.param('id')), eq(s.bankTransactions.store_id, storeId))).get();
  if (!tx) throw err.notFound('Không tìm thấy giao dịch');
  if (tx.status !== 'unmatched') throw err.conflict('CONFLICT', 'Giao dịch đã được gán');
  const pay = await db
    .select()
    .from(s.payments)
    .where(and(eq(s.payments.order_id, req.order_id), eq(s.payments.method, 'qr'), eq(s.payments.is_refund, false), sql`${s.payments.bank_ref} is null`))
    .get();
  const order = await db.select().from(s.orders).where(and(eq(s.orders.id, req.order_id), eq(s.orders.store_id, storeId))).get();
  if (!order) throw err.notFound('Không tìm thấy đơn');
  const t = now();
  await db.batch([
    db.update(s.bankTransactions).set({ status: 'assigned', payment_id: pay?.id ?? null, updated_at: t }).where(eq(s.bankTransactions.id, tx.id)),
    ...(pay ? [db.update(s.payments).set({ bank_ref: tx.bank_ref, qr_unmatched: false, updated_at: t }).where(eq(s.payments.id, pay.id))] : []),
    auditStmt(db, { store_id: storeId, type: AuditType.BANK_ASSIGN, at: t, staff: { id: me.staff_id, name: me.staff_name }, order_id: order.id, order_code: order.code, amount: tx.amount, reason: req.reason, data: { bank_ref: tx.bank_ref } }),
  ]);
  return c.json({ ok: true });
});

