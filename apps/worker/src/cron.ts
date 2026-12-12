/**
 * Cron Triggers (wrangler.jsonc): "* /5" đối soát QR (PAY-03b, PAY-06); "0 17 * * *" = 0:00 giờ VN: việc cuối ngày.
 */
import { and, eq, inArray, lt, lte, sql } from 'drizzle-orm';
import { businessDate, LIMITS, POINTS, uuidv7, type HubEvent } from '@pos/shared';
import type { Env } from './env';
import { makeDb, schema } from './db/client';
import { hub } from './services/hub';
import { reconcileQr } from './services/reconcile';
import { approvalEffects } from './services/approvals';
import { backupD1 } from './services/backup';

const s = schema;
const DAY = 86_400_000;

export async function scheduled(ctrl: ScheduledController, env: Env): Promise<void> {
  const db = makeDb(env.DB);
  const at = ctrl.scheduledTime;
  if (ctrl.cron === '0 17 * * *') {
    await endOfDay(db, at);
    // DB-09: sao lưu sau khi tổng hợp ngày.
    await backupD1(env, businessDate(at - DAY / 2)).catch((e) => console.error('DB-09 backup', e));
    return;
  }
  await Promise.allSettled([preorderReminders(db, env, at), expireApprovals(db, env, at)]);
  const alerts = await reconcileQr(db, at);
  const byStore = new Map<string, typeof alerts>();
  for (const a of alerts) byStore.set(a.store_id, [...(byStore.get(a.store_id) ?? []), a]);
  await Promise.allSettled([...byStore].map(([storeId, list]) => hub.broadcast(env, storeId, list.map((x) => x.event))));
}

async function endOfDay(db: ReturnType<typeof makeDb>, at: number) {
  const yesterday = businessDate(at - DAY / 2);
  const stores = await db.select({ id: s.stores.id }).from(s.stores).all();
  for (const st of stores) {
    // DB-06: tổng hợp sẵn số liệu ngày cho báo cáo nhanh.
    const [o] = await db
      .select({
        orders: sql<number>`count(case when ${s.orders.status} <> 'void' then 1 end)`,
        revenue: sql<number>`coalesce(sum(case when ${s.orders.status} <> 'void' then ${s.orders.total} end), 0)`,
        discount: sql<number>`coalesce(sum(case when ${s.orders.status} <> 'void' then ${s.orders.discount} end), 0)`,
        voided: sql<number>`count(case when ${s.orders.status} = 'void' then 1 end)`,
      })
      .from(s.orders)
      .where(and(eq(s.orders.store_id, st.id), eq(s.orders.business_date, yesterday)))
      .all();
    const pays = await db
      .select({ method: s.payments.method, total: sql<number>`coalesce(sum(${s.payments.amount}), 0)` })
      .from(s.payments)
      .where(and(eq(s.payments.store_id, st.id), eq(s.payments.business_date, yesterday)))
      .groupBy(s.payments.method)
      .all();
    const prods = await db.select().from(s.finishedProducts).where(eq(s.finishedProducts.store_id, st.id)).all();
    const by = Object.fromEntries(pays.map((p) => [p.method, p.total]));
    await db.batch([
      db
        .insert(s.dailySummaries)
        .values({
          store_id: st.id,
          business_date: yesterday,
          orders: o?.orders ?? 0,
          revenue: o?.revenue ?? 0,
          cash: by.cash ?? 0,
          qr: by.qr ?? 0,
          discount: o?.discount ?? 0,
          voided: o?.voided ?? 0,
          sold_json: JSON.stringify(Object.fromEntries(prods.map((p) => [p.id, p.sold]))),
          created_at: at,
          updated_at: at,
        })
        .onConflictDoNothing(),
      // Bộ đếm trong ngày của thành phẩm (entities.md: sold/discard/meal/shrink "hôm nay").
      db.update(s.finishedProducts).set({ sold: 0, discard: 0, meal: 0, shrink: 0, updated_at: at }).where(eq(s.finishedProducts.store_id, st.id)),
    ]);
  }
  // API-05: khóa chống trùng giữ 7 ngày.
  await db.delete(s.idempotencyKeys).where(lt(s.idempotencyKeys.created_at, at - 7 * DAY)).run();
  // Phiên/approver token đã hết hạn.
  await db.delete(s.approverTokens).where(lt(s.approverTokens.expires_at, at - DAY)).run();
  // customer-loyalty.md: điểm hết hạn sau 12 tháng không giao dịch.
  const cutoff = at - POINTS.EXPIRE_MONTHS * 30 * DAY;
  const expiring = await db
    .select()
    .from(s.customers)
    .where(and(lt(s.customers.last_visit, cutoff), sql`${s.customers.total_points} > ${s.customers.used_points}`))
    .limit(500)
    .all();
  if (expiring.length) {
    await db.batch(
      expiring.flatMap((c) => {
        const avail = c.total_points - c.used_points;
        return [
          db.insert(s.pointLogs).values({ id: uuidv7(at), store_id: c.store_id, customer_id: c.id, type: 'expire', points: -avail, balance_after: 0, created_at: at, updated_at: at }),
          db.update(s.customers).set({ used_points: c.total_points, updated_at: at }).where(eq(s.customers.id, c.id)),
        ];
      }) as [any, ...any[]],
    );
  }
}

