/**
 * Khách hàng — màn Quản lý (ui/management-panel.md "Khách hàng", features/customer-loyalty.md "Báo cáo khách hàng").
 * Bổ sung cho EP-22 (GET /customers ở routes/customers.ts — top theo chi tiêu): tìm kiếm, lịch sử mua, báo cáo.
 * SĐT luôn trả dạng che `0947***456` (SEC-14). Quyền: QL, Chủ (như EP-22).
 */
import { and, desc, eq, gte, inArray, isNotNull, like, lte, ne, sql } from 'drizzle-orm';
import { Hono, type MiddlewareHandler } from 'hono';
import { businessDate, matchesSearch, maskPhone, POINTS, startOfBusinessDay } from '@pos/shared';
import type { AppEnv } from '../env';
import { schema } from '../db/client';
import { err, iso, now } from '../lib/http';
import { denyDisplay, requireBase, requireSession } from '../middleware/auth';

const s = schema;
const DAY = 86_400_000;
export const customerAdminRoutes = new Hono<AppEnv>();

/** Gắn theo từng route (không `use('*')`) để không ảnh hưởng route khác khi mount ở '/'. */
const GUARD: MiddlewareHandler<AppEnv> = async (c, next) => {
  await requireSession(c, async () => {
    await denyDisplay(c, async () => {
      await requireBase('owner', 'manager')(c, next);
    });
  });
};

type Cust = typeof s.customers.$inferSelect;
const row = (x: Cust) => ({
  id: x.id,
  phone: maskPhone(x.phone),
  name: x.name,
  birthday: x.birthday,
  available_points: x.total_points - x.used_points,
  total_points: x.total_points,
  used_points: x.used_points,
  visits: x.visits,
  spent: x.spent,
  last_visit: x.last_visit ? iso(x.last_visit) : null,
  created_at: iso(x.created_at),
});

/** Tìm theo SĐT (số) hoặc tên (không dấu, tìm mờ). `?q=&limit=&offset=` */
customerAdminRoutes.get('/customers/search', GUARD, async (c) => {
  const db = c.get('db');
  const storeId = c.get('device').store_id;
  const q = (c.req.query('q') ?? '').trim();
  const limit = Math.min(100, Math.max(1, Number(c.req.query('limit') ?? 50) || 50));
  const offset = Math.max(0, Number(c.req.query('offset') ?? 0) || 0);
  const digits = q.replace(/\D/g, '');
  let items: Cust[];
  if (!q) {
    items = await db.select().from(s.customers).where(eq(s.customers.store_id, storeId)).orderBy(desc(s.customers.last_visit)).limit(limit + 1).offset(offset).all();
  } else if (digits.length >= 3 && digits.length === q.replace(/\s/g, '').length) {
    items = await db.select().from(s.customers).where(and(eq(s.customers.store_id, storeId), like(s.customers.phone, `%${digits}%`))).orderBy(desc(s.customers.spent)).limit(limit + 1).offset(offset).all();
  } else {
    // Tên có dấu: lọc mờ không dấu ở Worker (quán nhỏ, vài nghìn khách).
    const all = await db.select().from(s.customers).where(and(eq(s.customers.store_id, storeId), isNotNull(s.customers.name))).orderBy(desc(s.customers.spent)).all();
    items = all.filter((x) => x.name && matchesSearch(x.name, q)).slice(offset, offset + limit + 1);
  }
  const more = items.length > limit;
  return c.json({ items: items.slice(0, limit).map(row), next_offset: more ? offset + limit : null });
});

/** Thẻ số ở Cài đặt › Khách hàng & tích điểm: số thành viên, lần mua trung bình, tổng điểm đã tích, tổng điểm đã dùng. */
customerAdminRoutes.get('/customers/stats', GUARD, async (c) => {
  const db = c.get('db');
  const storeId = c.get('device').store_id;
  const r = await db
    .select({ n: sql<number>`count(*)`, visits: sql<number>`coalesce(sum(${s.customers.visits}), 0)`, earned: sql<number>`coalesce(sum(${s.customers.total_points}), 0)`, used: sql<number>`coalesce(sum(${s.customers.used_points}), 0)` })
    .from(s.customers)
    .where(eq(s.customers.store_id, storeId))
    .get();
  const members = Number(r?.n ?? 0);
  return c.json({
    members,
    /** Lần mua trung bình mỗi thành viên (1 chữ số thập phân). */
    avg_visits: members ? Math.round((Number(r?.visits ?? 0) * 10) / members) / 10 : 0,
    points_earned: Number(r?.earned ?? 0),
    points_used: Number(r?.used ?? 0),
  });
});

/**
 * Báo cáo khách (customer-loyalty.md): tỷ lệ tích điểm, khách quay lại (mua lần 2+ trong kỳ), top 10 VIP,
 * điểm đã đổi (= chi phí KM thực tế), khách mới, sắp sinh nhật, lâu không mua. `?days=30`
 */
