/**
 * Kiểu dữ liệu dùng chung frontend ↔ backend. Đơn vị theo API-03:
 * tiền = đồng, khối lượng = gram, phần trăm = phần nghìn, thời gian = Unix ms (trong code).
 */

export type BaseRole = 'owner' | 'manager' | 'staff';
export type RoleId = 'owner' | 'manager' | 'staff' | 'roast' | 'chop' | (string & {});

export type OrderType = 'quick' | 'table' | 'preorder' | 'delivery';
export type OrderChannel = 'counter' | 'dine_in' | 'table' | 'preorder' | 'delivery';
export type OrderStatus = 'new' | 'paid' | 'ready' | 'completed' | 'void';
export type ItemStatus = 'new' | 'cooking' | 'ready' | 'served' | 'void';
export type PaymentMethod = 'cash' | 'qr' | 'mix' | 'cod' | 'app';
export type DeviceKind = 'pos' | 'display' | 'manage' | 'print_bridge';

export interface Category {
  id: string;
  name: string;
  sort: number;
}

export interface MenuUnit {
  id: string;
  item_id: string;
  name: string;
  price: number;
  sort: number;
  /** Giá riêng theo nguồn đơn (ChannelPrice): {"GrabFood": 360000}. */
  channel_prices: Record<string, number>;
  /** Trừ kho: danh sách thành phẩm + gram cho 1 đơn vị (Cơm thập cẩm trừ 2 loại). */
  stock: Array<{ product_id: string; grams: number; side_cost: number }>;
}

export interface MenuItem {
  id: string;
  category_id: string;
  station_id: string | null;
  name: string;
  available: boolean;
  default_unit_id: string | null;
  option_group_ids: string[];
  sort: number;
}

export interface OptionGroup {
  id: string;
  name: string;
  multi: boolean;
}

export interface MenuOption {
  id: string;
  group_id: string;
  name: string;
  extra_price: number;
}

export interface PromoUnitQty {
  unit_id: string;
  qty: number;
}

export interface Promotion {
  id: string;
  name: string;
  /** promotions.md: giảm %, giảm tiền, tặng món, combo. Flash sale = pct/amt có `hours`. */
  type: 'pct' | 'amt' | 'gift' | 'combo';
  /** pct: phần nghìn; amt: đồng; combo: giá combo. */
  value: number;
  /** gift: điều kiện mua. */
  buy: PromoUnitQty[] | null;
  /** gift: món tặng (0₫, vẫn gửi bếp). */
  gift: PromoUnitQty[] | null;
  /** combo: thành phần. */
  combo: PromoUnitQty[] | null;
  /** Thứ áp dụng 1..7 (Thứ 2 = 1, Chủ nhật = 7); null = mọi ngày. */
  weekdays: number[] | null;
  /** Tổng lượt tối đa / lượt mỗi khách; null = không giới hạn. */
  usage_limit: number | null;
  per_customer: number | null;
  used: number;
  /** Giảm tối đa (đồng) cho loại pct; null = không giới hạn. */
  max_discount: number | null;
  min_order: number;
  /** [giờ từ, giờ đến) theo giờ VN; null = cả ngày. */
  hours: [number, number] | null;
  start_date: string | null;
  end_date: string | null;
  /** Kênh áp dụng; null = mọi kênh. */
  channels: OrderChannel[] | null;
  active: boolean;
}

export interface FinishedProduct {
  id: string;
  name: string;
  qty: number;
  low: number;
  per_con: number | null;
  off: boolean;
}

export interface StaffPublic {
  id: string;
  name: string;
  role_id: RoleId;
  base: BaseRole | 'none';
  login: boolean;
}

export interface CustomerPublic {
  id: string;
  phone: string;
  name: string | null;
  available_points: number;
  visits: number;
}

export interface TableInfo {
  id: string;
  area_id: string | null;
  name: string;
  seats: number;
}

/** 1 dòng trong giỏ hàng. Giá đã chụp lại tại lúc thêm (OrderItem snapshot). */
export interface CartLine {
  id: string;
  item_id: string;
  unit_id: string;
  item_name: string;
  unit_name: string;
  qty: number;
  unit_price: number;
  options: Array<{ id: string; name: string; extra_price: number }>;
  note: string;
}

export interface StoreInfo {
  id: string;
  name: string;
  address: string;
  phone: string;
  bank_bin: string | null;
  bank_account: string | null;
  bank_account_name: string | null;
  zalo_oa_url: string | null;
  /** Món tặng ở mốc lần mua thứ 20 (chủ cấu hình). */
  milestone_gift_item_id: string | null;
  /** Mức lệch két chấp nhận (đồng) — Cài đặt › Hạn mức; lệch quá mức này máy báo chủ. Không gửi cho màn hình khách. */
  cash_diff_limit?: number;
}
