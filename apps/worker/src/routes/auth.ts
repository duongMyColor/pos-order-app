/** EP-01..EP-06 — backend/04 SEC-01..SEC-08, features/auth-permissions.md. */
import { and, desc, eq, gt, isNull, sql } from 'drizzle-orm';
import { Hono } from 'hono';
import {
  APPROVER_TOKEN_SECONDS,
  ApproveRequest,
  checkPerm,
  ErrorCode,
  hashPin,
  hashPinOffline,
  ManagePinRequest,
  PAIRING_CODE_MINUTES,
  PERMISSIONS,
  PairingCodeRequest,
  PairRequest,
  PIN_LOCK_MINUTES,
  PIN_MAX_FAILS,
  PinLoginRequest,
  pinLookup,
  randomDigits,
  randomHex,
  safeEqual,
  SESSION_HOURS,
  sha256Hex,
  uuidv7,
  type BaseRole,
} from '@pos/shared';
import type { AppEnv } from '../env';
import { schema } from '../db/client';
import { ApiError, body, err, iso, now } from '../lib/http';
import { loadRole, requireBase, requireDevice, requireSession, webManageDeviceId } from '../middleware/auth';
import { AuditType, auditStmt } from '../services/audit';

const { devices, pairingCodes, sessions, staff, approverTokens, deviceStaffPins, shifts, stores, auditLog } = schema;

/** SEC-03 (Quản lý web): sai quá nhiều lần trong khung giờ → khóa chung. */
const MANAGE_FAIL_MAX = 20;
const MANAGE_FAIL_WINDOW_MS = 15 * 60_000;

export const authRoutes = new Hono<AppEnv>();

// EP-01: ghép thiết bị bằng mã 6 số → device token (chỉ lưu SHA-256).
authRoutes.post('/auth/pair', async (c) => {
  const ok = await c.env.RL_PIN.limit({ key: `pair:${c.req.header('CF-Connecting-IP') ?? 'x'}` });
  if (!ok.success) throw err.rate();
  const req = await body(c, PairRequest);
  const db = c.get('db');
  const t = now();
  const code = await db
    .select()
    .from(pairingCodes)
    .where(and(eq(pairingCodes.code, req.code), isNull(pairingCodes.used_at), gt(pairingCodes.expires_at, t)))
    .get();
  if (!code) throw err.rule(ErrorCode.PAIRING_INVALID, 'Mã ghép sai hoặc đã hết hạn');

  const token = randomHex(32);
  const id = uuidv7(t);
  const name = req.name || code.name;
  await db.batch([
    db.update(pairingCodes).set({ used_at: t, updated_at: t }).where(eq(pairingCodes.code, req.code)),
    db.insert(devices).values({
      id,
      store_id: code.store_id,
      kind: code.kind,
      name,
      token_hash: await sha256Hex(token),
      offline_salt: randomHex(16),
      created_at: t,
      updated_at: t,
    }),
    auditStmt(db, {
      store_id: code.store_id,
      type: AuditType.DEVICE_PAIR,
      at: t,
      staff: { id: code.created_by, name: '' },
      device_id: id,
      reason: `${code.kind}: ${name}`,
    }),
  ]);
  return c.json({ device: { id, kind: code.kind, name, store_id: code.store_id }, token });
});

// Danh sách NV để chọn trên màn PIN (không lộ dữ liệu nhạy cảm).
// Quản lý web (SEC-04) không có device token → dùng phiên đăng nhập để biết quán.
authRoutes.get('/auth/staff', async (c, next) => (c.req.header('X-Device-Token') ? requireDevice(c, next) : requireSession(c, next)), async (c) => {
  const db = c.get('db');
  const rows = await db
    .select({ id: staff.id, name: staff.name, role_id: staff.role_id, locked: staff.locked, has_pin: staff.pin_hash })
    .from(staff)
    .where(and(eq(staff.store_id, c.get('device').store_id), eq(staff.active, true)))
    .all();
  return c.json({ items: rows.filter((r) => r.has_pin).map(({ has_pin: _h, ...r }) => r) });
});

