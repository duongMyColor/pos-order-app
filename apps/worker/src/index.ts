/**
 * Worker "pos-app" — 1 Worker cho cả frontend và backend (backend/01 ARC-01, ARC-02).
 *   /api/v1/*    API (Hono)
 *   /ws          WebSocket → Durable Object StoreHub (RT-02)
 *   /webhooks/*  SePay (PAY-02)
 *   còn lại      Static Assets: /pos, /display, /manage
 */
import { and, eq, gt, isNull } from 'drizzle-orm';
import { Hono } from 'hono';
import { sha256Hex } from '@pos/shared';
import type { AppEnv, Env } from './env';
import { schema } from './db/client';
import { err, now, onError } from './lib/http';
import { loadDevice, loadSessionRow, webManageDevice, withDb } from './middleware/auth';
import { approvalRoutes } from './routes/approvals';
import { ingredientRoutes } from './routes/ingredients';
import { rawRoutes } from './routes/raw';
import { uploadRoutes } from './routes/uploads';
import { attendanceRoutes } from './routes/attendance';
import { authRoutes } from './routes/auth';
import { bookRoutes } from './routes/books';
import { dashboardRoutes } from './routes/dashboard';
import { fraudRoutes } from './routes/fraud';
import { ownerCheckRoutes } from './routes/owner-checks';
import { customerAdminRoutes } from './routes/customers-admin';
import { settingsRoutes } from './routes/settings';
import { bootstrapRoutes } from './routes/bootstrap';
import { customerRoutes } from './routes/customers';
import { orderRoutes } from './routes/orders';
import { reportRoutes } from './routes/reports';
import { shiftRoutes } from './routes/shifts';
import { stockRoutes } from './routes/stock';
import { webhookRoutes } from './routes/webhooks';
import { hubStub } from './services/hub';
import { scheduled } from './cron';

export { StoreHub } from './do/store-hub';

const app = new Hono<AppEnv>();
app.onError(onError);
app.use('*', withDb);

// SEC-11: API không cache. SEC-12: cùng domain nên không bật CORS.
const api = new Hono<AppEnv>();
api.use('*', async (c, next) => {
  await next();
  c.header('Cache-Control', 'no-store');
});
api.get('/health', (c) => c.json({ ok: true, env: c.env.APP_ENV }));
api.route('/', authRoutes);
api.route('/', bootstrapRoutes);
api.route('/', orderRoutes);
api.route('/', customerRoutes);
api.route('/', shiftRoutes);
api.route('/', stockRoutes);
api.route('/', reportRoutes);
api.route('/', approvalRoutes);
api.route('/', rawRoutes);
api.route('/', ingredientRoutes);
api.route('/', uploadRoutes);
api.route('/', settingsRoutes);
api.route('/', customerAdminRoutes);
api.route('/', bookRoutes);
api.route('/', fraudRoutes);
api.route('/', ownerCheckRoutes);
api.route('/', dashboardRoutes);
api.route('/', attendanceRoutes);
api.notFound((c) => c.json({ error: { code: 'NOT_FOUND', message: 'API không tồn tại' } }, 404));
app.route('/api/v1', api);
app.route('/', webhookRoutes);

// RT-02: GET /ws?token=<device token | session token>. Màn khách & Print Bridge dùng device token;
// POS & Quản lý gửi thêm session (?session=) để chắc chắn người dùng còn đăng nhập.
app.get('/ws', async (c) => {
  if (c.req.header('Upgrade') !== 'websocket') throw err.bad('Cần WebSocket');
  // SEC-04: Quản lý web không có device token → chỉ gửi ?session=, phiên phải thuộc thiết bị "Web Quản lý".
  if (!c.req.query('token')) {
    const s = await loadSessionRow(c, c.req.query('session') ?? '');
    const web = s ? await webManageDevice(c, s.device_id) : null;
    if (!web) throw err.unauth();
    const h = new Headers(c.req.raw.headers);
    h.set('X-Device-Kind', web.kind);
    h.set('X-Device-Id', web.id);
    h.set('X-Store-Id', web.store_id);
    return hubStub(c.env, web.store_id).fetch(new Request('https://hub/ws', { headers: h }));
  }
  const device = await loadDevice(c, c.req.query('token'));
  if (device.kind === 'pos' || device.kind === 'manage') {
    const session = c.req.query('session');
    if (!session) throw err.unauth();
    const s = await c
      .get('db')
      .select({ device_id: schema.sessions.device_id })
      .from(schema.sessions)
      .where(and(eq(schema.sessions.token_hash, await sha256Hex(session)), isNull(schema.sessions.closed_at), gt(schema.sessions.expires_at, now())))
      .get();
    if (!s || s.device_id !== device.id) throw err.unauth();
  }
  const headers = new Headers(c.req.raw.headers);
  headers.set('X-Device-Kind', device.kind);
  headers.set('X-Device-Id', device.id);
  headers.set('X-Store-Id', device.store_id);
  return hubStub(c.env, device.store_id).fetch(new Request('https://hub/ws', { headers }));
});

app.all('*', (c) => c.env.ASSETS.fetch(c.req.raw));

export default {
  fetch: app.fetch,
  scheduled: (ctrl, env, ctx) => ctx.waitUntil(scheduled(ctrl, env)),
} satisfies ExportedHandler<Env>;
