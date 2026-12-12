/** EP-20, EP-21, EP-22 — features/customer-loyalty.md, SEC-14. */
import { and, desc, eq } from 'drizzle-orm';
import { Hono, type Context } from 'hono';
import { CustomerCreateRequest, ErrorCode, maskPhone, phoneSchema } from '@pos/shared';
import type { AppEnv } from '../env';
import { schema } from '../db/client';
import { body, err, iso, now } from '../lib/http';
import { denyDisplay, requireBase, requirePerm, requireSession } from '../middleware/auth';
import { idempotent } from '../middleware/idempotency';
import { AuditType, auditStmt } from '../services/audit';

const s = schema;
export const customerRoutes = new Hono<AppEnv>();
customerRoutes.use('*', requireSession, denyDisplay);

/** Chặn tích điểm vào SĐT nhân viên + ghi nhật ký mỗi lần thử (customer-loyalty.md "Chống gian lận"). */
async function blockStaffPhone(c: Context<AppEnv>, phone: string) {
  const db = c.get('db');
  const storeId = c.get('device').store_id;
  const st = await db.select({ id: s.staff.id, name: s.staff.name }).from(s.staff).where(and(eq(s.staff.store_id, storeId), eq(s.staff.phone, phone))).get();
  if (!st) return;
  const me = c.get('session');
  await auditStmt(db, {
    store_id: storeId,
    type: AuditType.STAFF_PHONE,
    at: now(),
    staff: { id: me.staff_id, name: me.staff_name },
    device_id: c.get('device').id,
    reason: `Thử tích điểm SĐT NV ${st.name} (${maskPhone(phone)})`,
  }).run();
  throw err.forbidden(ErrorCode.STAFF_PHONE_BLOCKED, 'SĐT của nhân viên, không được tích điểm');
}

const pub = (x: typeof s.customers.$inferSelect) => ({
  id: x.id,
  phone: x.phone,
  name: x.name,
  available_points: x.total_points - x.used_points,
  visits: x.visits,
});

// EP-20
customerRoutes.get('/customers/lookup', requirePerm('pos.sell'), async (c) => {
  const parsed = phoneSchema.safeParse(c.req.query('phone'));
  if (!parsed.success) throw err.bad('SĐT phải gồm 10 số, bắt đầu bằng 0');
  await blockStaffPhone(c, parsed.data);
  const x = await c
    .get('db')
    .select()
    .from(s.customers)
    .where(and(eq(s.customers.store_id, c.get('device').store_id), eq(s.customers.phone, parsed.data)))
    .get();
  return c.json({ customer: x ? pub(x) : null });
});

// EP-21
customerRoutes.post('/customers', requirePerm('loyalty.create'), idempotent, async (c) => {
  const req = await body(c, CustomerCreateRequest);
  await blockStaffPhone(c, req.phone);
  const db = c.get('db');
  const storeId = c.get('device').store_id;
  const exists = await db.select().from(s.customers).where(and(eq(s.customers.store_id, storeId), eq(s.customers.phone, req.phone))).get();
  if (exists) throw err.conflict(ErrorCode.CUSTOMER_EXISTS, 'SĐT đã là thành viên', { customer: pub(exists) });
  const t = now();
  const me = c.get('session');
  const row = { id: req.id, store_id: storeId, phone: req.phone, name: req.name, created_at: t, updated_at: t };
  await db.batch([
    db.insert(s.customers).values(row),
    auditStmt(db, { store_id: storeId, type: AuditType.CUSTOMER_CREATE, at: t, staff: { id: me.staff_id, name: me.staff_name }, reason: maskPhone(req.phone) }),
  ]);
  return c.json({ customer: { id: req.id, phone: req.phone, name: req.name, available_points: 0, visits: 0 } }, 201);
});

// EP-22: danh sách, top VIP — SĐT dạng che (SEC-14).
customerRoutes.get('/customers', requireBase('owner', 'manager'), async (c) => {
  const rows = await c
    .get('db')
    .select()
    .from(s.customers)
    .where(eq(s.customers.store_id, c.get('device').store_id))
    .orderBy(desc(s.customers.spent))
    .limit(200)
    .all();
  return c.json({
    items: rows.map((x) => ({
      id: x.id,
      phone: maskPhone(x.phone),
      name: x.name,
      available_points: x.total_points - x.used_points,
      visits: x.visits,
      spent: x.spent,
      last_visit: x.last_visit ? iso(x.last_visit) : null,
    })),
    next_cursor: null,
  });
});
