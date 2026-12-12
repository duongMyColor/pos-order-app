/**
 * Tính tiền đơn hàng — dùng chung POS (hiển thị, bán offline) và server (tính lại để kiểm tra, BTECH-04).
 *
 * Quy tắc (features/payment.md "Giảm giá", promotions.md, customer-loyalty.md):
 * 1. Không giảm tay. Máy tự áp.
 * 2. KM: chọn 1 chương trình có lợi nhất cho khách, không cộng dồn. Mốc thưởng là 1 loại KM.
 * 3. Điểm: áp SAU KM. Đủ 100 điểm → trừ đúng 100 điểm = 10.000₫, mỗi đơn 1 lần,
 *    số tiền giảm tối đa = phần còn lại sau KM.
 * 4. Tích điểm: floor(số tiền khách thực trả / 10.000).
 */
import { MILESTONES, POINTS } from './constants';
import { businessDate, businessHour } from './time';
import type { CartLine, OrderChannel, Promotion, PromoUnitQty } from './types';

export interface PricingContext {
  /** Thời điểm tính (giá/KM có hiệu lực tại lúc này — OFF-06). */
  at: number;
  channel: OrderChannel;
  promotions: Promotion[];
  customer: {
    available_points: number;
    /** Số lần đã mua TRƯỚC đơn này. */
    visits: number;
  } | null;
  /** Giá của món tặng ở mốc lần 20 (null = chủ chưa cấu hình → không áp). */
  milestoneGiftPrice: number | null;
  /** Giá đơn vị theo kênh hiện tại — dùng tính giá trị món tặng / combo. */
  unitPrice?: (unitId: string) => number | undefined;
  /** Tên món + đơn vị — dùng dựng dòng món tặng. */
  unitInfo?: (unitId: string) => { item_id: string; item_name: string; unit_name: string } | undefined;
  /** Số lần khách này đã dùng từng KM (giới hạn lượt/khách). */
  customerPromoUses?: Record<string, number>;
}

export interface AppliedDiscount {
  kind: 'promo' | 'milestone';
  /** id KM hoặc `milestone:<lần>`. */
  ref: string;
  label: string;
  /** Số tiền giảm trên hóa đơn (món tặng = 0 vì dòng tặng đã là 0₫). */
  amount: number;
  /** Giá trị cho khách để so "có lợi nhất" (= amount, hoặc giá món tặng). */
  value: number;
  /** Món tặng thêm vào đơn với giá 0₫ (promotions.md loại 3). */
  gift_lines?: Array<{ unit_id: string; item_id: string; item_name: string; unit_name: string; qty: number }>;
}

export interface OrderTotals {
  subtotal: number;
  discount: AppliedDiscount | null;
  points_used: number;
  points_discount: number;
  total: number;
  points_earned: number;
}

export function lineAmount(line: Pick<CartLine, 'qty' | 'unit_price' | 'options'>): number {
  const extra = line.options.reduce((sum, o) => sum + o.extra_price, 0);
  return (line.unit_price + extra) * line.qty;
}

export function subtotalOf(lines: CartLine[]): number {
  return lines.reduce((sum, l) => sum + lineAmount(l), 0);
}

/** Thứ trong tuần theo giờ VN: Thứ 2 = 1 … Chủ nhật = 7. */
export function businessWeekday(at: number): number {
  const d = new Date(`${businessDate(at)}T00:00:00Z`).getUTCDay();
  return d === 0 ? 7 : d;
}

