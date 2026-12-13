/**
 * Nhật ký kiểm soát (features/audit-log.md, DB-05, API-08). Trả về câu lệnh insert để đưa vào
 * CÙNG batch với thay đổi nghiệp vụ.
 */
import { businessDate, uuidv7 } from '@pos/shared';
import type { DB } from '../db/client';
import { schema } from '../db/client';

/** Loại sự kiện (entities.md AuditLog "Loại sự kiện nhật ký" + audit-log.md). */
export const AuditType = {
  ORDER_CREATE: 'order.create',
  ITEM_VOID: 'order.item_void',
  BILL_VOID: 'order.bill_void',
  PREORDER_CANCEL: 'order.preorder_cancel',
  CART_CLEAR: 'order.cart_clear',
  REPRINT: 'order.reprint',
  PAYMENT: 'payment.received',
  REFUND: 'payment.refund',
  QR_UNMATCHED: 'payment.qr_unmatched',
  BANK_ASSIGN: 'payment.bank_assign',
  PRICE_MISMATCH: 'order.price_mismatch',
  CASH_OPEN: 'cash.drawer_open',
  AUTO_DISCOUNT: 'promo.auto',
  POINTS_REDEEM: 'loyalty.redeem',
  CUSTOMER_CREATE: 'loyalty.create',
  STAFF_PHONE: 'loyalty.staff_phone',
  STOCK_IN: 'stock.in',
  STOCK_DISCARD: 'stock.discard',
  STOCK_VOID: 'stock.void',
  SOLD_OUT: 'menu.sold_out',
  SHIFT_OPEN: 'shift.open',
  SHIFT_COUNT: 'shift.count',
  SHIFT_CLOSE: 'shift.close',
  EXPENSE: 'cash.expense',
  EXPENSE_DELETE: 'cash.expense_delete',
  STOCK_EDIT: 'stock.edit',
  STOCK_COUNT: 'stock.count',
  RAW_BUY: 'raw.buy',
  RAW_LOSS: 'raw.loss',
  RAW_COUNT: 'raw.count',
  RAW_VOID: 'raw.void',
  ING_BUY: 'ingredient.buy',
  ING_VOID: 'ingredient.void',
  ING_COUNT: 'ingredient.count',
  DEBT_PAY: 'debt.pay',
  BOOK_EDIT: 'books.edit',
  BOOK_LOCK: 'books.lock',
  BOOK_UNLOCK: 'books.unlock',
  SETTINGS: 'settings.change',
  MENU_EDIT: 'menu.edit',
  PRICE_EDIT: 'menu.price',
  PROMO_EDIT: 'promo.edit',
  STAFF_EDIT: 'staff.edit',
  PIN_RESET: 'staff.pin_reset',
  ROLE_EDIT: 'role.edit',
  ATTENDANCE_CLOCK: 'attendance.clock',
  ATTENDANCE_EDIT: 'attendance.edit',
  LOGIN: 'auth.login',
  LOGIN_OFFLINE: 'auth.login_offline',
  LOGOUT: 'auth.logout',
  PIN_FAIL: 'auth.pin_fail',
  PIN_LOCKED: 'auth.pin_locked',
  APPROVE: 'auth.approve',
  DEVICE_PAIR: 'device.pair',
  DEVICE_REVOKE: 'device.revoke',
  /** Đối chiếu của chủ / Tổng quan (management-panel.md): so đơn app, mua thử, xử lý thẻ phát hiện. */
  APP_CHECK: 'owner.app_check',
  MYSTERY: 'fraud.mystery',
  FINDING_DONE: 'owner.finding_done',
  FINDING_REOPEN: 'owner.finding_reopen',
  /** Kho › Danh mục & ngưỡng: thêm / sửa / ngưng mặt hàng thành phẩm. */
  PRODUCT_EDIT: 'stock.product',
} as const;

export interface AuditInput {
  store_id: string;
  type: string;
  at: number;
  staff?: { id: string; name: string } | null;
  approver?: { id: string; name: string } | null;
  device_id?: string | null;
  order_id?: string | null;
  order_code?: string | null;
  amount?: number | null;
  reason?: string;
  data?: unknown;
}

export function auditStmt(db: DB, a: AuditInput) {
  return db.insert(schema.auditLog).values({
    id: uuidv7(a.at),
    store_id: a.store_id,
    business_date: businessDate(a.at),
    type: a.type,
    staff_id: a.staff?.id ?? null,
    staff_name: a.staff?.name ?? null,
    approver_id: a.approver?.id ?? null,
    approver_name: a.approver?.name ?? null,
    device_id: a.device_id ?? null,
    order_id: a.order_id ?? null,
    order_code: a.order_code ?? null,
    amount: a.amount ?? null,
    reason: a.reason ?? '',
    data: a.data === undefined ? null : JSON.stringify(a.data),
    created_at: a.at,
    updated_at: a.at,
  });
}
