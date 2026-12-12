/**
 * Đối soát QR (backend/07 PAY-02 bước 5, PAY-03b, PAY-06).
 * Giao dịch ngân hàng có thể tới TRƯỚC hoặc SAU khi NV bấm "Đã nhận đủ", nên khớp ở cả 2 phía:
 * webhook gọi matchBankTransaction; cron 5 phút gọi reconcileQr.
 */
import { and, eq, isNull, lt, sql } from 'drizzle-orm';
import type { HubEvent } from '@pos/shared';
import type { DB } from '../db/client';
import { schema } from '../db/client';
import { AuditType, auditStmt } from './audit';

const s = schema;
export const QR_MATCH_WINDOW_MS = 30 * 60_000;

/** Khớp 1 giao dịch ngân hàng với khoản QR chưa khớp có cùng mã `QQ…` và đúng số tiền. */
export async function matchBankTransaction(db: DB, txId: string): Promise<{ order_id: string } | null> {
  const tx = await db.select().from(s.bankTransactions).where(eq(s.bankTransactions.id, txId)).get();
  if (!tx || tx.status !== 'unmatched' || !tx.qr_code) return null;
  const pay = await db
    .select()
    .from(s.payments)
    .where(
      and(
        eq(s.payments.store_id, tx.store_id),
        eq(s.payments.qr_code, tx.qr_code),
        eq(s.payments.amount, tx.amount),
        eq(s.payments.method, 'qr'),
        eq(s.payments.is_refund, false),
        isNull(s.payments.bank_ref),
      ),
    )
    .get();
  if (!pay) return null;
  const t = Date.now();
  await db.batch([
    db.update(s.bankTransactions).set({ status: 'matched', payment_id: pay.id, updated_at: t }).where(eq(s.bankTransactions.id, tx.id)),
    db.update(s.payments).set({ bank_ref: tx.bank_ref, qr_unmatched: false, updated_at: t }).where(eq(s.payments.id, pay.id)),
  ]);
  return { order_id: pay.order_id };
}

/**
 * PAY-03b: khoản QR NV đã xác nhận mà sau 30 phút chưa có giao dịch khớp → cờ qr_unmatched,
 * ghi nhật ký (fraud-detection.md tình huống 13) và báo Quản lý.
 */
export async function reconcileQr(db: DB, at: number): Promise<Array<{ store_id: string; event: HubEvent }>> {
  // Thử khớp lại các giao dịch đang treo (tiền về trước khi NV xác nhận).
  const pending = await db.select({ id: s.bankTransactions.id }).from(s.bankTransactions).where(eq(s.bankTransactions.status, 'unmatched')).limit(200).all();
  for (const p of pending) await matchBankTransaction(db, p.id);

  const late = await db
    .select({ p: s.payments, code: s.orders.code })
    .from(s.payments)
    .innerJoin(s.orders, eq(s.orders.id, s.payments.order_id))
    .where(
      and(
        eq(s.payments.method, 'qr'),
        eq(s.payments.is_refund, false),
        isNull(s.payments.bank_ref),
        eq(s.payments.qr_unmatched, false),
        lt(s.payments.created_at, at - QR_MATCH_WINDOW_MS),
        sql`${s.orders.status} <> 'void'`,
      ),
    )
    .limit(100)
    .all();
  if (!late.length) return [];
  await db.batch(
    late.flatMap(({ p, code }) => [
      db.update(s.payments).set({ qr_unmatched: true, updated_at: at }).where(eq(s.payments.id, p.id)),
      auditStmt(db, {
        store_id: p.store_id,
        type: AuditType.QR_UNMATCHED,
        at,
        staff: { id: p.staff_id, name: '' },
        order_id: p.order_id,
        order_code: code,
        amount: p.amount,
        reason: 'QR đã xác nhận nhưng sau 30 phút chưa thấy tiền về',
      }),
    ]) as [any, ...any[]],
  );
  return late.map(({ p }) => ({ store_id: p.store_id, event: { type: 'payment.qr_unmatched', data: { order_id: p.order_id, amount: p.amount } } }));
}
