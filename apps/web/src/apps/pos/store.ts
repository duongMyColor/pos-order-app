/**
 * State POS (Zustand — TECH-01, TECH-06). Tổng tiền/KM/điểm tính bằng hàm thuần của @pos/shared (TECH-07).
 */
import { create } from 'zustand';
import {
  computeTotals,
  sameLineKey,
  uuidv7,
  type CartLine,
  type Category,
  type FinishedProduct,
  type MenuItem,
  type MenuOption,
  type MenuUnit,
  type OptionGroup,
  type OrderChannel,
  type OrderTotals,
  type PermMatrix,
  type Promotion,
  type StoreInfo,
} from '@pos/shared';
import type { CustomerRow, StaffRow } from '../../shared/db';

export interface Catalog {
  store: StoreInfo;
  categories: Category[];
  stations: Array<{ id: string; name: string }>;
  items: MenuItem[];
  units: MenuUnit[];
  option_groups: OptionGroup[];
  options: MenuOption[];
  promotions: Promotion[];
  stock: FinishedProduct[];
  staff: StaffRow[];
  permissions: Record<string, PermMatrix>;
  offline_salt: string;
  customers: CustomerRow[];
  snapshot_version?: string;
}

export interface SessionInfo {
  token: string | null;
  staff: { id: string; name: string; role_id: string; base: string };
  permissions: PermMatrix;
  offline: boolean;
}

export interface ShiftInfo {
  id: string;
  name: string;
  cashier_id: string;
  opened_at: string;
  staff_counted: boolean;
}

export interface ReadyOrder {
  order_id: string;
  queue_no: number | null;
  code: string;
  summary: string;
  at: number;
  /** Đơn không có số thứ tự (Grab/Shopee): nhãn hiển thị thay số, VD "GrabFood #A123". */
  label?: string;
}

/** Loại đơn trên POS (pos-order.md "4 Loại đơn"). */
export type OrderKind = 'quick' | 'table' | 'preorder' | 'delivery';
/** delivery.md: chỉ GrabFood / ShopeeFood (giao tự ship + COD: mở rộng sau). */
export type DeliverySource = 'GrabFood' | 'ShopeeFood';
/** Bàn đang chọn cho giỏ: bàn trống (mở bàn mới) hoặc bàn đang mở (thêm món). */
export interface TableSel {
  table_id: string;
  name: string;
  order_id: string | null;
  code: string | null;
}

/** GET /tables (EP-18). */
export interface TableLine extends CartLine {
  status: string;
}
export interface TableRow {
  id: string;
  area_id: string | null;
  name: string;
  seats: number;
  order: { id: string; code: string; subtotal: number; opened_at: string; minutes: number; warn: boolean; lines: TableLine[] } | null;
}
export interface TablesData {
  areas: Array<{ id: string; name: string }>;
  items: TableRow[];
}

/** GET /preorders (EP-19). */
export type PreorderStage = 'booked' | 'deposited' | 'ready' | 'done' | 'cancelled';
export interface PreorderRow {
  id: string;
  code: string;
  customer_name: string | null;
  phone: string | null;
  customer_id: string | null;
  pickup_at: string | null;
  note: string | null;
  status: string;
  stage: PreorderStage;
  late: boolean;
  kitchen_at: string | null;
  subtotal: number;
  total: number;
  deposit: number;
  deposit_method: string | null;
  lines: CartLine[];
}

export interface PrintCardState {
  order_id: string;
  code: string;
  jobs: Array<{ id: string; type: string; status: 'pending' | 'done' | 'error'; error?: string }>;
  at: number;
}

