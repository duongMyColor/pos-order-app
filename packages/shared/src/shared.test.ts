import { describe, expect, it } from 'vitest';
import {
  businessDate,
  businessWeekday,
  changeDue,
  checkPerm,
  computeTotals,
  crc16,
  defaultMatrix,
  foldVietnamese,
  formatMoney,
  formatVnd,
  formatWeight,
  isWeakPin,
  matchesSearch,
  quickCashOptions,
  roasterMatrix,
  sameLineKey,
  uuidv7,
  buildVietQr,
  type CartLine,
  type PricingContext,
  type Promotion,
} from './index';

const line = (over: Partial<CartLine> = {}): CartLine => ({
  id: 'l1',
  item_id: 'vitquay',
  unit_id: 'vit-half',
  item_name: 'Vịt quay',
  unit_name: '1/2 con',
  qty: 1,
  unit_price: 330_000,
  options: [],
  note: '',
  ...over,
});

// 14:00 giờ VN ngày 12/12/2026 = 07:00 UTC
const AT = Date.UTC(2026, 11, 12, 7, 0, 0);
const ctx = (over: Partial<PricingContext> = {}): PricingContext => ({
  at: AT,
  channel: 'counter',
  promotions: [],
  customer: null,
  milestoneGiftPrice: null,
  ...over,
});
const promo = (over: Partial<Promotion> = {}): Promotion => ({
  id: 'p1',
  name: 'Flash sale chiều',
  type: 'pct',
  value: 150,
  max_discount: null,
  min_order: 0,
  hours: null,
  start_date: null,
  end_date: null,
  channels: null,
  buy: null,
  gift: null,
  combo: null,
  weekdays: null,
  usage_limit: null,
  per_customer: null,
  used: 0,
  active: true,
  ...over,
});

describe('computeTotals', () => {
  it('tạm tính gồm giá tùy chọn × số lượng', () => {
    const t = computeTotals(
      [line({ qty: 2, unit_price: 5_000, options: [{ id: 'o', name: 'Thêm trứng', extra_price: 5_000 }] })],
      ctx(),
    );
    expect(t.subtotal).toBe(20_000);
    expect(t.total).toBe(20_000);
    expect(t.points_earned).toBe(0); // không có khách → không tích điểm
  });

  it('ví dụ hóa đơn trong promotions.md: KM −15% rồi điểm −10.000', () => {
    const lines = [
      line({ unit_price: 165_000 }),
      line({ id: 'l2', item_id: 'com', unit_price: 8_000 }),
      line({ id: 'l3', item_id: 'nuoc', unit_price: 15_000 }),
    ];
    const t = computeTotals(lines, ctx({ promotions: [promo()], customer: { available_points: 568, visits: 11 } }));
    expect(t.subtotal).toBe(188_000);
    expect(t.discount?.amount).toBe(28_200);
    expect(t.points_used).toBe(100); // mỗi đơn chỉ 100 điểm dù có 568
    expect(t.points_discount).toBe(10_000);
    expect(t.total).toBe(149_800);
    expect(t.points_earned).toBe(14); // tính trên số tiền thực trả
  });

  it('chọn KM có lợi nhất, không cộng dồn', () => {
    const t = computeTotals(
      [line({ unit_price: 300_000 })],
      ctx({ promotions: [promo({ id: 'a', value: 100 }), promo({ id: 'b', type: 'amt', value: 50_000, name: 'Giảm 50k' })] }),
    );
    expect(t.discount?.ref).toBe('b');
    expect(t.total).toBe(250_000);
  });

  it('KM có điều kiện: đơn tối thiểu, khung giờ, ngày, kênh, giảm tối đa', () => {
    const lines = [line({ unit_price: 100_000 })];
    expect(computeTotals(lines, ctx({ promotions: [promo({ min_order: 200_000 })] })).discount).toBeNull();
    expect(computeTotals(lines, ctx({ promotions: [promo({ hours: [16, 18] })] })).discount).toBeNull();
    expect(computeTotals(lines, ctx({ promotions: [promo({ hours: [14, 16] })] })).discount?.amount).toBe(15_000);
    expect(computeTotals(lines, ctx({ promotions: [promo({ end_date: '2026-12-11' })] })).discount).toBeNull();
    expect(computeTotals(lines, ctx({ promotions: [promo({ channels: ['delivery'] })] })).discount).toBeNull();
    expect(computeTotals(lines, ctx({ promotions: [promo({ max_discount: 5_000 })] })).discount?.amount).toBe(5_000);
    expect(computeTotals(lines, ctx({ promotions: [promo({ active: false })] })).discount).toBeNull();
  });

  it('mốc thưởng lần 5 giảm 10%, so với KM để chọn cái lợi hơn', () => {
    const lines = [line({ unit_price: 200_000 })];
    const t = computeTotals(lines, ctx({ customer: { available_points: 0, visits: 4 }, promotions: [promo({ value: 50 })] }));
    expect(t.discount?.kind).toBe('milestone');
    expect(t.discount?.amount).toBe(20_000);
  });

  it('mốc lần 20 chỉ áp khi chủ đã cấu hình món tặng', () => {
    const lines = [line({ unit_price: 200_000 })];
    expect(computeTotals(lines, ctx({ customer: { available_points: 0, visits: 19 } })).discount).toBeNull();
    const t = computeTotals(lines, ctx({ customer: { available_points: 0, visits: 19 }, milestoneGiftPrice: 45_000 }));
    expect(t.discount?.amount).toBe(45_000);
  });

  it('điểm: chưa đủ 100 thì không trừ; giảm không vượt phần còn lại', () => {
    expect(computeTotals([line({ unit_price: 50_000 })], ctx({ customer: { available_points: 99, visits: 1 } })).points_used).toBe(0);
    const t = computeTotals([line({ unit_price: 5_000 })], ctx({ customer: { available_points: 300, visits: 1 } }));
    expect(t.points_used).toBe(100);
    expect(t.points_discount).toBe(5_000);
    expect(t.total).toBe(0);
  });
});