/** KM còn hiệu lực về thời gian, kênh, lượt dùng (chưa xét giá trị đơn). */
export function promotionEligible(p: Promotion, subtotal: number, at: number, channel: OrderChannel, customerUses?: number): boolean {
  if (!p.active || subtotal <= 0 || subtotal < p.min_order) return false;
  const day = businessDate(at);
  if (p.start_date && day < p.start_date) return false;
  if (p.end_date && day > p.end_date) return false;
  if (p.hours) {
    const h = businessHour(at);
    if (h < p.hours[0] || h >= p.hours[1]) return false;
  }
  if (p.weekdays && p.weekdays.length && !p.weekdays.includes(businessWeekday(at))) return false;
  if (p.channels && !p.channels.includes(channel)) return false;
  if (p.usage_limit != null && p.used >= p.usage_limit) return false;
  if (p.per_customer != null && customerUses != null && customerUses >= p.per_customer) return false;
  return true;
}

/** Số bộ thỏa điều kiện `need` trong giỏ (theo đơn vị bán, không tính dòng tặng). */
function setsInCart(lines: CartLine[], need: PromoUnitQty[]): number {
  if (!need.length) return 0;
  let sets = Infinity;
  for (const n of need) {
    const have = lines.filter((l) => l.unit_id === n.unit_id && l.unit_price > 0).reduce((a, l) => a + l.qty, 0);
    sets = Math.min(sets, Math.floor(have / Math.max(1, n.qty)));
  }
  return sets === Infinity ? 0 : sets;
}

/** Số tiền 1 KM giảm % / tiền cho đơn có tạm tính `subtotal`; 0 nếu không đủ điều kiện. */
export function promotionDiscount(p: Promotion, subtotal: number, at: number, channel: OrderChannel, customerUses?: number): number {
  if (p.type !== 'pct' && p.type !== 'amt') return 0;
  if (!promotionEligible(p, subtotal, at, channel, customerUses)) return 0;
  let amount = p.type === 'pct' ? Math.floor((subtotal * p.value) / 1000) : p.value;
  if (p.type === 'pct' && p.max_discount != null) amount = Math.min(amount, p.max_discount);
  return Math.max(0, Math.min(amount, subtotal));
}

/** Ứng viên giảm giá từ 1 KM bất kỳ loại (null nếu không áp được). */
export function promotionCandidate(p: Promotion, lines: CartLine[], subtotal: number, ctx: PricingContext): AppliedDiscount | null {
  const uses = ctx.customerPromoUses?.[p.id] ?? (ctx.customer ? 0 : undefined);
  if (p.per_customer != null && !ctx.customer) return null; // giới hạn lượt/khách cần SĐT
  if (p.type === 'pct' || p.type === 'amt') {
    const amount = promotionDiscount(p, subtotal, ctx.at, ctx.channel, uses);
    return amount > 0 ? { kind: 'promo', ref: p.id, label: `KM: ${p.name}`, amount, value: amount } : null;
  }
  if (!promotionEligible(p, subtotal, ctx.at, ctx.channel, uses) || !ctx.unitPrice) return null;
  if (p.type === 'combo') {
    const parts = p.combo ?? [];
    const k = setsInCart(lines, parts);
    if (!k) return null;
    const full = parts.reduce((a, x) => a + (ctx.unitPrice!(x.unit_id) ?? 0) * x.qty, 0);
    const amount = Math.min(subtotal, Math.max(0, (full - p.value) * k));
    return amount > 0 ? { kind: 'promo', ref: p.id, label: `Combo: ${p.name}`, amount, value: amount } : null;
  }
  // gift
  const k = setsInCart(lines, p.buy ?? []);
  if (!k || !p.gift?.length || !ctx.unitInfo) return null;
  const gift_lines: NonNullable<AppliedDiscount['gift_lines']> = [];
  let value = 0;
  for (const g of p.gift) {
    const info = ctx.unitInfo(g.unit_id);
    const price = ctx.unitPrice(g.unit_id);
    if (!info || price == null) return null;
    gift_lines.push({ unit_id: g.unit_id, item_id: info.item_id, item_name: info.item_name, unit_name: info.unit_name, qty: g.qty * k });
    value += price * g.qty * k;
  }
  return value > 0 ? { kind: 'promo', ref: p.id, label: `KM: ${p.name} (tặng món)`, amount: 0, value, gift_lines } : null;
}

