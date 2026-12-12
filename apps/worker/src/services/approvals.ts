/**
 * Duyệt từ xa (features/approval-workflow.md "Luồng duyệt từ xa", entities.md §13 ApprovalRequest).
 * Chi vượt hạn mức, sửa/hủy phiếu kho, nhập NL lớn → hàng đợi "Chờ duyệt" trên màn Quản lý.
 */
import { and, eq, sql } from 'drizzle-orm';
import { LIMITS, uuidv7 } from '@pos/shared';
import type { DB } from '../db/client';
import { schema } from '../db/client';

const s = schema;
export type ApprovalType = (typeof s.APPROVAL_TYPES)[number];
export type ApprovalRow = typeof s.approvalRequests.$inferSelect;

export function approvalInsert(
  db: DB,
  x: { id?: string; store_id: string; type: ApprovalType; ref_id: string; payload?: unknown; amount: number | null; reason: string; by: { id: string; name: string }; approver_base: 'manager' | 'owner'; t: number },
) {
  const id = x.id ?? uuidv7(x.t);
  return {
    id,
    stmt: db.insert(s.approvalRequests).values({
      id,
      store_id: x.store_id,
      type: x.type,
      ref_id: x.ref_id,
      payload: JSON.stringify(x.payload ?? {}),
      amount: x.amount,
      reason: x.reason,
      requested_by: x.by.id,
      requested_name: x.by.name,
      approver_base: x.approver_base,
      status: 'pending',
      expires_at: x.t + LIMITS.APPROVAL_EXPIRE_HOURS * 3600_000,
      created_at: x.t,
      updated_at: x.t,
    }),
  };
}

/** Câu lệnh thực hiện khi duyệt / từ chối / hết hạn — chạy cùng batch với cập nhật trạng thái. */
export async function approvalEffects(db: DB, a: ApprovalRow, status: 'approved' | 'rejected' | 'expired', by: string | null, reason: string | null, t: number) {
  const stmts: any[] = [];
  const events: Array<{ product_id: string }> = [];
  if (a.type === 'expense') {
    stmts.push(
      db
        .update(s.expenses)
        .set(status === 'approved' ? { status: 'approved', approved_by: by, updated_at: t } : { status: 'rejected', void_reason: reason ?? 'Hết hạn duyệt', updated_at: t })
        .where(and(eq(s.expenses.id, a.ref_id), eq(s.expenses.store_id, a.store_id))),
    );
  }
  if ((a.type === 'stock_edit' || a.type === 'stock_void') && status === 'approved') {
    const p = JSON.parse(a.payload) as { new_qty?: number; new_id?: string; reason: string };
    const log = await db.select().from(s.stockLogs).where(and(eq(s.stockLogs.id, a.ref_id), eq(s.stockLogs.store_id, a.store_id))).get();
    if (log && !log.void) {
      const sign = log.type === 'in' ? 1 : log.type === 'count' ? 0 : -1;
      const fp = s.finishedProducts;
      const newQty = a.type === 'stock_edit' ? p.new_qty ?? log.qty : 0;
      const delta = sign * (newQty - log.qty);
      const counter = log.type === 'meal' ? { meal: sql`max(${fp.meal} + ${newQty - log.qty}, 0)` } : log.type === 'out' ? { discard: sql`max(${fp.discard} + ${newQty - log.qty}, 0)` } : {};
      stmts.push(
        db
          .update(s.stockLogs)
          .set({ void: true, void_reason: a.type === 'stock_edit' ? `Đã sửa: ${p.reason}` : p.reason, voided_by: by ?? a.requested_by, voided_at: t })
          .where(eq(s.stockLogs.id, log.id)),
        db.update(fp).set({ qty: sql`${fp.qty} + ${delta}`, ...counter, updated_at: t }).where(and(eq(fp.store_id, a.store_id), eq(fp.id, log.product_id))),
      );
      if (a.type === 'stock_edit') {
        stmts.push(
          db.insert(s.stockLogs).values({
            id: p.new_id ?? uuidv7(t),
            store_id: a.store_id,
            business_date: log.business_date,
            product_id: log.product_id,
            type: log.type,
            qty: newQty,
            // Sửa theo gram → số con cũ không còn đúng.
            con: newQty === log.qty ? log.con : null,
            reason: `${log.reason} (sửa: ${p.reason})`,
            staff_id: a.requested_by,
            approved_by: by,
            edit_of: log.id,
            photo: log.photo,
            created_at: t,
            updated_at: t,
          }),
        );
      }
      events.push({ product_id: log.product_id });
    }
  }
  return { stmts, stockChanged: events };
}

/** Người duyệt hợp lệ? (SELF_BLOCK: người xin ≠ người duyệt; Chủ luôn duyệt được.) */
export function canResolve(a: ApprovalRow, me: { staff_id: string; base: string }, hasApprovePerm: boolean): string | null {
  if (me.base === 'owner') return null;
  if (a.approver_base === 'owner') return 'Yêu cầu này cần Chủ duyệt';
  if (!hasApprovePerm) return 'Bạn không có quyền duyệt';
  if (a.requested_by === me.staff_id) return 'Không tự duyệt được. Cần người khác duyệt';
  return null;
}
