/**
 * Xác thực 2 lớp (backend/04): thiết bị (SEC-01) + người (SEC-02), phân quyền (SEC-07),
 * approver token dùng 1 lần (SEC-08). Token gửi bằng header, không dùng cookie (SEC-06):
 *   X-Device-Token: <device token>     (mọi request từ thiết bị đã ghép; Quản lý web không gửi — SEC-04)
 *   Authorization: Bearer <session>    (sau khi đăng nhập PIN)
 *   X-Approver-Token: <token>          (khi hành động cần duyệt)
 */
import { and, eq, gt, isNull } from 'drizzle-orm';
import { createMiddleware } from 'hono/factory';
import type { Context } from 'hono';
import { checkPerm, ErrorCode, PERMISSIONS, sha256Hex, type BaseRole, type Level, type PermMatrix } from '@pos/shared';
import type { AppEnv, DeviceCtx } from '../env';
import { makeDb, schema } from '../db/client';
import { err, now } from '../lib/http';

const { devices, sessions, staff, roles, approverTokens } = schema;

/** Gắn db vào context. */
export const withDb = createMiddleware<AppEnv>(async (c, next) => {
  c.set('db', makeDb(c.env.DB));
  c.set('approver', null);
  await next();
});

export async function loadDevice(c: Context<AppEnv>, token: string | undefined | null): Promise<DeviceCtx> {
  if (!token) throw err.unauth(ErrorCode.DEVICE_REQUIRED, 'Thiết bị chưa được ghép với quán');
  const hash = await sha256Hex(token);
  const d = await c.get('db').select().from(devices).where(eq(devices.token_hash, hash)).get();
  if (!d) throw err.unauth(ErrorCode.DEVICE_REQUIRED, 'Thiết bị chưa được ghép với quán');
  // LDB-10: thiết bị bị thu hồi → app xóa dữ liệu trên máy.
  if (d.revoked_at) throw err.unauth(ErrorCode.DEVICE_REVOKED, 'Thiết bị đã bị thu hồi');
  return { id: d.id, store_id: d.store_id, kind: d.kind, name: d.name, offline_salt: d.offline_salt };
}

/** Chỉ cần thiết bị đã ghép (đăng nhập PIN, bootstrap màn khách). */
export const requireDevice = createMiddleware<AppEnv>(async (c, next) => {
  c.set('device', await loadDevice(c, c.req.header('X-Device-Token')));
  await next();
});

export async function loadRole(c: Context<AppEnv>, storeId: string, roleId: string) {
  const r = await c
    .get('db')
    .select()
    .from(roles)
    .where(and(eq(roles.store_id, storeId), eq(roles.id, roleId)))
    .get();
  if (!r) throw err.forbidden(ErrorCode.FORBIDDEN, 'Vai trò không tồn tại');
  return { base: r.base as BaseRole | 'none', perms: JSON.parse(r.permissions) as PermMatrix, login: r.login };
}

/** SEC-04: thiết bị chung "Web Quản lý" của quán — không có token để ghép, chỉ để gắn phiên + nhật ký. */
export const webManageDeviceId = (storeId: string) => `web-manage-${storeId}`;

/** Phiên còn hạn theo session token (chưa kiểm thiết bị). */
export async function loadSessionRow(c: Context<AppEnv>, token: string) {
  const hash = await sha256Hex(token);
  const s = await c
    .get('db')
    .select()
    .from(sessions)
    .where(and(eq(sessions.token_hash, hash), isNull(sessions.closed_at), gt(sessions.expires_at, now())))
    .get();
  return s ? { ...s, hash } : null;
}

/**
 * Phiên Quản lý web (SEC-04): không có X-Device-Token → phiên phải thuộc thiết bị "Web Quản lý" của quán.
 * Phiên của POS / thiết bị đã ghép thì vẫn bắt buộc gửi kèm device token như cũ.
 */
export async function webManageDevice(c: Context<AppEnv>, deviceId: string): Promise<DeviceCtx | null> {
  const d = await c.get('db').select().from(devices).where(eq(devices.id, deviceId)).get();
  if (!d || d.kind !== 'manage' || d.id !== webManageDeviceId(d.store_id) || d.revoked_at) return null;
  return { id: d.id, store_id: d.store_id, kind: d.kind, name: d.name, offline_salt: d.offline_salt };
}