customerAdminRoutes.get('/customers/report', GUARD, async (c) => {
  const db = c.get('db');
  const storeId = c.get('device').store_id;
  const days = Math.min(365, Math.max(1, Number(c.req.query('days') ?? 30) || 30));
  const t = now();
  const to = businessDate(t);
  const from = businessDate(t - (days - 1) * DAY);
  const fromMs = startOfBusinessDay(from);
  const notVoid = and(eq(s.orders.store_id, storeId), gte(s.orders.business_date, from), lte(s.orders.business_date, to), ne(s.orders.status, 'void'));
  const [ordTotals, perCust, top, redeemed, newMembers, inactive, allBirthdays] = await db.batch([
    db.select({ n: sql<number>`count(*)`, with_phone: sql<number>`sum(case when ${s.orders.customer_id} is not null then 1 else 0 end)` }).from(s.orders).where(notVoid),
    db.select({ id: s.orders.customer_id, n: sql<number>`count(*)` }).from(s.orders).where(and(notVoid, isNotNull(s.orders.customer_id))).groupBy(s.orders.customer_id),
    db.select().from(s.customers).where(eq(s.customers.store_id, storeId)).orderBy(desc(s.customers.spent)).limit(10),
    db.select({ points: sql<number>`coalesce(sum(${s.pointLogs.points}), 0)`, n: sql<number>`count(*)` }).from(s.pointLogs).where(and(eq(s.pointLogs.store_id, storeId), eq(s.pointLogs.type, 'redeem'), gte(s.pointLogs.created_at, fromMs))),
    db.select({ n: sql<number>`count(*)` }).from(s.customers).where(and(eq(s.customers.store_id, storeId), gte(s.customers.created_at, fromMs))),
    // 30 ngày không mua (customer-loyalty.md "Chăm sóc sau bán").
    db.select().from(s.customers).where(and(eq(s.customers.store_id, storeId), lte(s.customers.last_visit, t - 30 * DAY))).orderBy(desc(s.customers.spent)).limit(20),
    db.select().from(s.customers).where(and(eq(s.customers.store_id, storeId), isNotNull(s.customers.birthday))),
  ]);
  const total = Number(ordTotals[0]?.n ?? 0);
  const withPhone = Number(ordTotals[0]?.with_phone ?? 0);
  const buyers = perCust.length;
  const returning = perCust.filter((x) => Number(x.n) >= 2).length;
  const redeemPoints = Math.abs(Number(redeemed[0]?.points ?? 0));
  const mm = to.slice(5, 7);
  const birthdays = allBirthdays.filter((x) => (x.birthday ?? '').slice(5, 7) === mm);
  return c.json({
    from,
    to,
    days,
    orders: total,
    orders_with_phone: withPhone,
    /** Phần nghìn — mục tiêu > 40%. */
    loyalty_rate: total ? Math.round((withPhone * 1000) / total) : 0,
    buyers,
    returning,
    /** Phần nghìn — mục tiêu > 25%. */
    return_rate: buyers ? Math.round((returning * 1000) / buyers) : 0,
    new_members: Number(newMembers[0]?.n ?? 0),
    points_redeemed: redeemPoints,
    redeem_count: Number(redeemed[0]?.n ?? 0),
    /** Giá trị điểm đã đổi = chi phí KM thực tế. */
    redeem_value: Math.round((redeemPoints / POINTS.REDEEM_POINTS) * POINTS.REDEEM_VALUE),
    top_vip: top.map(row),
    inactive_30d: inactive.map(row),
    birthdays_this_month: birthdays.map(row),
  });
});

/** Lịch sử mua + lịch sử điểm của 1 khách. */
customerAdminRoutes.get('/customers/:id/history', GUARD, async (c) => {
  const db = c.get('db');
  const storeId = c.get('device').store_id;
  const cid = c.req.param('id');
  const cust = await db.select().from(s.customers).where(and(eq(s.customers.store_id, storeId), eq(s.customers.id, cid))).get();
  if (!cust) throw err.notFound('Không tìm thấy khách');
  const [orders, points] = await db.batch([
    db.select().from(s.orders).where(and(eq(s.orders.store_id, storeId), eq(s.orders.customer_id, cid))).orderBy(desc(s.orders.created_at)).limit(50),
    db.select().from(s.pointLogs).where(and(eq(s.pointLogs.store_id, storeId), eq(s.pointLogs.customer_id, cid))).orderBy(desc(s.pointLogs.created_at)).limit(50),
  ]);
  const lines = orders.length
    ? await db.select({ order_id: s.orderItems.order_id, item_name: s.orderItems.item_name, unit_name: s.orderItems.unit_name, qty: s.orderItems.qty, status: s.orderItems.status }).from(s.orderItems).where(and(inArray(s.orderItems.order_id, orders.map((o) => o.id)), ne(s.orderItems.status, 'void'))).all()
    : [];
  const codes = Object.fromEntries(orders.map((o) => [o.id, o.code]));
  return c.json({
    customer: row(cust),
    orders: orders.map((o) => ({
      id: o.id,
      code: o.code,
      business_date: o.business_date,
      at: iso(o.created_at),
      type: o.type,
      status: o.status,
      subtotal: o.subtotal,
      discount: o.discount,
      discount_label: o.discount_label,
      points_used: o.points_used,
      points_discount: o.points_discount,
      points_earned: o.points_earned,
      total: o.total,
      items: lines.filter((l) => l.order_id === o.id).map((l) => `${l.qty}× ${l.item_name} ${l.unit_name}`),
    })),
    points: points.map((p) => ({ id: p.id, type: p.type, points: p.points, balance_after: p.balance_after, order_code: p.order_id ? codes[p.order_id] ?? null : null, at: iso(p.created_at) })),
  });
});