describe('thanh toán tiền mặt', () => {
  it('tiền thừa và khóa khi thiếu', () => {
    expect(changeDue(310_000, 500_000)).toBe(190_000);
    expect(changeDue(310_000, 300_000)).toBeNull();
  });
  it('gợi ý mệnh giá', () => {
    expect(quickCashOptions(194_400)).toEqual([194_400, 200_000, 500_000]);
  });
});

describe('gộp dòng giỏ hàng', () => {
  it('cùng món/đơn vị/tùy chọn/ghi chú thì cùng khóa', () => {
    const a = { item_id: 'v', unit_id: 'u', note: ' chặt nhỏ', options: [{ id: 'b', name: '', extra_price: 0 }, { id: 'a', name: '', extra_price: 0 }] };
    const b = { ...a, note: 'chặt nhỏ', options: [...a.options].reverse() };
    expect(sameLineKey(a)).toBe(sameLineKey(b));
    expect(sameLineKey({ ...a, note: 'khác' })).not.toBe(sameLineKey(a));
  });
});

describe('định dạng & tìm kiếm', () => {
  it('tiền, khối lượng', () => {
    expect(formatMoney(165_000)).toBe('165.000');
    expect(formatVnd(194_400)).toBe('194.400₫');
    expect(formatWeight(3_500)).toBe('3,5 kg');
    expect(formatWeight(300)).toBe('300 g');
  });
  it('bỏ dấu', () => {
    expect(foldVietnamese('Cơm vịt Đặc biệt')).toBe('com vit dac biet');
    expect(matchesSearch('Cơm vịt quay', 'com vit')).toBe(true);
    expect(matchesSearch('Cơm gà quay', 'vit')).toBe(false);
  });
  it('ngày kinh doanh theo giờ VN', () => {
    expect(businessDate(Date.UTC(2026, 11, 12, 16, 59))).toBe('2026-12-12');
    expect(businessDate(Date.UTC(2026, 11, 12, 17, 0))).toBe('2026-12-13');
  });
});

describe('PIN & quyền', () => {
  it('PIN dễ đoán', () => {
    expect(isWeakPin('11111')).toBe(true);
    expect(isWeakPin('12345')).toBe(true);
    expect(isWeakPin('54321')).toBe(true);
    expect(isWeakPin('90123')).toBe(true);
    expect(isWeakPin('48213')).toBe(false);
  });
  it('ma trận mặc định', () => {
    const staff = defaultMatrix('staff');
    expect(checkPerm(staff, 'pos.sell', 'staff')).toBe('yes');
    expect(checkPerm(staff, 'pos.soldOut', 'staff')).toBe('no');
    expect(checkPerm(staff, 'pos.voidBill', 'staff')).toBe('ask');
    expect(checkPerm(staff, 'cash.close', 'staff')).toBe('ask');
    expect(checkPerm(defaultMatrix('manager'), 'menu.price', 'manager')).toBe('no');
    expect(checkPerm({}, 'menu.price', 'owner')).toBe('yes');
    const roaster = roasterMatrix();
    expect(checkPerm(roaster, 'stock.in', 'staff')).toBe('yes');
    expect(checkPerm(roaster, 'pos.sell', 'staff')).toBe('no');
  });
});

