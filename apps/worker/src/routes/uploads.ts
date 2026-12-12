/**
 * EP-36 — Ảnh chứng từ lên R2 `FILES` (backend/01: ảnh phiếu giao thịt, ảnh chứng từ chi).
 *   POST /uploads        body = bytes ảnh (image/jpeg|png|webp, ≤ 2 MB) → { key }
 *   GET  /files/:key     trả lại ảnh — chỉ khi key thuộc quán của người gọi (store_id/…)
 * Frontend nén ảnh ≤ 1600px JPEG trước khi gửi (apps/web/src/shared/photo.ts).
 */
import { Hono } from 'hono';
import { businessDate, uuidv7 } from '@pos/shared';
import type { AppEnv } from '../env';
import { err, now } from '../lib/http';
import { denyDisplay, requireSession } from '../middleware/auth';

export const MAX_UPLOAD_BYTES = 2 * 1024 * 1024;
const TYPES: Record<string, string> = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp' };

/** Khóa ảnh hợp lệ cho quán: `${store_id}/YYYY-MM/<uuid>.<ext>` (dùng khi lưu phiếu kèm ảnh). */
export function isStorePhotoKey(storeId: string, key: string | null | undefined): boolean {
  return !!key && key.startsWith(`${storeId}/`) && /^[\w-]+\/\d{4}-\d{2}\/[\w-]+\.(jpg|png|webp)$/.test(key);
}

/** Kiểm tra vài byte đầu để chắc là ảnh thật, không chỉ tin Content-Type. */
function sniff(b: Uint8Array): string | null {
  if (b.length > 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'image/jpeg';
  if (b.length > 8 && b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47) return 'image/png';
  if (b.length > 12 && b[0] === 0x52 && b[1] === 0x49 && b[2] === 0x46 && b[3] === 0x46 && b[8] === 0x57 && b[9] === 0x45 && b[10] === 0x42 && b[11] === 0x50) return 'image/webp';
  return null;
}

export const uploadRoutes = new Hono<AppEnv>();
uploadRoutes.use('*', requireSession, denyDisplay);

uploadRoutes.post('/uploads', async (c) => {
  const declared = (c.req.header('Content-Type') ?? '').split(';')[0]!.trim().toLowerCase();
  if (!TYPES[declared]) throw err.bad('Chỉ nhận ảnh JPEG, PNG hoặc WebP');
  const len = Number(c.req.header('Content-Length') ?? 0);
  if (len > MAX_UPLOAD_BYTES) throw err.bad('Ảnh quá lớn (tối đa 2 MB)');
  const buf = new Uint8Array(await c.req.arrayBuffer());
  if (!buf.length) throw err.bad('Chưa có ảnh');
  if (buf.length > MAX_UPLOAD_BYTES) throw err.bad('Ảnh quá lớn (tối đa 2 MB)');
  const real = sniff(buf);
  if (!real) throw err.bad('File không phải ảnh hợp lệ');
  const storeId = c.get('device').store_id;
  const t = now();
  const key = `${storeId}/${businessDate(t).slice(0, 7)}/${uuidv7(t)}.${TYPES[real]}`;
  await c.env.FILES.put(key, buf, {
    httpMetadata: { contentType: real },
    customMetadata: { staff_id: c.get('session').staff_id, device_id: c.get('device').id },
  });
  return c.json({ key }, 201);
});

uploadRoutes.get('/files/:key{.+}', async (c) => {
  const key = c.req.param('key');
  const storeId = c.get('device').store_id;
  if (!isStorePhotoKey(storeId, key)) throw err.notFound('Không tìm thấy ảnh');
  const obj = await c.env.FILES.get(key);
  if (!obj) throw err.notFound('Không tìm thấy ảnh');
  return new Response(obj.body, {
    headers: {
      'Content-Type': obj.httpMetadata?.contentType ?? 'image/jpeg',
      'Cache-Control': 'private, max-age=86400',
      ETag: obj.httpEtag,
    },
  });
});
