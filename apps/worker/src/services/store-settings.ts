/** Cài đặt quán đọc ở nhiều nơi (không thuộc riêng Sổ sách). */
import { sql } from 'drizzle-orm';
import { LIMITS } from '@pos/shared';
import type { DB } from '../db/client';

/**
 * Mức lệch két chấp nhận (đồng) — Cài đặt › Hạn mức (stores.cash_diff_limit, mặc định 20.000₫).
 * Lệch két (tuyệt đối) lớn hơn mức này → báo chủ (shift-cashier.md "Mức lệch").
 */
export async function cashDiffLimit(db: DB, storeId: string): Promise<number> {
  const r = await db.all<{ v: number | null }>(sql`SELECT cash_diff_limit AS v FROM stores WHERE id = ${storeId}`);
  return r[0]?.v ?? LIMITS.CASH_DIFF_ALERT;
}