// EP-02: đăng nhập PIN 5 số (SEC-02, SEC-03).
authRoutes.post('/auth/pin', requireDevice, async (c) => {
  const device = c.get('device');
  const rl = await c.env.RL_PIN.limit({ key: `pin:${device.id}` });
  if (!rl.success) throw err.rate('Nhập PIN quá nhiều lần, chờ 1 phút');
  const req = await body(c, PinLoginRequest);
  const db = c.get('db');
  const t = now();
  const st = await db
    .select()
    .from(staff)
    .where(and(eq(staff.id, req.staff_id), eq(staff.store_id, device.store_id)))
    .get();
  if (!st || !st.active || !st.pin_hash || !st.pin_salt) throw err.unauth(ErrorCode.PIN_INVALID, 'PIN không đúng');
  const role = await loadRole(c, st.store_id, st.role_id);
  if (!role.login) throw err.forbidden(ErrorCode.FORBIDDEN, 'Vai trò này không đăng nhập POS');
  if (st.locked) throw err.forbidden(ErrorCode.PIN_LOCKED, 'Tài khoản đã bị khóa, liên hệ chủ quán');
  if (st.pin_locked_until && st.pin_locked_until > t) {
    const mins = Math.ceil((st.pin_locked_until - t) / 60000);
    throw new ApiError(429, ErrorCode.PIN_LOCKED, `Sai PIN quá ${PIN_MAX_FAILS} lần. Thử lại sau ${mins} phút`);
  }

  const hash = await hashPin(req.pin, st.pin_salt, c.env.PIN_PEPPER);
  const who = { id: st.id, name: st.name };
  if (!safeEqual(hash, st.pin_hash)) {
    const fails = st.pin_fails + 1;
    const lock = fails >= PIN_MAX_FAILS;
    await db.batch([
      db
        .update(staff)
        .set({ pin_fails: lock ? 0 : fails, pin_locked_until: lock ? t + PIN_LOCK_MINUTES * 60_000 : null, updated_at: t })
        .where(eq(staff.id, st.id)),
      auditStmt(db, { store_id: st.store_id, type: AuditType.PIN_FAIL, at: t, staff: who, device_id: device.id, reason: `Sai PIN lần ${fails}` }),
      ...(lock
        ? [auditStmt(db, { store_id: st.store_id, type: AuditType.PIN_LOCKED, at: t, staff: who, device_id: device.id, reason: `Khóa ${PIN_LOCK_MINUTES} phút` })]
        : []),
    ]);
    if (lock) throw new ApiError(429, ErrorCode.PIN_LOCKED, `Sai PIN ${PIN_MAX_FAILS} lần. Khóa ${PIN_LOCK_MINUTES} phút`);
    throw err.unauth(ErrorCode.PIN_INVALID, `PIN không đúng (còn ${PIN_MAX_FAILS - fails} lần)`);
  }

  const token = randomHex(32);
  const expires = t + SESSION_HOURS * 3600_000;
  // LDB-09: mã băm PIN offline riêng cho máy này.
  const offlineHash = await hashPinOffline(req.pin, device.offline_salt, st.id);
  await db.batch([
    // "Đổi người" = đăng nhập mới; phiên cũ trên máy này bị đóng.
    db.update(sessions).set({ closed_at: t, updated_at: t }).where(and(eq(sessions.device_id, device.id), isNull(sessions.closed_at))),
    db.insert(sessions).values({
      token_hash: await sha256Hex(token),
      store_id: st.store_id,
      device_id: device.id,
      staff_id: st.id,
      expires_at: expires,
      created_at: t,
      updated_at: t,
    }),
    db.update(staff).set({ pin_fails: 0, pin_locked_until: null, updated_at: t }).where(eq(staff.id, st.id)),
    db
      .insert(deviceStaffPins)
      .values({ device_id: device.id, staff_id: st.id, store_id: st.store_id, hash: offlineHash, last_login_at: t, created_at: t, updated_at: t })
      .onConflictDoUpdate({
        target: [deviceStaffPins.device_id, deviceStaffPins.staff_id],
        set: { hash: offlineHash, last_login_at: t, updated_at: t },
      }),
    db.update(devices).set({ last_seen_at: t, updated_at: t }).where(eq(devices.id, device.id)),
    auditStmt(db, { store_id: st.store_id, type: AuditType.LOGIN, at: t, staff: who, device_id: device.id }),
  ]);
  return c.json({
    token,
    expires_at: iso(expires),
    staff: { id: st.id, name: st.name, role_id: st.role_id, base: role.base },
    permissions: role.perms,
    offline: { salt: device.offline_salt, hash: offlineHash },
  });
});