interface PosState {
  storeId: string | null;
  deviceToken: string | null;
  catalog: Catalog | null;
  session: SessionInfo | null;
  shift: ShiftInfo | null;
  online: boolean;
  bridgeOnline: boolean;
  outboxCount: number;
  outboxFailed: number;
  /** Số thứ tự cuối cùng nhận từ server (OFF-04). */
  lastQueueNo: number;
  // Giỏ hàng
  lines: CartLine[];
  isDineIn: boolean;
  customer: CustomerRow | null;
  // Đơn đang làm/đã xong (sidebar "Chặt xong")
  kitchen: ReadyOrder[];
  ready: ReadyOrder[];
  printCard: PrintCardState | null;
  bankNotice: { amount: number; code: string | null; at: number } | null;
  // Loại đơn đang gõ (Quầy / Bàn / Hẹn / Grab-Shopee)
  orderType: OrderKind;
  source: DeliverySource;
  tableSel: TableSel | null;
  // Bàn đang mở / đơn hẹn (tải từ server, làm mới khi có order.updated)
  tables: TablesData | null;
  preorders: PreorderRow[] | null;
}

export const usePos = create<PosState>(() => ({
  storeId: null,
  deviceToken: null,
  catalog: null,
  session: null,
  shift: null,
  online: typeof navigator === 'undefined' ? true : navigator.onLine,
  bridgeOnline: true,
  outboxCount: 0,
  outboxFailed: 0,
  lastQueueNo: 0,
  lines: [],
  isDineIn: false,
  customer: null,
  kitchen: [],
  ready: [],
  printCard: null,
  bankNotice: null,
  orderType: 'quick',
  source: 'GrabFood',
  tableSel: null,
  tables: null,
  preorders: null,
}));

// ---------------------------------------------------------------- Giỏ hàng
export function addLine(line: Omit<CartLine, 'id'>) {
  usePos.setState((s) => {
    const key = sameLineKey(line);
    const idx = s.lines.findIndex((l) => sameLineKey(l) === key);
    if (idx >= 0) {
      const lines = s.lines.slice();
      lines[idx] = { ...lines[idx]!, qty: lines[idx]!.qty + line.qty };
      return { lines };
    }
    return { lines: [...s.lines, { ...line, id: uuidv7() }] };
  });
}

export function setQty(id: string, qty: number) {
  usePos.setState((s) => ({ lines: qty <= 0 ? s.lines.filter((l) => l.id !== id) : s.lines.map((l) => (l.id === id ? { ...l, qty } : l)) }));
}

export function clearCart() {
  usePos.setState({ lines: [], customer: null, isDineIn: false, orderType: 'quick', tableSel: null });
}

// ---------------------------------------------------------------- Giá (dùng chung với server — BTECH-04)
/** Giá 1 đơn vị theo nguồn đơn (ChannelPrice); không có giá riêng thì dùng giá quầy — giống server catalog.unitPriceFor. */
export function unitPriceFor(unit: MenuUnit, source: string | null | undefined): number {
  return (source && unit.channel_prices?.[source]) || unit.price;
}

/** Bối cảnh giá cho engine KM (món tặng / combo) — giống server catalog.pricingHelpers. */
export function pricingHelpers(cat: Catalog | null, source?: string | null) {
  return {
    unitPrice: (unitId: string) => {
      const u = cat?.units.find((x) => x.id === unitId);
      return u ? unitPriceFor(u, source) : undefined;
    },
    unitInfo: (unitId: string) => {
      const u = cat?.units.find((x) => x.id === unitId);
      const i = u && cat?.items.find((x) => x.id === u.item_id);
      return u && i ? { item_id: i.id, item_name: i.name, unit_name: u.name } : undefined;
    },
  };
}

export function milestoneGiftPriceOf(cat: Catalog | null): number | null {
  const giftItem = cat?.store.milestone_gift_item_id ? cat.items.find((i) => i.id === cat.store.milestone_gift_item_id) : undefined;
  const giftUnit = giftItem ? cat?.units.find((u) => u.id === giftItem.default_unit_id) : undefined;
  return giftUnit?.price ?? null;
}