const MIN = 60_000;
/**
 * preorder.md / 05-realtime: nhắc trước 30 phút và khi quá giờ 15 phút. Cron 5 phút/lần → mỗi đơn rơi đúng 1 cửa sổ 5 phút.
 */
async function preorderReminders(db: ReturnType<typeof makeDb>, env: Env, at: number) {
  const soonTo = at + LIMITS.PREORDER_REMIND_MINUTES * MIN;
  const lateTo = at - LIMITS.PREORDER_LATE_MINUTES * MIN;
  const rows = await db
    .select()
    .from(s.orders)
    .where(
      and(
        eq(s.orders.type, 'preorder'),
        inArray(s.orders.status, ['new', 'ready']),
        sql`((${s.orders.pickup_at} > ${soonTo - 5 * MIN} and ${s.orders.pickup_at} <= ${soonTo}) or (${s.orders.pickup_at} > ${lateTo - 5 * MIN} and ${s.orders.pickup_at} <= ${lateTo}))`,
      ),
    )
    .all();
  const byStore = new Map<string, HubEvent[]>();
  for (const o of rows) {
    const kind = (o.pickup_at ?? 0) > at ? 'soon' : 'late';
    const ev: HubEvent = { type: 'preorder.reminder', data: { order_id: o.id, code: o.code, name: o.customer_name ?? '', pickup_at: new Date(o.pickup_at ?? 0).toISOString(), kind } };
    byStore.set(o.store_id, [...(byStore.get(o.store_id) ?? []), ev]);
  }
  await Promise.allSettled([...byStore].map(([storeId, evs]) => hub.broadcast(env, storeId, evs)));
}

/** approval-workflow.md "Hết hạn": chờ quá 24h → tự hết hạn, NV gửi lại nếu vẫn cần. */
async function expireApprovals(db: ReturnType<typeof makeDb>, env: Env, at: number) {
  const rows = await db.select().from(s.approvalRequests).where(and(eq(s.approvalRequests.status, 'pending'), lte(s.approvalRequests.expires_at, at))).limit(200).all();
  for (const a of rows) {
    const fx = await approvalEffects(db, a, 'expired', null, 'Hết hạn duyệt (24h)', at);
    await db.batch([
      db.update(s.approvalRequests).set({ status: 'expired', decided_at: at, decision_reason: 'Hết hạn 24h', updated_at: at }).where(and(eq(s.approvalRequests.id, a.id), eq(s.approvalRequests.status, 'pending'))),
      ...fx.stmts,
    ] as [any, ...any[]]);
    await hub.broadcast(env, a.store_id, [{ type: 'approval.resolved', data: { request_id: a.id, status: 'expired', by: null, requested_by: a.requested_by } }]).catch(() => undefined);
  }
}
