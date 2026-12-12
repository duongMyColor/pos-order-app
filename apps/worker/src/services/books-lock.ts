/**
 * Khóa sổ (DB-10, bookkeeping.md "Chốt ngày" / "Khóa tháng"): ngày đã chốt hoặc tháng đã khóa thì không sửa số liệu.
 * stores.locked_until giữ ngày chốt gần nhất; book_locks giữ khóa tháng (mở khóa phải ghi lý do).
 */
import { and, eq, isNull } from 'drizzle-orm';
import type { Context } from 'hono';
import type { AppEnv } from '../env';
import type { DB } from '../db/client';
import { schema } from '../db/client';
import { err } from '../lib/http';

const s = schema;

export async function lockedReason(db: DB, storeId: string, day: string): Promise<string | null> {
  const [st, m] = await Promise.all([
    db.select({ locked: s.stores.locked_until }).from(s.stores).where(eq(s.stores.id, storeId)).get(),
    db
      .select({ id: s.bookLocks.id })
      .from(s.bookLocks)
      .where(and(eq(s.bookLocks.store_id, storeId), eq(s.bookLocks.kind, 'month'), eq(s.bookLocks.period, day.slice(0, 7)), isNull(s.bookLocks.unlocked_at)))
      .get(),
  ]);
  if (m) return `Tháng ${day.slice(0, 7)} đã khóa sổ`;
  if (st?.locked && day <= st.locked) return `Ngày ${day} đã chốt sổ`;
  return null;
}

export async function assertBookOpen(c: Context<AppEnv>, day: string) {
  const why = await lockedReason(c.get('db'), c.get('device').store_id, day);
  if (why) throw err.conflict('DAY_LOCKED', `${why}, không sửa được`);
}