/** Tính tiền 1 danh sách dòng theo kênh — dùng cho giỏ, thanh toán bàn / đơn hẹn. */
export function totalsFor(
  cat: Catalog | null,
  lines: CartLine[],
  o: { at: number; channel: OrderChannel; source?: string | null; customer: { available_points: number; visits: number } | null; milestone: boolean },
): OrderTotals {
  return computeTotals(lines, {
    at: o.at,
    channel: o.channel,
    promotions: cat?.promotions ?? [],
    customer: o.customer,
    milestoneGiftPrice: o.milestone ? milestoneGiftPriceOf(cat) : null,
    ...pricingHelpers(cat, o.source),
  });
}

type CartPick = Pick<PosState, 'catalog' | 'customer' | 'isDineIn' | 'online'> & Partial<Pick<PosState, 'orderType' | 'source'>>;

export function cartChannel(s: CartPick): OrderChannel {
  switch (s.orderType ?? 'quick') {
    case 'table':
      return 'table';
    case 'preorder':
      return 'preorder';
    case 'delivery':
      return 'delivery';
    default:
      return s.isDineIn ? 'dine_in' : 'counter';
  }
}

/** Dòng giỏ với giá theo kênh: đơn Grab/Shopee áp giá riêng theo nguồn (delivery.md "Hệ thống tự áp giá kênh"). */
export function cartLines(s: CartPick & Pick<PosState, 'lines'>): CartLine[] {
  if (s.orderType !== 'delivery' || !s.catalog) return s.lines;
  const cat = s.catalog;
  return s.lines.map((l) => {
    const u = cat.units.find((x) => x.id === l.unit_id);
    return u ? { ...l, unit_price: unitPriceFor(u, s.source) } : l;
  });
}

export function pricingContext(s: CartPick) {
  const cat = s.catalog;
  const quick = (s.orderType ?? 'quick') === 'quick';
  return {
    at: Date.now(),
    channel: cartChannel(s),
    // Mở bàn: chưa thanh toán, KM áp lúc tính tiền bàn (DESIGN 3.2 bước 3) → giỏ chỉ hiện tạm tính.
    promotions: s.orderType === 'table' ? [] : cat?.promotions ?? [],
    // Tích điểm / mốc thưởng chỉ áp ở đơn quầy lúc thu tiền; bàn / đơn hẹn áp lúc thanh toán sau.
    customer:
      s.customer && quick
        ? {
            // OFF-01: mất mạng thì không đổi điểm.
            available_points: s.online ? s.customer.available_points : 0,
            visits: s.customer.visits,
          }
        : null,
    milestoneGiftPrice: quick ? milestoneGiftPriceOf(cat) : null,
    ...pricingHelpers(cat, s.orderType === 'delivery' ? s.source : null),
  };
}

/** Tổng tiền giỏ hàng — hàm thuần, dùng chung với server (BTECH-04). */
export function cartTotals(s: CartPick & Pick<PosState, 'lines'>): OrderTotals {
  return computeTotals(cartLines(s), pricingContext(s));
}

// ---------------------------------------------------------------- Tồn kho → trạng thái món
export function unitState(unit: MenuUnit, item: MenuItem, stock: FinishedProduct[]): { sellable: boolean; low: FinishedProduct | null } {
  if (!item.available) return { sellable: false, low: null };
  let low: FinishedProduct | null = null;
  for (const x of unit.stock) {
    const p = stock.find((s) => s.id === x.product_id);
    if (!p || p.off || p.qty <= 0) return { sellable: false, low: null };
    if (p.qty <= p.low) low = p;
  }
  return { sellable: true, low };
}

export function hasPerm(key: string): 'yes' | 'ask' | 'no' {
  const s = usePos.getState().session;
  if (!s) return 'no';
  if (s.staff.base === 'owner') return 'yes';
  const v = s.permissions[key];
  if (v === true || v === 'yes') return 'yes';
  if (v === 'ask') return 'ask';
  return 'no';
}
