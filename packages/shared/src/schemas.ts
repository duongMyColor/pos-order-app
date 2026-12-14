/**
 * Hợp đồng API (Zod) — backend/03 + 12-api-catalog. Frontend và backend dùng chung.
 */
import { z } from 'zod';
import { PIN_LENGTH } from './constants';

const id = z.string().min(1).max(64);
const money = z.number().int().min(0).max(1_000_000_000);
const phone = z.string().regex(/^0\d{9}$/, 'SĐT phải gồm 10 số, bắt đầu bằng 0');

export const pinSchema = z.string().regex(new RegExp(`^\\d{${PIN_LENGTH}}$`), `PIN gồm đúng ${PIN_LENGTH} chữ số`);

/** PIN dễ đoán bị cấm (SEC-02): 5 số giống nhau, dãy tăng/giảm. */
export function isWeakPin(pin: string): boolean {
  if (/^(\d)\1+$/.test(pin)) return true;
  const digits = pin.split('').map(Number);
  const asc = digits.every((d, i) => i === 0 || d === (digits[i - 1]! + 1) % 10);
  const desc = digits.every((d, i) => i === 0 || d === (digits[i - 1]! + 9) % 10);
  return asc || desc;
}

// ---------- Auth ----------
export const PairRequest = z.object({ code: z.string().regex(/^\d{6}$/), name: z.string().min(1).max(60) });
export const PairingCodeRequest = z.object({
  /** Quản lý không ghép thiết bị (SEC-04). */
  kind: z.enum(['pos', 'display', 'print_bridge']),
  name: z.string().min(1).max(60),
});
export const PinLoginRequest = z.object({ staff_id: id, pin: pinSchema });
/** EP-02a (SEC-04): Quản lý đăng nhập chỉ bằng PIN, không cần thiết bị đã ghép. */
export const ManagePinRequest = z.object({ pin: pinSchema });
export const ApproveRequest = z.object({
  pin: pinSchema,
  action: z.string().min(1).max(40),
  /** Mô tả hiển thị cho người duyệt, VD "Hủy món: Gà quay 1/2 · 180.000₫". */
  reason: z.string().min(1).max(200),
  ref: z.string().max(64).optional(),
});

// ---------- Đơn hàng ----------
export const OrderLineInput = z.object({
  id,
  item_id: id,
  unit_id: id,
  qty: z.number().int().min(1).max(999),
  option_ids: z.array(id).max(20),
  note: z.string().max(200),
});

export const PaymentInput = z.discriminatedUnion('method', [
  z.object({ method: z.literal('cash'), received: money }),
  /** NV bấm "Đã nhận đủ" (PAY-03). */
  z.object({ method: z.literal('qr') }),
  z.object({ method: z.literal('mix'), qr_amount: money, received: money }),
]);

export const QuickOrderRequest = z.object({
  id,
  /** API-03: thời gian dạng ISO 8601 UTC. Đơn offline giữ giờ POS (OFF-05). */
  created_at: z.string().datetime(),
  type: z.literal('quick'),
  is_dine_in: z.boolean(),
  customer_id: id.nullable(),
  lines: z.array(OrderLineInput).min(1).max(100),
  payment: PaymentInput,
  /** Số POS đã tính để hiển thị cho khách; server tính lại và so (BTECH-04). */
  expected: z.object({ subtotal: money, total: money, points_used: z.number().int().min(0) }),
  /** true nếu đơn được tạo lúc mất mạng (OFF-04, OFF-06). */
  offline: z.boolean(),
  /** Số thứ tự đã in cho khách khi offline. */
  queue_no: z.number().int().positive().nullable(),
});

/** Mở bàn (pos-order.md loại 2): chọn món → chọn bàn → gửi bếp, chưa thanh toán. */
export const TableOrderRequest = z.object({
  id,
  created_at: z.string().datetime(),
  type: z.literal('table'),
  table_id: id,
  lines: z.array(OrderLineInput).min(1).max(100),
  offline: z.literal(false).default(false),
});

/** Đặt cọc / trả trước khi tạo đơn hẹn (preorder.md). */
export const DepositInput = z.discriminatedUnion('method', [
  z.object({ method: z.literal('cash'), amount: money, received: money }),
  z.object({ method: z.literal('qr'), amount: money }),
]);

