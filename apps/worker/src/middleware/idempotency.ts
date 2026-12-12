/**
 * API-05: chống ghi trùng. Bắt buộc header `Idempotency-Key` cho mọi POST ghi tiền/kho.
 * Gặp lại khóa cũ → trả lại đúng kết quả lần trước, không ghi lần hai. Giữ 7 ngày (cron dọn).
 */
import { and, eq } from 'drizzle-orm';
import { createMiddleware } from 'hono/factory';
import type { AppEnv } from '../env';
import { schema } from '../db/client';
import { err, now } from '../lib/http';

const { idempotencyKeys } = schema;

export const idempotent = createMiddleware<AppEnv>(async (c, next) => {
  const key = c.req.header('Idempotency-Key');
  if (!key || key.length > 64) throw err.bad('Thiếu header Idempotency-Key');
  const db = c.get('db');
  const storeId = c.get('device').store_id;
  const route = `${c.req.method} ${c.req.routePath}`;

  const prev = await db
    .select()
    .from(idempotencyKeys)
    .where(and(eq(idempotencyKeys.store_id, storeId), eq(idempotencyKeys.key, key)))
    .get();
  if (prev) {
    if (prev.route !== route) throw err.conflict('IDEMPOTENCY_REUSED', 'Idempotency-Key đã dùng cho thao tác khác');
    return new Response(prev.response, {
      status: prev.status,
      headers: { 'Content-Type': 'application/json', 'Idempotent-Replay': 'true' },
    });
  }

  await next();

  // Chỉ lưu kết quả thành công hoặc lỗi nghiệp vụ cố định (4xx trừ 401/403/429 — có thể đổi khi thử lại).
  const status = c.res.status;
  const cacheable = status < 400 || (status >= 400 && status < 500 && ![401, 403, 409, 429].includes(status));
  if (!cacheable) return;
  const text = await c.res.clone().text();
  const t = now();
  await db
    .insert(idempotencyKeys)
    .values({ key, store_id: storeId, route, status, response: text, created_at: t, updated_at: t })
    .onConflictDoNothing()
    .run();
});