function milestoneCandidate(ctx: PricingContext, subtotal: number): AppliedDiscount | null {
  if (!ctx.customer) return null;
  const visit = ctx.customer.visits + 1;
  const m = MILESTONES.find((x) => x.visit === visit);
  if (!m) return null;
  if (m.kind === 'pct') {
    return {
      kind: 'milestone',
      ref: `milestone:${visit}`,
      label: `Lần mua thứ ${visit}: giảm ${m.permille / 10}%`,
      amount: Math.min(subtotal, Math.floor((subtotal * m.permille) / 1000)),
      value: Math.min(subtotal, Math.floor((subtotal * m.permille) / 1000)),
    };
  }
  if (ctx.milestoneGiftPrice == null) return null;
  return {
    kind: 'milestone',
    ref: `milestone:${visit}`,
    label: `Lần mua thứ ${visit}: tặng 1 phần cơm`,
    amount: Math.min(subtotal, ctx.milestoneGiftPrice),
    value: Math.min(subtotal, ctx.milestoneGiftPrice),
  };
}

/** Chọn KM có lợi nhất (không cộng dồn). Bằng nhau thì ưu tiên mốc thưởng, rồi theo thứ tự danh sách (ổn định). */
export function bestDiscount(ctx: PricingContext, subtotal: number, lines: CartLine[] = []): AppliedDiscount | null {
  let best: AppliedDiscount | null = milestoneCandidate(ctx, subtotal);
  for (const p of ctx.promotions) {
    const cand = promotionCandidate(p, lines, subtotal, ctx);
    if (cand && cand.value > 0 && (!best || cand.value > best.value)) best = cand;
  }
  return best && best.value > 0 ? best : null;
}

export function computeTotals(lines: CartLine[], ctx: PricingContext): OrderTotals {
  // Dòng tặng (giá 0) do máy thêm không tính vào điều kiện KM.
  const paidLines = lines.filter((l) => l.unit_price > 0 || l.options.length > 0);
  const subtotal = subtotalOf(paidLines);
  const discount = bestDiscount(ctx, subtotal, paidLines);
  const afterPromo = subtotal - (discount?.amount ?? 0);

  let points_used = 0;
  let points_discount = 0;
  if (ctx.customer && ctx.customer.available_points >= POINTS.REDEEM_POINTS && afterPromo > 0) {
    points_used = POINTS.REDEEM_POINTS;
    points_discount = Math.min(POINTS.REDEEM_VALUE, afterPromo);
  }

  const total = afterPromo - points_discount;
  const points_earned = ctx.customer ? Math.floor(total / POINTS.EARN_PER_VND) : 0;
  return { subtotal, discount, points_used, points_discount, total, points_earned };
}

/** Tiền thừa; null nếu khách đưa chưa đủ (payment.md: thiếu thì khóa nút xác nhận). */
export function changeDue(total: number, received: number): number | null {
  return received >= total ? received - total : null;
}

/** Gợi ý mệnh giá nhanh: đúng số, 50k, 100k, 200k, 500k (chỉ các mức ≥ tổng). */
export function quickCashOptions(total: number): number[] {
  const set = new Set<number>([total]);
  for (const note of [50_000, 100_000, 200_000, 500_000]) {
    if (note >= total) set.add(note);
    else set.add(Math.ceil(total / note) * note);
  }
  return [...set].filter((v) => v >= total).sort((a, b) => a - b).slice(0, 5);
}

/** Gộp dòng: cùng món + đơn vị + tùy chọn + ghi chú (pos-order.md "Thêm món" bước 6). */
export function sameLineKey(l: Pick<CartLine, 'item_id' | 'unit_id' | 'options' | 'note'>): string {
  const opts = l.options.map((o) => o.id).sort().join(',');
  return `${l.item_id}|${l.unit_id}|${opts}|${l.note.trim()}`;
}
