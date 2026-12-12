/** Sự kiện realtime qua StoreHub (backend/05 RT-04, RT-05). */
import type { CartLine } from './types';

export interface CartSnapshot {
  lines: Array<Pick<CartLine, 'id' | 'item_name' | 'unit_name' | 'qty' | 'options'> & { amount: number }>;
  subtotal: number;
  discount_label: string | null;
  discount: number;
  points_discount: number;
  total: number;
}

export interface OrderPaidData {
  order_id: string;
  code: string;
  queue_no: number | null;
  is_dine_in: boolean;
  total: number;
  customer: { name: string | null; is_new: boolean; points_earned: number; points_after: number; visits: number } | null;
}

export type HubEvent =
  | { type: 'cart.updated'; data: CartSnapshot }
  | { type: 'cart.cleared'; data: Record<string, never> }
  | { type: 'payment.qr_shown'; data: { qr: string; amount: number; code: string } }
  | { type: 'order.paid'; data: OrderPaidData }
  | { type: 'order.ready'; data: { order_id: string; queue_no: number | null; preorder?: { name: string; pickup_at: string } | null } }
  /** Đơn bàn / đơn hẹn / giao hàng thay đổi (mở bàn, thêm món, chuyển bàn, gửi bếp...) — POS tải lại danh sách. */
  | { type: 'order.updated'; data: { order_id: string; type: 'quick' | 'table' | 'preorder' | 'delivery' } }
  | { type: 'preorder.reminder'; data: { order_id: string; code: string; name: string; pickup_at: string; kind: 'soon' | 'late' } }
  | { type: 'approval.requested'; data: { request_id: string; type: string; amount: number | null; by: string } }
  | { type: 'approval.resolved'; data: { request_id: string; status: 'approved' | 'rejected' | 'expired'; by: string | null; requested_by: string } }
  | { type: 'order.served'; data: { order_id: string; queue_no: number | null } }
  | { type: 'order.voided'; data: { order_id: string; code: string; reason: string; by: string } }
  | { type: 'stock.changed'; data: { product_id: string; qty: number; off: boolean } }
  | { type: 'menu.changed'; data: Record<string, never> }
  | { type: 'bank.received'; data: { amount: number; code: string | null; order_id: string | null } }
  | { type: 'payment.qr_unmatched'; data: { order_id: string; amount: number } }
  | { type: 'print.job'; data: { job_id: string; payload: string } }
  | { type: 'print.ack'; data: { job_id: string; status: 'done' | 'error'; error?: string } }
  | { type: 'print.status'; data: { job_id: string; order_id: string; status: 'pending' | 'done' | 'error'; error?: string } }
  | { type: 'bridge.status'; data: { online: boolean } }
  | { type: 'ping'; data: Record<string, never> };

export type HubEventType = HubEvent['type'];

export interface HubMessage<E extends HubEvent = HubEvent> {
  type: E['type'];
  id: string;
  at: string;
  data: E['data'];
}

/** Sự kiện client được phép gửi lên hub (đi thẳng, không qua D1 — RT-08). */
export const CLIENT_EVENTS: ReadonlySet<HubEventType> = new Set([
  'cart.updated',
  'cart.cleared',
  'payment.qr_shown',
  'order.ready',
  'order.served',
  'print.ack',
]);