/** Thiết bị + phiên đăng nhập PIN còn hạn. */
export const requireSession = createMiddleware<AppEnv>(async (c, next) => {
  const auth = c.req.header('Authorization');
  const token = auth?.startsWith('Bearer ') ? auth.slice(7) : null;
  const deviceToken = c.req.header('X-Device-Token');
  const expired = () => err.unauth(ErrorCode.SESSION_EXPIRED, 'Phiên đã hết hạn, vui lòng nhập lại PIN');
  let device: DeviceCtx;
  if (deviceToken) {
    device = await loadDevice(c, deviceToken);
    c.set('device', device);
  }
  if (!token) throw err.unauth();
  const s = await loadSessionRow(c, token);
  if (!s) throw expired();
  if (deviceToken) {
    if (s.device_id !== device!.id) throw expired();
  } else {
    const web = await webManageDevice(c, s.device_id);
    if (!web) throw err.unauth(ErrorCode.DEVICE_REQUIRED, 'Thiết bị chưa được ghép với quán');
    device = web;
    c.set('device', device);
  }
  const hash = s.hash;
  const db = c.get('db');
  const st = await db.select().from(staff).where(eq(staff.id, s.staff_id)).get();
  if (!st || !st.active || st.locked) throw err.unauth(ErrorCode.SESSION_EXPIRED, 'Tài khoản đã bị khóa');
  const role = await loadRole(c, st.store_id, st.role_id);
  c.set('session', {
    token_hash: hash,
    staff_id: st.id,
    staff_name: st.name,
    role_id: st.role_id,
    base: role.base,
    perms: role.perms,
  });
  await next();
});

/** Kiểm tra 1 quyền cho người đang đăng nhập. */
export function permLevel(c: Context<AppEnv>, key: string): Level {
  const s = c.get('session');
  return checkPerm(s.perms, key, s.base);
}

/**
 * Dùng approver token cho hành động `action` (SEC-08): đúng hành động, đúng người xin, chưa dùng, còn hạn.
 * Đánh dấu đã dùng ngay (UPDATE có điều kiện) để không dùng lại được.
 */
export async function consumeApprover(c: Context<AppEnv>, action: string): Promise<{ id: string; name: string }> {
  const token = c.req.header('X-Approver-Token');
  if (!token) {
    throw err.forbidden(ErrorCode.APPROVAL_REQUIRED, 'Cần quản lý nhập PIN để duyệt', { action });
  }
  const hash = await sha256Hex(token);
  const db = c.get('db');
  const s = c.get('session');
  const t = await db.select().from(approverTokens).where(eq(approverTokens.token_hash, hash)).get();
  if (!t || t.action !== action || t.requester_id !== s.staff_id || t.used_at || t.expires_at < now()) {
    throw err.forbidden(ErrorCode.APPROVAL_REQUIRED, 'Mã duyệt không hợp lệ hoặc đã hết hạn', { action });
  }
  const res = await db
    .update(approverTokens)
    .set({ used_at: now(), updated_at: now() })
    .where(and(eq(approverTokens.token_hash, hash), isNull(approverTokens.used_at)))
    .run();
  if (!res.meta.changes) throw err.forbidden(ErrorCode.APPROVAL_REQUIRED, 'Mã duyệt đã được dùng', { action });
  const ap = await db.select({ id: staff.id, name: staff.name }).from(staff).where(eq(staff.id, t.approver_id)).get();
  const approver = ap ?? { id: t.approver_id, name: '?' };
  c.set('approver', approver);
  return approver;
}

/**
 * SEC-07: route khai báo quyền cần có. Được → làm. Cần duyệt → đòi X-Approver-Token. Không → 403.
 */
export const requirePerm = (key: string) =>
  createMiddleware<AppEnv>(async (c, next) => {
    const level = permLevel(c, key);
    if (level === 'no') {
      const label = PERMISSIONS.find((p) => p.key === key)?.label ?? key;
      throw err.forbidden(`PERM_REQUIRED:${key}`, `Bạn không có quyền: ${label}`);
    }
    if (level === 'ask') await consumeApprover(c, key);
    await next();
  });

/** Chỉ vai trò gốc được liệt kê (VD API chỉ owner/manager). */
export const requireBase = (...bases: Array<BaseRole>) =>
  createMiddleware<AppEnv>(async (c, next) => {
    if (!bases.includes(c.get('session').base as BaseRole)) {
      throw err.forbidden(ErrorCode.FORBIDDEN, 'Bạn không có quyền thực hiện thao tác này');
    }
    await next();
  });

/** SEC-05: thiết bị chỉ nghe (display) không được gọi API ghi. */
export const denyDisplay = createMiddleware<AppEnv>(async (c, next) => {
  if (c.get('device')?.kind === 'display' && c.req.method !== 'GET') {
    throw err.forbidden(ErrorCode.FORBIDDEN, 'Màn hình khách không được ghi dữ liệu');
  }
  await next();
});