// EP-02a (SEC-04): Quản lý đăng nhập chỉ bằng PIN — không cần thiết bị đã ghép. Chỉ Chủ / QL.
// Chặn dò PIN (SEC-03): rate limit theo IP + khóa chung khi sai quá nhiều lần trong 15 phút.
authRoutes.post('/auth/manage-pin', async (c) => {
  const ip = c.req.header('CF-Connecting-IP') ?? 'local';
  const rl = await c.env.RL_PIN.limit({ key: `mpin:${ip}` });
  if (!rl.success) throw err.rate('Nhập PIN quá nhiều lần, chờ 1 phút');
  const req = await body(c, ManagePinRequest);
  const db = c.get('db');
  const t = now();

  // 1 quán / 1 database: lấy theo STORE_ID nếu đặt, không thì quán duy nhất.
  const allStores = await db.select({ id: stores.id }).from(stores).limit(2).all();
  const storeId = c.env.STORE_ID ?? (allStores.length === 1 ? allStores[0]!.id : null);
  if (!storeId) throw err.conflict(ErrorCode.CONFLICT, allStores.length ? 'Có nhiều quán — cần đặt biến STORE_ID' : 'Chưa khởi tạo quán');
  const webId = webManageDeviceId(storeId);

  const recent = await db
    .select({ n: sql<number>`count(*)` })
    .from(auditLog)
    .where(and(eq(auditLog.store_id, storeId), eq(auditLog.type, AuditType.PIN_FAIL), eq(auditLog.device_id, webId), gt(auditLog.created_at, t - MANAGE_FAIL_WINDOW_MS)))
    .get();
  if (Number(recent?.n ?? 0) >= MANAGE_FAIL_MAX) {
    throw new ApiError(429, ErrorCode.PIN_LOCKED, 'Đăng nhập Quản lý tạm khóa 15 phút do nhập sai PIN quá nhiều lần');
  }

  const lookup = await pinLookup(storeId, req.pin, c.env.PIN_PEPPER);
  const st = await db
    .select()
    .from(staff)
    .where(and(eq(staff.store_id, storeId), eq(staff.pin_lookup, lookup), eq(staff.active, true)))
    .get();
  const valid = !!st && !!st.pin_hash && !!st.pin_salt && safeEqual(await hashPin(req.pin, st.pin_salt, c.env.PIN_PEPPER), st.pin_hash);
  const role = valid ? await loadRole(c, st!.store_id, st!.role_id) : null;
  const allowed = valid && !!role && role.login && (role.base === 'owner' || role.base === 'manager');
  if (allowed && st!.locked) throw err.forbidden(ErrorCode.PIN_LOCKED, 'Tài khoản đã bị khóa, liên hệ chủ quán');
  if (allowed && st!.pin_locked_until && st!.pin_locked_until > t) {
    const mins = Math.ceil((st!.pin_locked_until - t) / 60000);
    throw new ApiError(429, ErrorCode.PIN_LOCKED, `Tài khoản đang tạm khóa. Thử lại sau ${mins} phút`);
  }
  if (!allowed) {
    const n = Number(recent?.n ?? 0) + 1;
    await db.batch([
      auditStmt(db, {
        store_id: storeId,
        type: AuditType.PIN_FAIL,
        at: t,
        staff: valid ? { id: st!.id, name: st!.name } : undefined,
        device_id: webId,
        reason: valid ? `Đăng nhập Quản lý: không phải Chủ/QL · IP ${ip}` : `Sai PIN đăng nhập Quản lý · IP ${ip}`,
      }),
      ...(n >= MANAGE_FAIL_MAX
        ? [auditStmt(db, { store_id: storeId, type: AuditType.PIN_LOCKED, at: t, device_id: webId, reason: `Khóa đăng nhập Quản lý 15 phút (sai ${n} lần)` })]
        : []),
    ]);
    // Cùng 1 thông báo cho PIN sai và PIN của NV không phải Chủ/QL (không lộ PIN hợp lệ).
    throw err.unauth(ErrorCode.PIN_INVALID, 'PIN không đúng');
  }

  const token = randomHex(32);
  const expires = t + SESSION_HOURS * 3600_000;
  const who = { id: st!.id, name: st!.name };
  await db.batch([
    // Thiết bị chung "Web Quản lý" (tạo lần đầu; đăng nhập lại sau khi Chủ thu hồi = mở lại).
    db
      .insert(devices)
      .values({ id: webId, store_id: storeId, kind: 'manage', name: 'Web Quản lý', token_hash: await sha256Hex(randomHex(32)), offline_salt: randomHex(16), last_seen_at: t, created_at: t, updated_at: t })
      .onConflictDoUpdate({ target: devices.id, set: { revoked_at: null, last_seen_at: t, updated_at: t } }),
    db.insert(sessions).values({ token_hash: await sha256Hex(token), store_id: storeId, device_id: webId, staff_id: st!.id, expires_at: expires, created_at: t, updated_at: t }),
    db.update(staff).set({ pin_fails: 0, pin_locked_until: null, updated_at: t }).where(eq(staff.id, st!.id)),
    auditStmt(db, { store_id: storeId, type: AuditType.LOGIN, at: t, staff: who, device_id: webId, reason: `Quản lý web · IP ${ip}` }),
  ]);
  return c.json({
    token,
    expires_at: iso(expires),
    staff: { id: st!.id, name: st!.name, role_id: st!.role_id, base: role!.base },
    permissions: role!.perms,
  });
});

