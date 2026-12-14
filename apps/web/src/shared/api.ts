/** Gọi API (backend/03). Token qua header, không dùng cookie (SEC-06). */
import type { ApiErrorBody } from '@pos/shared';

export class ApiError extends Error {
  constructor(public status: number, public code: string, message: string, public details?: unknown) {
    super(message);
  }
}
export class NetworkError extends Error {
  constructor() {
    super('Mất kết nối mạng');
  }
}

export interface Auth {
  device: string | null;
  session: string | null;
}

let auth: Auth = { device: null, session: null };
let onRevoked: (() => void) | null = null;
let onSessionExpired: (() => void) | null = null;

export function setAuth(a: Partial<Auth>) {
  auth = { ...auth, ...a };
}
export function getAuth(): Auth {
  return auth;
}
export function onAuthEvents(h: { revoked?: () => void; sessionExpired?: () => void }) {
  onRevoked = h.revoked ?? onRevoked;
  onSessionExpired = h.sessionExpired ?? onSessionExpired;
}

export interface RequestOpts {
  idempotencyKey?: string;
  approverToken?: string;
  session?: string | null;
  headers?: Record<string, string>;
  timeoutMs?: number;
}

export async function api<T>(method: string, path: string, body?: unknown, opts: RequestOpts = {}): Promise<T> {
  const headers: Record<string, string> = { ...opts.headers };
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  if (auth.device) headers['X-Device-Token'] = auth.device;
  const session = opts.session !== undefined ? opts.session : auth.session;
  if (session) headers.Authorization = `Bearer ${session}`;
  if (opts.idempotencyKey) headers['Idempotency-Key'] = opts.idempotencyKey;
  if (opts.approverToken) headers['X-Approver-Token'] = opts.approverToken;

  const ctrl = typeof AbortController !== 'undefined' ? new AbortController() : null;
  const timer = ctrl ? setTimeout(() => ctrl.abort(), opts.timeoutMs ?? 15000) : null;
  let res: Response;
  try {
    res = await fetch(`/api/v1${path}`, { method, headers, body: body === undefined ? undefined : JSON.stringify(body), signal: ctrl?.signal });
  } catch {
    throw new NetworkError();
  } finally {
    if (timer) clearTimeout(timer);
  }
  if (res.status === 304) return null as T;
  const text = await res.text();
  let json: unknown = null;
  try {
    json = text ? JSON.parse(text) : null;
  } catch {
    json = null;
  }
  if (!res.ok) {
    const e = (json as ApiErrorBody | null)?.error;
    const err = new ApiError(res.status, e?.code ?? 'INTERNAL', e?.message ?? `Lỗi ${res.status}`, e?.details);
    if (res.status === 401 && err.code === 'DEVICE_REVOKED') onRevoked?.();
    // Bỏ qua /auth/logout: phiên đã mất thì đăng xuất trả 401 — gọi lại logout sẽ thành vòng lặp
    // và đóng luôn phiên mới khi người dùng vừa nhập PIN.
    else if (res.status === 401 && (err.code === 'SESSION_EXPIRED' || err.code === 'UNAUTHORIZED') && path !== '/auth/pin' && path !== '/auth/logout') onSessionExpired?.();
    // Proxy/CDN trả 5xx khi server không tới được → coi như mất mạng.
    if (res.status === 502 || res.status === 503 || res.status === 504) throw new NetworkError();
    throw err;
  }
  return json as T;
}

export function errorMessage(e: unknown): string {
  if (e instanceof ApiError || e instanceof NetworkError) return e.message;
  return 'Có lỗi xảy ra, vui lòng thử lại';
}
