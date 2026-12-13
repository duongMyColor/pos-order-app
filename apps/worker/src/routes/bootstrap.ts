/**
 * EP-10 GET /bootstrap — 1 lần gọi lấy menu, giá, KM, NV, bàn, tồn kho để lưu offline (OFF-02, LDB-03, LDB-05).
 * Có `snapshot_version` (ETag): gửi `If-None-Match` mà không đổi → 304.
 * Màn hình khách (display) chỉ nhận thông tin quán (LDB-02).
 */
import { and, eq, gt, inArray } from 'drizzle-orm';
import { Hono } from 'hono';
import { businessDate, sha256Hex, type PermMatrix } from '@pos/shared';
import type { AppEnv } from '../env';
import { schema } from '../db/client';
import { err, now } from '../lib/http';
import { loadDevice, requireSession } from '../middleware/auth';
import { loadCatalog } from '../services/catalog';

const s = schema;
const DAY = 86_400_000;

export const bootstrapRoutes = new Hono<AppEnv>();

function storePublic(st: typeof s.stores.$inferSelect) {
  return {
    id: st.id,
    name: st.name,
    address: st.address,
    phone: st.phone,
    bank_bin: st.bank_bin,
    bank_account: st.bank_account,
    bank_account_name: st.bank_account_name,
    zalo_oa_url: st.zalo_oa_url,
    milestone_gift_item_id: st.milestone_gift_item_id,
  };
}

bootstrapRoutes.get('/bootstrap', async (c, next) => {
  // Quản lý web (SEC-04) không gửi device token → đi thẳng sang nhánh có phiên (requireSession).
  if (!c.req.header('X-Device-Token')) return next();
  const device = await loadDevice(c, c.req.header('X-Device-Token'));
  if (device.kind !== 'display') return next();
  const db = c.get('db');
  const st = await db.select().from(s.stores).where(eq(s.stores.id, device.store_id)).get();
  if (!st) throw err.notFound();
  // Bảng gọi số (ui/customer-display.md): đơn có số thứ tự hôm nay đang chuẩn bị / sẵn sàng lấy.
  const today = await db
    .select({ id: s.orders.id, queue_no: s.orders.queue_no, status: s.orders.status, type: s.orders.type, name: s.orders.customer_name, pickup_at: s.orders.pickup_at })
    .from(s.orders)
    .where(and(eq(s.orders.store_id, device.store_id), eq(s.orders.business_date, businessDate(now())), inArray(s.orders.status, ['paid', 'ready'])))
    .all();
  // Đơn hẹn sẵn sàng (đặt hôm khác vẫn hiện): "GỌI KHÁCH LẤY".
  const pre = await db
    .select({ id: s.orders.id, name: s.orders.customer_name, pickup_at: s.orders.pickup_at })
    .from(s.orders)
    .where(and(eq(s.orders.store_id, device.store_id), eq(s.orders.type, 'preorder'), eq(s.orders.status, 'ready')))
    .all();
  const withNo = today.filter((o) => o.queue_no != null);
  return c.json({
    store: storePublic(st),
    queue: {
      preparing: withNo.filter((o) => o.status === 'paid').map((o) => ({ order_id: o.id, queue_no: o.queue_no! })),
      ready: withNo.filter((o) => o.status === 'ready').map((o) => ({ order_id: o.id, queue_no: o.queue_no! })),
      preorders_ready: pre.map((o) => ({ order_id: o.id, name: o.name ?? '', pickup_at: o.pickup_at ? new Date(o.pickup_at).toISOString() : '' })),
    },
  });
});

bootstrapRoutes.get('/bootstrap', requireSession, async (c) => {
  const db = c.get('db');
  const device = c.get('device');
  const storeId = device.store_id;
  const t = now();

  const [stores, staffRows, roleRows, tables, offlinePins, customers] = await db.batch([
    db.select().from(s.stores).where(eq(s.stores.id, storeId)),
    db.select().from(s.staff).where(and(eq(s.staff.store_id, storeId), eq(s.staff.active, true))),
    db.select().from(s.roles).where(eq(s.roles.store_id, storeId)),
    db.select().from(s.tables).where(eq(s.tables.store_id, storeId)),
    // LDB-09: chỉ NV đã đăng nhập online trên máy này trong 7 ngày.
    db
      .select()
      .from(s.deviceStaffPins)
      .where(and(eq(s.deviceStaffPins.device_id, device.id), gt(s.deviceStaffPins.last_login_at, t - 7 * DAY))),
    // LDB-03/LDB-07: khách có giao dịch trong 90 ngày.
    db
      .select()
      .from(s.customers)
      .where(and(eq(s.customers.store_id, storeId), gt(s.customers.last_visit, t - 90 * DAY))),
  ]);
  const store = stores[0];
  if (!store) throw err.notFound('Không tìm thấy quán');
  const catalog = await loadCatalog(db, storeId);

  const payload = {
    store: { ...storePublic(store), cash_diff_limit: store.cash_diff_limit },
    ...catalog,
    staff: staffRows.map((x) => {
      const role = roleRows.find((r) => r.id === x.role_id);
      return {
        id: x.id,
        name: x.name,
        role_id: x.role_id,
        base: role?.base ?? 'none',
        login: role?.login ?? false,
        // SĐT NV dùng để chặn tích điểm offline (customer-loyalty.md).
        phone: x.phone,
        offline_pin_hash: offlinePins.find((p) => p.staff_id === x.id)?.hash ?? null,
      };
    }),
    offline_salt: device.offline_salt,
    permissions: Object.fromEntries(roleRows.map((r) => [r.id, JSON.parse(r.permissions) as PermMatrix])),
    tables: tables.map((x) => ({ id: x.id, area_id: x.area_id, name: x.name, seats: x.seats })),
    customers: customers.map((x) => ({
      id: x.id,
      phone: x.phone,
      name: x.name,
      available_points: x.total_points - x.used_points,
      visits: x.visits,
    })),
  };
  const text = JSON.stringify(payload);
  const version = (await sha256Hex(text)).slice(0, 16);
  if (c.req.header('If-None-Match') === version) return c.body(null, 304);
  return c.body(text.slice(0, -1) + `,"snapshot_version":"${version}"}`, 200, {
    'Content-Type': 'application/json',
    ETag: version,
  });
});