// EP-03: lấy approver token dùng 1 lần, hạn 2 phút, đúng hành động (SEC-08).
authRoutes.post('/auth/approve', requireSession, async (c) => {
  const device = c.get('device');
  const rl = await c.env.RL_PIN.limit({ key: `pin:${device.id}` });
  if (!rl.success) throw err.rate('Nhập PIN quá nhiều lần, chờ 1 phút');
  const req = await body(c, ApproveRequest);
  const db = c.get('db');
  const me = c.get('session');
  const t = now();
  const lookup = await pinLookup(device.store_id, req.pin, c.env.PIN_PEPPER);
  const ap = await db
    .select()
    .from(staff)
    .where(and(eq(staff.store_id, device.store_id), eq(staff.pin_lookup, lookup), eq(staff.active, true), eq(staff.locked, false)))
    .get();
  const valid = ap && ap.pin_hash && ap.pin_salt && safeEqual(await hashPin(req.pin, ap.pin_salt, c.env.PIN_PEPPER), ap.pin_hash);
  if (!ap || !valid) {
    await auditStmt(db, {
      store_id: device.store_id,
      type: AuditType.PIN_FAIL,
      at: t,
      staff: { id: me.staff_id, name: me.staff_name },
      device_id: device.id,
      reason: `Sai PIN duyệt: ${req.action}`,
    }).run();
    throw err.unauth(ErrorCode.PIN_INVALID, 'PIN quản lý không đúng');
  }
  // Không ai được tự duyệt cho mình (SEC-08, SELF_BLOCK).
  if (ap.id === me.staff_id) {
    throw err.forbidden(ErrorCode.SELF_APPROVAL, 'Không được tự duyệt cho mình');
  }
  const role = await loadRole(c, ap.store_id, ap.role_id);
  const base = role.base as BaseRole | 'none';
  // Người duyệt phải là QL/Chủ và tự mình có quyền "Được" làm hành động đó.
  // Hành động không nằm trong bảng quyền (VD pos.clearCart từ lần 4) → QL/Chủ duyệt được.
  const known = PERMISSIONS.some((p) => p.key === req.action);
  const canDo = req.action.startsWith('owner:')
    ? base === 'owner'
    : !known || checkPerm(role.perms, req.action, base) === 'yes';
  if ((base !== 'manager' && base !== 'owner') || !canDo) {
    throw err.forbidden(ErrorCode.FORBIDDEN, `${ap.name} không có quyền duyệt việc này`);
  }
  const token = randomHex(24);
  await db.batch([
    db.insert(approverTokens).values({
      token_hash: await sha256Hex(token),
      store_id: ap.store_id,
      approver_id: ap.id,
      requester_id: me.staff_id,
      action: req.action,
      ref: req.ref ?? null,
      reason: req.reason,
      expires_at: t + APPROVER_TOKEN_SECONDS * 1000,
      created_at: t,
      updated_at: t,
    }),
    auditStmt(db, {
      store_id: ap.store_id,
      type: AuditType.APPROVE,
      at: t,
      staff: { id: me.staff_id, name: me.staff_name },
      approver: { id: ap.id, name: ap.name },
      device_id: device.id,
      reason: `${req.action}: ${req.reason}`,
    }),
  ]);
  return c.json({ token, approver: { id: ap.id, name: ap.name }, expires_in: APPROVER_TOKEN_SECONDS });
});