describe('id & VietQR', () => {
  it('uuidv7 đúng định dạng và tăng theo thời gian', () => {
    const a = uuidv7(1_000);
    const b = uuidv7(2_000);
    expect(a).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
    expect(a < b).toBe(true);
  });
  it('CRC16-CCITT-FALSE chuẩn', () => {
    expect(crc16('123456789')).toBe('29B1');
  });
  it('chuỗi VietQR có số tiền và nội dung', () => {
    const qr = buildVietQr({ bankBin: '970436', accountNo: '0011001234567', amount: 194_400, content: 'QQ1A2B3C4D' });
    expect(qr.startsWith('000201010212')).toBe(true);
    expect(qr).toContain('5406194400');
    expect(qr).toContain('QQ1A2B3C4D');
    expect(qr.slice(-4)).toBe(crc16(qr.slice(0, -4)));
  });
});

describe('KM mở rộng (promotions.md)', () => {
  const units: Record<string, { price: number; item_id: string; item_name: string; unit_name: string }> = {
    vit_nua: { price: 330_000, item_id: 'vit', item_name: 'Vịt quay', unit_name: 'Nửa con' },
    com: { price: 45_000, item_id: 'comvit', item_name: 'Cơm vịt', unit_name: 'Phần' },
    nuoc: { price: 15_000, item_id: 'nuoc', item_name: 'Nước ngọt', unit_name: 'Lon' },
  };
  const helpers = {
    unitPrice: (u: string) => units[u]?.price,
    unitInfo: (u: string) => (units[u] ? { item_id: units[u]!.item_id, item_name: units[u]!.item_name, unit_name: units[u]!.unit_name } : undefined),
  };
  const line = (unit_id: string, qty: number): CartLine => ({
    id: unit_id, item_id: units[unit_id]!.item_id, unit_id, item_name: units[unit_id]!.item_name, unit_name: units[unit_id]!.unit_name,
    qty, unit_price: units[unit_id]!.price, options: [], note: '',
  });

  it('tặng món: mua nửa con vịt tặng 1 cơm → dòng tặng 0₫, không giảm tiền', () => {
    const p = promo({ type: 'gift', value: 0, buy: [{ unit_id: 'vit_nua', qty: 1 }], gift: [{ unit_id: 'com', qty: 1 }] });
    const t = computeTotals([line('vit_nua', 2)], ctx({ promotions: [p], ...helpers }));
    expect(t.discount?.gift_lines).toEqual([{ unit_id: 'com', item_id: 'comvit', item_name: 'Cơm vịt', unit_name: 'Phần', qty: 2 }]);
    expect(t.discount?.amount).toBe(0);
    expect(t.total).toBe(660_000);
  });

  it('combo: nửa vịt + cơm + nước = 370.000 → giảm 20.000 mỗi bộ', () => {
    const p = promo({ type: 'combo', value: 370_000, combo: [{ unit_id: 'vit_nua', qty: 1 }, { unit_id: 'com', qty: 1 }, { unit_id: 'nuoc', qty: 1 }] });
    const t = computeTotals([line('vit_nua', 1), line('com', 2), line('nuoc', 1)], ctx({ promotions: [p], ...helpers }));
    expect(t.discount?.amount).toBe(20_000);
  });

  it('chọn KM có lợi nhất giữa giảm tiền và tặng món, không cộng dồn', () => {
    const gift = promo({ id: 'g', type: 'gift', value: 0, buy: [{ unit_id: 'vit_nua', qty: 1 }], gift: [{ unit_id: 'com', qty: 1 }] });
    const amt = promo({ id: 'a', type: 'amt', value: 30_000 });
    const t = computeTotals([line('vit_nua', 1)], ctx({ promotions: [amt, gift], ...helpers }));
    expect(t.discount?.ref).toBe('g');
  });

  it('giới hạn lượt: hết lượt / khách đã dùng / ngoài thứ áp dụng → không áp', () => {
    const base = { type: 'amt' as const, value: 10_000 };
    expect(computeTotals([line('nuoc', 1)], ctx({ promotions: [promo({ ...base, usage_limit: 5, used: 5 })] })).discount).toBeNull();
    const per = promo({ ...base, per_customer: 1 });
    expect(computeTotals([line('nuoc', 1)], ctx({ promotions: [per] })).discount).toBeNull();
    expect(
      computeTotals([line('nuoc', 1)], ctx({ promotions: [per], customer: { available_points: 0, visits: 1 }, customerPromoUses: { p1: 1 } })).discount,
    ).toBeNull();
    const wd = businessWeekday(AT);
    expect(computeTotals([line('nuoc', 1)], ctx({ promotions: [promo({ ...base, weekdays: [(wd % 7) + 1] })] })).discount).toBeNull();
    expect(computeTotals([line('nuoc', 1)], ctx({ promotions: [promo({ ...base, weekdays: [wd] })] })).discount?.amount).toBe(10_000);
  });
});
