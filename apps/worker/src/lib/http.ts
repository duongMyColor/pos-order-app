/** Lỗi API theo API-04: { error: { code, message, details } }. */
import type { Context } from 'hono';
import type { ContentfulStatusCode } from 'hono/utils/http-status';
import { ZodError } from 'zod';
import { ErrorCode } from '@pos/shared';

export class ApiError extends Error {
  constructor(
    public status: ContentfulStatusCode,
    public code: string,
    message: string,
    public details?: unknown,
  ) {
    super(message);
  }
}

export const err = {
  bad: (message: string, details?: unknown) => new ApiError(400, ErrorCode.VALIDATION, message, details),
  unauth: (code: string = ErrorCode.UNAUTHORIZED, message = 'Chưa đăng nhập hoặc phiên đã hết hạn') =>
    new ApiError(401, code, message),
  forbidden: (code: string, message: string, details?: unknown) => new ApiError(403, code, message, details),
  notFound: (message = 'Không tìm thấy') => new ApiError(404, ErrorCode.NOT_FOUND, message),
  conflict: (code: string, message: string, details?: unknown) => new ApiError(409, code, message, details),
  rule: (code: string, message: string, details?: unknown) => new ApiError(422, code, message, details),
  rate: (message = 'Thao tác quá nhanh, vui lòng thử lại sau') => new ApiError(429, ErrorCode.RATE_LIMITED, message),
};

export function onError(e: Error, c: Context) {
  if (e instanceof ApiError) {
    return c.json({ error: { code: e.code, message: e.message, details: e.details } }, e.status);
  }
  if (e instanceof ZodError) {
    return c.json({ error: { code: ErrorCode.VALIDATION, message: 'Dữ liệu không hợp lệ', details: e.flatten() } }, 400);
  }
  console.error('Unhandled', e);
  return c.json({ error: { code: ErrorCode.INTERNAL, message: 'Lỗi hệ thống, vui lòng thử lại' } }, 500);
}

/** Đọc body JSON và kiểm tra bằng Zod; lỗi → 400 kèm chi tiết từng trường. */
export async function body<T>(c: Context, schema: { parse: (v: unknown) => T }): Promise<T> {
  let raw: unknown;
  try {
    raw = await c.req.json();
  } catch {
    throw err.bad('Body phải là JSON');
  }
  return schema.parse(raw);
}

export const now = () => Date.now();
export const iso = (ms: number) => new Date(ms).toISOString();