// EP-04: đăng xuất / đổi người.
authRoutes.post('/auth/logout', requireSession, async (c) => {
  const db = c.get('db');
  const s = c.get('session');
  const t = now();
  await db.batch([
    db.update(sessions).set({ closed_at: t, updated_at: t }).where(eq(sessions.token_hash, s.token_hash)),
    auditStmt(db, { store_id: c.get('device').store_id, type: AuditType.LOGOUT, at: t, staff: { id: s.staff_id, name: s.staff_name }, device_id: c.get('device').id }),
  ]);
  return c.json({ ok: true });
});

// EP-05: thông tin người dùng, quyền, ca hiện tại.
authRoutes.get('/me', requireSession, async (c) => {
  const db = c.get('db');
  const s = c.get('session');
  const d = c.get('device');
  const shift = await db
    .select()
    .from(shifts)
    .where(and(eq(shifts.store_id, d.store_id), isNull(shifts.closed_at)))
    .orderBy(desc(shifts.opened_at))
    .get();
  const store = await db.select({ id: stores.id, name: stores.name }).from(stores).where(eq(stores.id, d.store_id)).get();
  return c.json({
    staff: { id: s.staff_id, name: s.staff_name, role_id: s.role_id, base: s.base },
    permissions: s.perms,
    device: { id: d.id, kind: d.kind, name: d.name },
    store,
    shift: shift
      ? { id: shift.id, name: shift.name, cashier_id: shift.cashier_id, opened_at: iso(shift.opened_at), staff_counted: shift.staff_counted_cash != null }
      : null,
  });
});

// EP-06: thiết bị — danh sách, tạo mã ghép, thu hồi (owner, manager).
authRoutes.get('/devices', requireSession, requireBase('owner', 'manager'), async (c) => {
  const rows = await c
    .get('db')
    .select({ id: devices.id, kind: devices.kind, name: devices.name, revoked_at: devices.revoked_at, last_seen_at: devices.last_seen_at, created_at: devices.created_at })
    .from(devices)
    .where(eq(devices.store_id, c.get('device').store_id))
    .all();
  return c.json({
    items: rows.map((r) => ({
      ...r,
      revoked_at: r.revoked_at ? iso(r.revoked_at) : null,
      last_seen_at: r.last_seen_at ? iso(r.last_seen_at) : null,
      created_at: iso(r.created_at),
    })),
  });
});

authRoutes.post('/devices', requireSession, requireBase('owner', 'manager'), async (c) => {
  const req = await body(c, PairingCodeRequest);
  const db = c.get('db');
  const t = now();
  const code = randomDigits(6);
  const expires = t + PAIRING_CODE_MINUTES * 60_000;
  await db.insert(pairingCodes).values({
    code,
    store_id: c.get('device').store_id,
    kind: req.kind,
    name: req.name,
    created_by: c.get('session').staff_id,
    expires_at: expires,
    created_at: t,
    updated_at: t,
  }).run();
  return c.json({ code, expires_at: iso(expires) });
});

authRoutes.patch('/devices/:id', requireSession, requireBase('owner', 'manager'), async (c) => {
  const db = c.get('db');
  const id = c.req.param('id');
  const d = c.get('device');
  const s = c.get('session');
  const t = now();
  const target = await db.select().from(devices).where(and(eq(devices.id, id), eq(devices.store_id, d.store_id))).get();
  if (!target) throw err.notFound('Không tìm thấy thiết bị');
  await db.batch([
    db.update(devices).set({ revoked_at: t, updated_at: t }).where(eq(devices.id, id)),
    db.update(sessions).set({ closed_at: t, updated_at: t }).where(and(eq(sessions.device_id, id), isNull(sessions.closed_at))),
    auditStmt(db, { store_id: d.store_id, type: AuditType.DEVICE_REVOKE, at: t, staff: { id: s.staff_id, name: s.staff_name }, device_id: id, reason: target.name }),
  ]);
  return c.json({ ok: true });
});
