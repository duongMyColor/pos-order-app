/**
 * Băm PIN / token — backend/04 SEC-01, SEC-02; 09-database-local LDB-09.
 * Dùng WebCrypto: chạy được trên Worker, Node 20 (script seed) và trình duyệt (đăng nhập offline).
 */

export const PBKDF2_ITERATIONS = 100_000;

const enc = new TextEncoder();

export function toHex(buf: ArrayBuffer | Uint8Array): string {
  const b = buf instanceof Uint8Array ? buf : new Uint8Array(buf);
  let s = '';
  for (let i = 0; i < b.length; i++) s += (b[i]! < 16 ? '0' : '') + b[i]!.toString(16);
  return s;
}

export function fromHex(hex: string) {
  const out = new Uint8Array(new ArrayBuffer(hex.length / 2));
  for (let i = 0; i < out.length; i++) out[i] = parseInt(hex.slice(i * 2, i * 2 + 2), 16);
  return out;
}

export function randomHex(bytes: number): string {
  const b = new Uint8Array(bytes);
  crypto.getRandomValues(b);
  return toHex(b);
}

/** Mã ghép 6 số (SEC-01). */
export function randomDigits(n: number): string {
  const b = new Uint32Array(n);
  crypto.getRandomValues(b);
  return Array.from(b, (x) => String(x % 10)).join('');
}

export async function sha256Hex(text: string): Promise<string> {
  return toHex(await crypto.subtle.digest('SHA-256', enc.encode(text)));
}

async function pbkdf2(secret: string, saltHex: string, iterations: number): Promise<string> {
  const key = await crypto.subtle.importKey('raw', enc.encode(secret), 'PBKDF2', false, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits(
    { name: 'PBKDF2', hash: 'SHA-256', salt: fromHex(saltHex), iterations },
    key,
    256,
  );
  return toHex(bits);
}

/** Mã băm PIN trên server: PBKDF2-SHA256 100.000 vòng, salt riêng NV, cộng PIN_PEPPER (SEC-02). */
export function hashPin(pin: string, saltHex: string, pepper: string): Promise<string> {
  return pbkdf2(`${pin}${pepper}`, saltHex, PBKDF2_ITERATIONS);
}

/** Mã băm PIN offline cho 1 thiết bị: salt riêng của máy + id NV, KHÔNG có pepper (LDB-09). */
export function hashPinOffline(pin: string, deviceSaltHex: string, staffId: string): Promise<string> {
  return pbkdf2(`${staffId}:${pin}`, deviceSaltHex, PBKDF2_ITERATIONS);
}

/**
 * Khóa tra PIN trong quán: HMAC-SHA256(pepper, store_id:pin). Dùng để chặn trùng PIN giữa các NV
 * (SEC-02) và tìm người duyệt khi QL chỉ nhập PIN (SEC-08). Không lộ PIN nếu không có pepper.
 */
export async function pinLookup(storeId: string, pin: string, pepper: string): Promise<string> {
  const key = await crypto.subtle.importKey('raw', enc.encode(pepper), { name: 'HMAC', hash: 'SHA-256' }, false, [
    'sign',
  ]);
  return toHex(await crypto.subtle.sign('HMAC', key, enc.encode(`${storeId}:${pin}`)));
}

/** So sánh chuỗi thời gian cố định. */
export function safeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let r = 0;
  for (let i = 0; i < a.length; i++) r |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return r === 0;
}