/** Đơn hẹn (preorder.md): tên/SĐT, giờ hẹn, ghi chú, cọc tùy chọn. Chưa trừ kho, chưa in bếp. */
export const PreorderRequest = z.object({
  id,
  created_at: z.string().datetime(),
  type: z.literal('preorder'),
  customer_name: z.string().min(1).max(60),
  phone: phone.nullable(),
  customer_id: id.nullable(),
  pickup_at: z.string().datetime(),
  note: z.string().max(200),
  lines: z.array(OrderLineInput).min(1).max(100),
  deposit: DepositInput.nullable(),
  expected: z.object({ subtotal: money, total: money }),
  offline: z.literal(false).default(false),
});

/** Giao hàng Grab/Shopee (delivery.md): nhập tay theo đơn app, giá kênh, app trả. */
export const DeliveryOrderRequest = z.object({
  id,
  created_at: z.string().datetime(),
  type: z.literal('delivery'),
  source: z.enum(['GrabFood', 'ShopeeFood']),
  app_code: z.string().min(1).max(40),
  customer_name: z.string().max(60).nullable(),
  /** pos-order.md loại 4: tên khách, SĐT, địa chỉ, nguồn đơn. */
  phone: phone.nullable().optional(),
  address: z.string().max(200).nullable().optional(),
  lines: z.array(OrderLineInput).min(1).max(100),
  expected: z.object({ subtotal: money, total: money }),
  offline: z.literal(false).default(false),
});

export const OrderCreateRequest = z.discriminatedUnion('type', [QuickOrderRequest, TableOrderRequest, PreorderRequest, DeliveryOrderRequest]);
export type OrderCreateRequest = z.infer<typeof OrderCreateRequest>;
export type QuickOrderRequest = z.infer<typeof QuickOrderRequest>;

/** EP-12: thêm món vào bàn đang mở → in phiếu bếp món mới (printing.md "Quy tắc in"). */
export const OrderItemsAddRequest = z.object({ lines: z.array(OrderLineInput).min(1).max(100) });

/** EP-13: thanh toán bàn / phần còn lại đơn hẹn. */
export const OrderPayRequest = z.object({
  customer_id: id.nullable(),
  payment: PaymentInput,
  expected: z.object({ subtotal: money, total: money, points_used: z.number().int().min(0) }),
  /** Đơn hẹn: cọc lớn hơn tổng (KM áp lúc lấy) → trả lại phần dư cho khách (preorder.md "Tổng − Cọc"). Mặc định tiền mặt. */
  excess_refund: z.enum(['cash', 'ck']).optional(),
});

/** Chuyển bàn (DESIGN.md mục 7 "chuyển bàn"). */
export const TableMoveRequest = z.object({ table_id: id });
export type PaymentInput = z.infer<typeof PaymentInput>;

export const OrderVoidRequest = z.object({
  reason: z.string().min(1).max(200),
  /** Hàng: cộng lại kho / ghi hàng bỏ (approval-workflow.md). */
  stock_mode: z.enum(['back', 'waste']),
  /** Tiền: trả mặt / chuyển khoản / mix / trả qua app / không hoàn (approval-workflow.md "Bill Void"). */
  refund_mode: z.enum(['cash', 'ck', 'mix', 'app', 'none']),
  /** Phần tiền mặt khi refund_mode = mix. */
  mix_cash: money.optional(),
  /** Hủy món (đơn bàn đang mở): chỉ các dòng này. Bỏ trống = hủy cả đơn. */
  item_ids: z.array(id).max(100).optional(),
});

// ---------- Khách hàng ----------
export const CustomerCreateRequest = z.object({ id, phone, name: z.string().max(60).nullable() });
export const phoneSchema = phone;

// ---------- Ca ----------
export const ShiftOpenRequest = z.object({
  id,
  name: z.string().min(1).max(40),
  cashier_id: id,
  opening_cash: money,
});
export const ShiftCountRequest = z.object({ counted_cash: money, note: z.string().max(200).optional() });
export const ShiftCloseRequest = z.object({
  counted_cash: money,
  keep_cash: money,
  note: z.string().max(200).optional(),
});

// ---------- Kho ----------
export const StockInRequest = z.object({
  id,
  product_id: id,
  /** Gia cầm: nhập số con → máy tính gram theo per_con. */
  con: z.number().int().min(1).max(500).nullable(),
  /** Heo/sườn: nhập gram trên cân. */
  grams: z.number().int().min(1).max(500_000).nullable(),
  /** Giá nhập/kg (VND) — BQGQ. Nếu không nhập, dùng giá vốn hiện tại. */
  unit_cost: z.number().int().min(0).max(10_000_000).nullable().optional(),
  note: z.string().max(200).optional(),
});

export const SoldOutRequest = z.object({ available: z.boolean() });

// ---------- Nhật ký từ POS ----------
export const CartClearedRequest = z.object({
  id,
  amount: money,
  items: z.string().max(500),
});
