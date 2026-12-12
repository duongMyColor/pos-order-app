/**
 * UUIDv7 (RFC 9562) — sắp theo thời gian, POS tự tạo được khi offline (BTECH-01, API-03).
 * Không dùng crypto.randomUUID vì Safari 14.5 chưa có ở mọi ngữ cảnh.
 */
export function uuidv7(now: number = Date.now()): string {
  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);
  // 48 bit thời gian (ms)
  let ts = now;
  for (let i = 5; i >= 0; i--) {
    bytes[i] = ts & 0xff;
    ts = Math.floor(ts / 256);
  }
  bytes[6] = (bytes[6]! & 0x0f) | 0x70; // version 7
  bytes[8] = (bytes[8]! & 0x3f) | 0x80; // variant 10
  const hex = Array.from(bytes, (b) => (b < 16 ? '0' : '') + b.toString(16)).join('');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

/** Mã thanh toán QR: `QQ` + 8 ký tự in hoa (PAY-01). Lấy từ phần ngẫu nhiên của id đơn. */
export function paymentCode(orderId: string): string {
  return `QQ${orderId.replace(/-/g, '').slice(-8).toUpperCase()}`;
}
