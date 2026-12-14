/**
 * Sinh seed/seed-rich.sql — dữ liệu vận hành mẫu ĐẦY ĐỦ từ 01/11/2026 đến hôm nay (14/12/2026)
 * cho mọi màn hình: POS, KDS, Màn khách, Quản lý (Tổng quan, Tiền & Két, Kho, Thịt sống, Nguyên liệu,
 * Sổ sách, Gian lận, Chấm công, Khách hàng, Khuyến mãi, Thiết bị, Chờ duyệt).
 *
 * Chạy SAU seed.sql (cần quán, vai trò, NV, menu). Xóa dữ liệu nghiệp vụ cũ rồi nạp lại.
 * Dùng lại hàm của hệ thống (tính tiền / KM / điểm, mã QR, nội dung in, ngày kinh doanh) để số liệu
 * giữa các màn hình khớp nhau như khi bấm thật trên máy. Dữ liệu mẫu, KHÔNG phải dữ liệu thật.
 *
 * Chạy: npm run db:seed:rich   (sinh file + nạp vào D1 cục bộ)
 */
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  businessDate,
  computeTotals,
  hashPin,
  paymentCode,
  pinLookup,
  randomHex,
  startOfBusinessDay,
  uuidv7,
  type CartLine,
  type OrderChannel,
  type Promotion,
} from '@pos/shared';
import { buildKitchen, buildReceipt, buildShift, buildStockCount, channelLabel, type ReceiptLine } from '../src/services/print';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');

// ================================================================ tiện ích
let seedN = 20261214;
const rnd = () => {
  seedN = (seedN + 0x6d2b79f5) | 0;
  let t = Math.imul(seedN ^ (seedN >>> 15), 1 | seedN);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};
const ri = (a: number, b: number) => a + Math.floor(rnd() * (b - a + 1));
const chance = (p: number) => rnd() < p;
const pick = <T>(a: readonly T[]): T => a[Math.floor(rnd() * a.length)]!;
function wpick<T>(a: ReadonlyArray<readonly [T, number]>): T {
  const sum = a.reduce((x, [, w]) => x + w, 0);
  let r = rnd() * sum;
  for (const [v, w] of a) if ((r -= w) < 0) return v;
  return a[a.length - 1]![0];
}
const MIN = 60_000;
const DAY_MS = 86_400_000;
const T = (day: string, h: number, m = 0, s = 0) => startOfBusinessDay(day) + ((h * 60 + m) * 60 + s) * 1000;
const addDays = (d: string, n: number) => new Date(Date.parse(`${d}T00:00:00Z`) + n * DAY_MS).toISOString().slice(0, 10);
const weekday = (d: string) => {
  const x = new Date(`${d}T00:00:00Z`).getUTCDay();
  return x === 0 ? 7 : x; // Thứ 2 = 1 … CN = 7
};
const round1k = (v: number) => Math.round(v / 1000) * 1000;
const fmtK = (v: number) => v.toLocaleString('vi-VN');

function readPepper(): string {
  for (const f of ['.dev.vars', '.dev.vars.example']) {
    const p = join(root, f);
    if (!existsSync(p)) continue;
    const m = readFileSync(p, 'utf8').match(/^PIN_PEPPER=(.*)$/m);
    if (m) return m[1]!.trim().replace(/^"|"$/g, '');
  }
  throw new Error('Thiếu PIN_PEPPER trong .dev.vars');
}

// ================================================================ xuất SQL (gộp nhiều dòng / INSERT)
const q = (v: unknown): string =>
  v === null || v === undefined ? 'NULL' : typeof v === 'number' ? String(Math.round(v)) : typeof v === 'boolean' ? (v ? '1' : '0') : `'${String(v).replace(/'/g, "''")}'`;
const groups = new Map<string, { table: string; cols: string[]; rows: string[] }>();
const groupOrder: string[] = [];
function ins(table: string, row: Record<string, unknown>) {
  const cols = Object.keys(row);
  const key = `${table}|${cols.join(',')}`;
  let g = groups.get(key);
  if (!g) {
    g = { table, cols, rows: [] };
    groups.set(key, g);
    groupOrder.push(key);
  }
  g.rows.push(`(${cols.map((c) => q(row[c])).join(', ')})`);
}
const stamp = (at: number) => ({ created_at: at, updated_at: at });

// ================================================================ hằng số quán
const S = '01938a00-0000-7000-8000-000000000001';
const FROM = '2026-11-01';
const TODAY = '2026-12-14';
const LOCKED_UNTIL = '2026-12-12';
const NOW = T(TODAY, 22, 0);
const STORE = { name: 'Quán Quay (mẫu)', address: '123 Đường Mẫu, Quận 1', phone: '0900000000' };

const ST = {
  owner: '01938a00-0000-7000-8000-0000000000a1',
  lan: '01938a00-0000-7000-8000-0000000000a2',
  ha: '01938a00-0000-7000-8000-0000000000a3',
  tung: '01938a00-0000-7000-8000-0000000000a4',
  binh: '01938a00-0000-7000-8000-0000000000a5',
  mai: '01938a00-0000-7000-8000-0000000000a6',
  phuc: '01938a00-0000-7000-8000-0000000000a7',
  tuan: '01938a00-0000-7000-8000-0000000000a8',
} as const;
const NAME: Record<string, string> = {
  [ST.owner]: 'Chủ quán',
  [ST.lan]: 'Lan (QL)',
  [ST.ha]: 'Hà',
  [ST.tung]: 'Tùng (quay)',
  [ST.binh]: 'Bình (chặt)',
  [ST.mai]: 'Mai',
  [ST.phuc]: 'Phúc (chặt)',
  [ST.tuan]: 'Tuấn',
};
const who = (id: string) => ({ id, name: NAME[id]! });

// Thiết bị (Quản lý › Thiết bị). Token giả — thiết bị mẫu chỉ để xem danh sách, máy thật phải ghép lại.
const DEV = {
  manage: `web-manage-${S}`,
  pos: uuidv7(T(FROM, 6, 0)),
  display: uuidv7(T(FROM, 6, 1)),
  printer: uuidv7(T(FROM, 6, 2)),
  pos2: uuidv7(T('2026-12-11', 9, 40)),
};

// ================================================================ menu (khớp seed.sql / gen-seed.ts)
type Unit = { id: string; item: string; itemName: string; name: string; price: number; grab: number; station: string | null; stock: Array<{ product_id: string; grams: number }> };
const U: Record<string, Unit> = {};
const addItem = (item: string, itemName: string, station: string | null, units: Array<[string, string, number, number, Array<[string, number]>]>) => {
  for (const [id, name, price, grab, stock] of units) U[id] = { id, item, itemName, name, price, grab, station, stock: stock.map(([product_id, grams]) => ({ product_id, grams })) };
};
addItem('vitquay', 'Vịt quay', 'chat', [
  ['vitquay-con', 'Nguyên con', 650000, 720000, [['vitquay', 2200]]],
  ['vitquay-nua', '1/2 con', 330000, 365000, [['vitquay', 1100]]],
  ['vitquay-tu', '1/4 con', 170000, 190000, [['vitquay', 550]]],
  ['vitquay-100g', '100g', 65000, 72000, [['vitquay', 100]]],
]);
addItem('gaquay', 'Gà quay', 'chat', [
  ['gaquay-con', 'Nguyên con', 350000, 390000, [['gaquay', 1400]]],
  ['gaquay-nua', '1/2 con', 180000, 200000, [['gaquay', 700]]],
  ['gaquay-100g', '100g', 55000, 60000, [['gaquay', 100]]],
]);
addItem('heoquay', 'Heo quay', 'chat', [
  ['heoquay-100g', '100g', 55000, 60000, [['heoquay', 100]]],
  ['heoquay-500g', '500g', 270000, 300000, [['heoquay', 500]]],
]);
addItem('suonquay', 'Sườn quay', 'chat', [['suonquay-100g', '100g', 65000, 72000, [['suon', 100]]]]);
addItem('comvit', 'Cơm vịt quay', 'nau', [['comvit-phan', 'Phần', 45000, 55000, [['vitquay', 150]]]]);
addItem('comga', 'Cơm gà quay', 'nau', [['comga-phan', 'Phần', 40000, 50000, [['gaquay', 120]]]]);
addItem('comheo', 'Cơm heo quay', 'nau', [['comheo-phan', 'Phần', 40000, 50000, [['heoquay', 120]]]]);
addItem('comthapcam', 'Cơm thập cẩm (vịt+heo)', 'nau', [['comthapcam-phan', 'Phần', 50000, 60000, [['vitquay', 80], ['heoquay', 80]]]]);
addItem('bunvit', 'Bún vịt quay', 'nau', [['bunvit-phan', 'Phần', 45000, 55000, [['vitquay', 150]]]]);
addItem('rausong', 'Rau sống', 'chat', [['rausong-phan', 'Phần', 10000, 15000, []]]);
addItem('comthem', 'Cơm thêm', 'nau', [['comthem-phan', 'Phần', 5000, 8000, []]]);
addItem('nuocchamthem', 'Nước chấm thêm', 'nau', [['nuocchamthem-phan', 'Phần', 5000, 5000, []]]);
addItem('caphe', 'Cà phê', 'nau', [['caphe-ly', 'Ly', 15000, 20000, []]]);
addItem('trada', 'Trà đá', 'nau', [['trada-ly', 'Ly', 5000, 8000, []]]);
addItem('nuocngot', 'Nước ngọt', null, [['nuocngot-lon', 'Lon', 15000, 18000, []]]);
addItem('bia', 'Bia', null, [['bia-lon', 'Lon', 20000, 25000, []]]);
const STATIONS = [
  { id: 'chat', name: 'Chặt/Đóng gói' },
  { id: 'nau', name: 'Nấu cơm/bún' },
];
const OPT: Record<string, { name: string; extra: number }> = {
  mamgung: { name: 'Mắm gừng', extra: 0 },
  mamtoi: { name: 'Mắm tỏi', extra: 0 },
  tuongden: { name: 'Tương đen', extra: 0 },
  themthit: { name: 'Thêm thịt', extra: 15000 },
  themtrung: { name: 'Thêm trứng', extra: 5000 },
  themrau: { name: 'Rau sống', extra: 10000 },
};
const PRODUCTS = [
  { id: 'vitquay', name: 'Vịt quay', per_con: 2200 as number | null, low: 3000, unitCost: 95000 },
  { id: 'gaquay', name: 'Gà quay', per_con: 1400 as number | null, low: 2000, unitCost: 93000 },
  { id: 'heoquay', name: 'Heo quay', per_con: null as number | null, low: 2000, unitCost: 160000 },
  { id: 'suon', name: 'Sườn quay', per_con: null as number | null, low: 1000, unitCost: 170000 },
];
const RAW = [
  { id: 'vitquay', name: 'Vịt sống', per_con: 2200, price: 210000, supplier: 'Trại vịt Út Mười' },
  { id: 'gaquay', name: 'Gà sống', per_con: 1400, price: 130000, supplier: 'Trại gà Bảy Hiền' },
];

type Line = CartLine & { station_id: string | null; stock: Array<{ product_id: string; grams: number }>; created_at: number; status: string; void_reason: string | null; deducted: boolean; gift?: boolean };
function mkLine(unitId: string, qty: number, opts: string[], note: string, source: string | null, at: number): Line {
  const u = U[unitId]!;
  return {
    id: uuidv7(at),
    item_id: u.item,
    unit_id: u.id,
    item_name: u.itemName,
    unit_name: u.name,
    qty,
    unit_price: source === 'GrabFood' ? u.grab : u.price,
    options: opts.map((o) => ({ id: o, name: OPT[o]!.name, extra_price: OPT[o]!.extra })),
    note,
    station_id: u.station,
    stock: u.stock,
    created_at: at,
    status: 'served',
    void_reason: null,
    deducted: false,
  };
}

// ================================================================ khuyến mãi (promotions.md)
type Promo = Promotion & { created_by: string; created_at: number };
const PROMOS: Promo[] = [
  { id: 'km-khaitruong', name: 'Khai trương giảm 15%', type: 'pct', value: 150, max_discount: 50000, buy: null, gift: null, combo: null, min_order: 100000, hours: null, weekdays: null, start_date: '2026-11-01', end_date: '2026-11-07', channels: ['counter', 'dine_in', 'table'], usage_limit: null, per_customer: null, used: 0, active: true, created_by: ST.owner, created_at: T('2026-10-30', 20, 0) },
  { id: 'km-giovang', name: 'Giờ vàng chiều', type: 'pct', value: 100, max_discount: 30000, buy: null, gift: null, combo: null, min_order: 150000, hours: [14, 16], weekdays: null, start_date: '2026-11-10', end_date: null, channels: ['counter', 'dine_in', 'table'], usage_limit: null, per_customer: null, used: 0, active: true, created_by: ST.owner, created_at: T('2026-11-09', 21, 0) },
  { id: 'km-cuoituan', name: 'Cuối tuần giảm 20K', type: 'amt', value: 20000, max_discount: null, buy: null, gift: null, combo: null, min_order: 300000, hours: null, weekdays: [6, 7], start_date: '2026-11-14', end_date: null, channels: ['counter', 'dine_in', 'table'], usage_limit: null, per_customer: null, used: 0, active: true, created_by: ST.owner, created_at: T('2026-11-13', 21, 0) },
  { id: 'km-tangtra', name: 'Ăn tại quán 2 cơm vịt tặng trà đá', type: 'gift', value: 0, max_discount: null, buy: [{ unit_id: 'comvit-phan', qty: 2 }], gift: [{ unit_id: 'trada-ly', qty: 1 }], combo: null, min_order: 0, hours: null, weekdays: null, start_date: '2026-11-20', end_date: null, channels: ['dine_in', 'table'], usage_limit: 300, per_customer: null, used: 0, active: true, created_by: ST.owner, created_at: T('2026-11-19', 21, 0) },
  { id: 'km-thu2', name: 'Thứ 2 vui vẻ giảm 5%', type: 'pct', value: 50, max_discount: 20000, buy: null, gift: null, combo: null, min_order: 100000, hours: null, weekdays: [1], start_date: '2026-11-16', end_date: null, channels: null, usage_limit: null, per_customer: null, used: 0, active: false, created_by: ST.owner, created_at: T('2026-11-15', 21, 0) },
  { id: 'km-giangsinh', name: 'Giáng sinh giảm 10%', type: 'pct', value: 100, max_discount: 40000, buy: null, gift: null, combo: null, min_order: 200000, hours: null, weekdays: null, start_date: '2026-12-20', end_date: '2026-12-31', channels: ['counter', 'dine_in', 'table', 'preorder'], usage_limit: 200, per_customer: 2, used: 0, active: true, created_by: ST.owner, created_at: T('2026-12-12', 21, 30) },
];
const priceHelpers = (source: string | null) => ({
  unitPrice: (id: string) => (U[id] ? (source === 'GrabFood' ? U[id]!.grab : U[id]!.price) : undefined),
  unitInfo: (id: string) => (U[id] ? { item_id: U[id]!.item, item_name: U[id]!.itemName, unit_name: U[id]!.name } : undefined),
});
const MILESTONE_GIFT_PRICE = 45000; // stores.milestone_gift_item_id = comvit (giá phần mặc định)

// ================================================================ khách hàng
type Cust = { id: string; phone: string; name: string | null; birthday: string | null; zalo: string | null; total_points: number; used_points: number; visits: number; spent: number; last_visit: number | null; created_at: number; weight: number; seen: boolean };
const LAST = ['Nguyễn', 'Trần', 'Lê', 'Phạm', 'Hoàng', 'Võ', 'Đặng', 'Bùi', 'Đỗ', 'Huỳnh', 'Ngô', 'Dương'];
const FIRST = ['Minh', 'Hương', 'Tuấn', 'Lan Anh', 'Hoà', 'Phương', 'Khoa', 'Ngọc', 'Thảo', 'Dũng', 'Vy', 'Long', 'Trang', 'Sơn', 'Mai Anh', 'Quân', 'Hạnh', 'Bảo', 'Linh', 'Tâm'];
const STAFF_PHONES = new Set(['0911111111', '0922222222', '0933333333', '0944444444', '0955555555']);
const custs: Cust[] = [];
{
  const used = new Set<string>();
  for (let i = 0; i < 42; i++) {
    let phone = '';
    do phone = `09${pick(['0', '1', '3', '6', '7', '8'])}${String(ri(1000000, 9999999))}`;
    while (used.has(phone) || STAFF_PHONES.has(phone));
    used.add(phone);
    const regular = i < 14;
    const old = i < 30; // khách đã có từ trước 01/11
    const visits = old ? (regular ? ri(6, 18) : ri(1, 5)) : 0;
    const spent = visits * ri(150, 320) * 1000;
    const total = Math.floor(spent / 10000);
    const usedPts = Math.min(total, Math.floor(visits / 4) * 100);
    custs.push({
      id: uuidv7(T('2026-09-01', 8, i)),
      phone,
      name: chance(0.75) ? `${chance(0.5) ? 'Anh' : 'Chị'} ${pick(FIRST)}` : null,
      birthday: chance(0.4) ? `19${ri(70, 99)}-${String(ri(1, 12)).padStart(2, '0')}-${String(ri(1, 28)).padStart(2, '0')}` : null,
      zalo: chance(0.35) ? `zl_${randomHex(6)}` : null,
      total_points: total,
      used_points: usedPts,
      visits,
      spent,
      last_visit: old ? T(addDays(FROM, -ri(1, 25)), ri(10, 19), ri(0, 59)) : null,
      created_at: old ? T(addDays('2026-09-01', ri(0, 50)), 12, ri(0, 59)) : 0,
      weight: regular ? 6 : old ? 2 : 1.5,
      seen: old,
    });
  }
  // 1 khách lâu không quay lại → điểm đã hết hạn (cron cuối ngày, customer-loyalty.md 12 tháng).
  custs.push({ id: uuidv7(T('2025-06-01', 9, 0)), phone: '0978123456', name: 'Chú Sáu', birthday: null, zalo: null, total_points: 240, used_points: 0, visits: 7, spent: 2_400_000, last_visit: T('2025-11-20', 11, 30), created_at: T('2025-06-01', 9, 0), weight: 0, seen: true });
}
const pointLogs: Array<Record<string, unknown>> = [];

// ================================================================ ca, NV, lịch làm
const days: string[] = [];
for (let d = FROM; d <= TODAY; d = addDays(d, 1)) days.push(d);

// Nghỉ phép (attendance.md): P = có phép, KP = không phép, O = ốm.
const LEAVES: Array<{ staff: string; day: string; type: 'P' | 'KP' | 'O'; reason: string; by: string; cancelled?: boolean }> = [
  { staff: ST.ha, day: '2026-11-12', type: 'O', reason: 'Sốt, nghỉ ở nhà', by: ST.lan },
  { staff: ST.mai, day: '2026-11-20', type: 'KP', reason: 'Không báo trước', by: ST.lan },
  { staff: ST.binh, day: '2026-11-25', type: 'P', reason: 'Về quê đám giỗ', by: ST.lan },
  { staff: ST.lan, day: '2026-11-28', type: 'P', reason: 'Nghỉ phép năm', by: ST.owner },
  { staff: ST.ha, day: '2026-12-03', type: 'P', reason: 'Đi khám bệnh định kỳ', by: ST.lan },
  { staff: ST.tung, day: '2026-12-04', type: 'O', reason: 'Cảm cúm', by: ST.lan },
  { staff: ST.tung, day: '2026-12-05', type: 'O', reason: 'Vẫn sốt, tiếp tục nghỉ', by: ST.lan },
  { staff: ST.ha, day: '2026-12-06', type: 'P', reason: 'Dự định nghỉ nhưng hủy', by: ST.lan, cancelled: true },
  { staff: ST.mai, day: '2026-12-09', type: 'P', reason: 'Đi đám cưới bạn', by: ST.lan },
  { staff: ST.ha, day: '2026-12-14', type: 'P', reason: 'Nghỉ phép, đưa con đi tiêm', by: ST.owner },
];
const onLeave = (staff: string, day: string) => LEAVES.some((l) => l.staff === staff && l.day === day && !l.cancelled);
const OFF_DAY: Record<string, number> = { [ST.ha]: 3, [ST.mai]: 2, [ST.lan]: 7, [ST.binh]: 1, [ST.phuc]: 4 };
const works = (staff: string, day: string) => OFF_DAY[staff] !== weekday(day) && !onLeave(staff, day);
const roasterOf = (day: string) => (works(ST.tung, day) ? ST.tung : ST.lan);
const managerOf = (day: string) => (works(ST.lan, day) ? ST.lan : ST.owner);

type Shift = {
  id: string; day: string; part: 's' | 'c'; name: string; cashier: string; opened_by: string; opening: number; opened_at: number; end: number;
  cash_in: number; deposits: number; refunds: number; expenses: number;
};
const shifts = new Map<string, Shift>();
function shiftOf(day: string, at: number): Shift {
  const part = at < T(day, 14, 0) ? 's' : 'c';
  const key = `${day}|${part}`;
  let sh = shifts.get(key);
  if (!sh) {
    const cashier = part === 's'
      ? [ST.ha, ST.lan, ST.mai].find((x) => works(x, day))!
      : [ST.mai, ST.lan, ST.ha].find((x) => works(x, day))!;
    const opened_at = part === 's' ? T(day, 6, 30) + ri(0, 10) * MIN : T(day, 14, 0) + ri(0, 6) * MIN;
    sh = { id: uuidv7(opened_at), day, part, name: part === 's' ? 'Ca sáng' : 'Ca chiều', cashier, opened_by: managerOf(day), opening: 1_000_000, opened_at, end: part === 's' ? T(day, 14, 0) : T(day, 21, 35), cash_in: 0, deposits: 0, refunds: 0, expenses: 0 };
    shifts.set(key, sh);
  }
  return sh;
}

// ================================================================ nhật ký kiểm soát
function audit(type: string, at: number, staffId: string | null, x: { approver?: string | null; device?: string | null; order_id?: string | null; order_code?: string | null; amount?: number | null; reason?: string; data?: unknown } = {}) {
  ins('audit_log', {
    id: uuidv7(at),
    store_id: S,
    business_date: businessDate(at),
    type,
    staff_id: staffId,
    staff_name: staffId ? NAME[staffId] ?? null : null,
    approver_id: x.approver ?? null,
    approver_name: x.approver ? NAME[x.approver] ?? null : null,
    device_id: x.device ?? null,
    order_id: x.order_id ?? null,
    order_code: x.order_code ?? null,
    amount: x.amount ?? null,
    reason: x.reason ?? '',
    data: x.data === undefined ? null : JSON.stringify(x.data),
    ...stamp(at),
  });
}

// ================================================================ đơn hàng
type Pay = { id: string; method: 'cash' | 'qr' | 'app'; amount: number; received: number | null; change: number | null; qr_code: string | null; is_deposit: boolean; is_refund: boolean; points_redeemed: number | null; at: number; day: string; shift: Shift; staff: string; bank_ref?: string | null; qr_unmatched?: boolean };
type Ord = {
  id: string; day: string; at: number; type: 'quick' | 'table' | 'preorder' | 'delivery'; channel: OrderChannel; source: string | null; table_id: string | null;
  cust: Cust | null; customer_name: string | null; phone: string | null; address: string | null; app_code: string | null; pickup_at: number | null;
  deposit: number | null; deposit_method: 'cash' | 'qr' | null; is_dine_in: boolean; status: string; lines: Line[];
  subtotal: number; discount: number; discount_type: string | null; discount_ref: string | null; discount_label: string | null;
  points_used: number; points_discount: number; points_earned: number; total: number; method: string | null; mix: string | null;
  shift: Shift | null; staff: string; device: string; ready_at: number | null; closed_at: number | null; kitchen_at: number | null;
  voided_at: number | null; voided_by: string | null; void_reason: string | null; note: string | null; payAt: number | null;
  app_check: 'ok' | 'missing' | null; app_checked_by: string | null; app_checked_at: number | null;
  pays: Pay[]; code: string; queue_no: number | null; reprints: number;
};
const orders: Ord[] = [];

// Sản phẩm: tồn + bộ đếm "hôm nay" + giá vốn bình quân.
const fp: Record<string, { qty: number; cost: number; sold: number; discard: number; meal: number; shrink: number; sold_out_at: number | null }> = {};
for (const p of PRODUCTS) fp[p.id] = { qty: 0, cost: 0, sold: 0, discard: 0, meal: 0, shrink: 0, sold_out_at: null };
const soldByDay = new Map<string, Record<string, number>>();
const addSold = (day: string, pid: string, g: number) => {
  const m = soldByDay.get(day) ?? Object.fromEntries(PRODUCTS.map((p) => [p.id, 0]));
  m[pid] = (m[pid] ?? 0) + g;
  soldByDay.set(day, m);
};
const rawStock: Record<string, number> = { vitquay: 0, gaquay: 0 };

const sauce = () => (chance(0.7) ? [pick(['mamgung', 'mamgung', 'mamtoi', 'tuongden'])] : []);
const NOTES = ['', '', '', '', '', '', 'Không hành', 'Ít cơm', 'Để riêng nước chấm', 'Nhiều da', 'Chặt nhỏ'];
type Draft = Array<[unit: string, qty: number, opts: string[], note: string]>;
const comBox = (n: number): Draft =>
  Array.from({ length: n }, () => {
    const u = wpick([['comvit-phan', 10], ['comga-phan', 6], ['comheo-phan', 5], ['comthapcam-phan', 5], ['bunvit-phan', 4]] as const);
    const extra = [...sauce(), ...(chance(0.15) ? ['themtrung'] : []), ...(chance(0.08) ? ['themthit'] : [])];
    return [u, 1, extra, pick(NOTES)] as [string, number, string[], string];
  });
function basket(kind: 'take' | 'dine' | 'table' | 'delivery' | 'pre', hour: number): Draft {
  let b: Draft;
  if (kind === 'take') {
    b = wpick<() => Draft>([
      [() => [['vitquay-nua', 1, sauce(), pick(NOTES)]], 14],
      [() => [['vitquay-tu', 1, sauce(), pick(NOTES)]], 12],
      [() => [['vitquay-con', 1, sauce(), '']], 5],
      [() => [['gaquay-nua', 1, sauce(), '']], 7],
      [() => [['gaquay-con', 1, [], '']], 3],
      [() => [['heoquay-100g', ri(2, 5), [], '']], 8],
      [() => [['heoquay-500g', 1, [], '']], 3],
      [() => [['suonquay-100g', ri(2, 4), [], '']], 5],
      [() => [['vitquay-100g', ri(2, 4), sauce(), '']], 5],
      [() => comBox(ri(1, 3)), 30],
    ])();
    if (chance(0.22)) b.push(['rausong-phan', 1, [], '']);
    if (chance(0.12)) b.push(['nuocchamthem-phan', ri(1, 2), [], '']);
    if (chance(0.1)) b.push(['nuocngot-lon', ri(1, 2), [], '']);
  } else if (kind === 'dine') {
    b = comBox(ri(1, 3));
    if (chance(0.55)) b.push(['trada-ly', ri(1, 3), [], '']);
    if (chance(0.2)) b.push(['nuocngot-lon', 1, [], '']);
    if (hour < 10 && chance(0.3)) b.push(['caphe-ly', 1, [], '']);
  } else if (kind === 'table') {
    b = [[pick(['vitquay-nua', 'vitquay-nua', 'vitquay-tu', 'gaquay-nua', 'vitquay-con']), 1, sauce(), '']];
    if (chance(0.5)) b.push(['heoquay-100g', ri(2, 4), [], '']);
    b.push(['rausong-phan', ri(1, 2), [], ''], ['comthem-phan', ri(1, 4), [], '']);
    if (chance(0.4)) b.push(...comBox(ri(1, 2)));
    if (hour >= 16 && chance(0.7)) b.push(['bia-lon', ri(2, 10), [], '']);
    else b.push(['trada-ly', ri(2, 4), [], '']);
  } else if (kind === 'delivery') {
    b = chance(0.6) ? comBox(ri(1, 3)) : [[pick(['vitquay-tu', 'vitquay-nua', 'gaquay-nua']), 1, sauce(), '']];
    if (chance(0.2)) b.push(['nuocngot-lon', 1, [], '']);
  } else {
    b = wpick<() => Draft>([
      [() => [['vitquay-con', ri(1, 3), ['mamgung'], 'Chặt sẵn, để riêng nước chấm']], 6],
      [() => [['gaquay-con', ri(1, 2), [], 'Để nguyên con']], 3],
      [() => [['heoquay-500g', ri(1, 3), [], 'Thái miếng']], 3],
      [() => [['vitquay-nua', 1, ['mamgung'], ''], ['heoquay-500g', 1, [], ''], ['suonquay-100g', 3, [], '']], 3],
    ])();
  }
  return b;
}

const HOUR_W: Array<[number, number]> = [[7, 5], [8, 4], [9, 3], [10, 6], [11, 15], [12, 14], [13, 6], [14, 4], [15, 3], [16, 5], [17, 10], [18, 12], [19, 7], [20, 4]];
const TABLES = ['b1', 'b2', 'b3', 'b4', 'b5', 'b6', 'n1', 'n2', 'n3', 'n4'];
const TABLE_NAME: Record<string, string> = Object.fromEntries(TABLES.map((t) => [t, t.startsWith('b') ? `Bàn ${t.slice(1)}` : `Ngoài ${t.slice(1)}`]));
const STREETS = ['Lê Văn Sỹ', 'Nguyễn Đình Chiểu', 'Cách Mạng Tháng 8', 'Trần Quang Khải', 'Hai Bà Trưng', 'Võ Thị Sáu', 'Nguyễn Trãi'];

function pickCustomer(day: string): Cust | null {
  const pool = custs.filter((c) => c.weight > 0 && (c.seen || chance(0.04)));
  const c = wpick(pool.map((x) => [x, x.weight] as const));
  if (!c.seen) {
    c.seen = true;
    c.created_at = -1; // tạo lúc đơn đầu tiên
  }
  return c;
}

function price(o: Ord, at: number, opts: { customer: boolean }) {
  const live = o.lines.filter((l) => l.status !== 'void' && !l.gift);
  const c = opts.customer && o.cust ? o.cust : null;
  const totals = computeTotals(live, {
    at,
    channel: o.channel,
    promotions: PROMOS,
    customer: c ? { available_points: c.total_points - c.used_points, visits: c.visits } : null,
    milestoneGiftPrice: o.channel === 'delivery' ? null : MILESTONE_GIFT_PRICE,
    customerPromoUses: {},
    ...priceHelpers(o.source),
  });
  for (const g of totals.discount?.gift_lines ?? []) {
    const l = mkLine(g.unit_id, g.qty, [], 'KM tặng', o.source, at);
    l.unit_price = 0;
    l.gift = true;
    o.lines.push(l);
  }
  o.subtotal = totals.subtotal;
  o.discount = (totals.discount?.amount ?? 0) + totals.points_discount;
  o.discount_type = [totals.discount?.kind, totals.points_used ? 'points' : null].filter(Boolean).join('+') || null;
  o.discount_ref = totals.discount?.ref ?? null;
  o.discount_label = totals.discount?.label ?? null;
  o.points_used = totals.points_used;
  o.points_discount = totals.points_discount;
  o.total = totals.total;
  o.points_earned = c ? Math.floor(totals.total / 10000) : 0;
  if (totals.discount?.kind === 'promo') {
    const p = PROMOS.find((x) => x.id === totals.discount!.ref);
    if (p) p.used++;
  }
  if (c) {
    if (c.created_at === -1) {
      c.created_at = at;
      audit('loyalty.create', at, o.staff, { device: o.device, reason: `Khách mới ${c.phone.slice(0, 4)}***${c.phone.slice(-3)}` });
    }
    const avail = c.total_points - c.used_points;
    if (o.points_used) pointLogs.push({ id: uuidv7(at), store_id: S, customer_id: c.id, order_id: o.id, type: 'redeem', points: -o.points_used, balance_after: avail - o.points_used, ...stamp(at) });
    if (o.points_earned) pointLogs.push({ id: uuidv7(at), store_id: S, customer_id: c.id, order_id: o.id, type: 'earn', points: o.points_earned, balance_after: avail - o.points_used + o.points_earned, ...stamp(at) });
    c.total_points += o.points_earned;
    c.used_points += o.points_used;
    c.visits += 1;
    c.spent += o.total;
    c.last_visit = at;
    o.phone = c.phone;
  }
}

function cashPay(o: Ord, amount: number, at: number, sh: Shift, staff: string, extra: Partial<Pay> = {}): Pay {
  const received = wpick([[amount, 4], [Math.ceil(amount / 50000) * 50000, 3], [Math.ceil(amount / 100000) * 100000, 3], [Math.ceil(amount / 500000) * 500000, 1]] as const);
  return { id: uuidv7(at), method: 'cash', amount, received, change: received - amount, qr_code: null, is_deposit: false, is_refund: false, points_redeemed: o.points_used || null, at, day: businessDate(at), shift: sh, staff, ...extra };
}
function qrPay(o: Ord, amount: number, at: number, sh: Shift, staff: string, extra: Partial<Pay> = {}): Pay {
  return { id: uuidv7(at), method: 'qr', amount, received: null, change: null, qr_code: paymentCode(o.id), is_deposit: false, is_refund: false, points_redeemed: o.points_used || null, at, day: businessDate(at), shift: sh, staff, ...extra };
}
function settle(o: Ord, due: number, at: number, sh: Shift, staff: string) {
  const m = wpick([['cash', 60], ['qr', 32], ['mix', 8]] as const);
  if (due <= 0) return;
  if (m === 'cash' || due < 60000 && m === 'mix') {
    o.pays.push(cashPay(o, due, at, sh, staff));
    o.method = 'cash';
  } else if (m === 'qr') {
    o.pays.push(qrPay(o, due, at, sh, staff));
    o.method = 'qr';
  } else {
    const qr = round1k(due * (0.3 + rnd() * 0.4));
    o.pays.push(qrPay(o, qr, at, sh, staff), cashPay(o, due - qr, at, sh, staff));
    o.method = 'mix';
    o.mix = JSON.stringify({ cash: due - qr, qr });
  }
}

function newOrder(day: string, at: number, type: Ord['type'], channel: OrderChannel, staff: string, extra: Partial<Ord> = {}): Ord {
  return {
    id: uuidv7(at), day, at, type, channel, source: null, table_id: null, cust: null, customer_name: null, phone: null, address: null, app_code: null, pickup_at: null,
    deposit: null, deposit_method: null, is_dine_in: channel === 'dine_in' || channel === 'table', status: 'completed', lines: [], subtotal: 0, discount: 0, discount_type: null,
    discount_ref: null, discount_label: null, points_used: 0, points_discount: 0, points_earned: 0, total: 0, method: null, mix: null, shift: null, staff, device: DEV.pos,
    ready_at: null, closed_at: null, kitchen_at: null, voided_at: null, voided_by: null, void_reason: null, note: null, payAt: null, app_check: null, app_checked_by: null,
    app_checked_at: null, pays: [], code: '', queue_no: null, reprints: 0, ...extra,
  };
}

// ---- kho: trừ / cộng theo dòng
function canTake(l: Line) {
  return l.stock.every((x) => fp[x.product_id]!.qty >= x.grams * l.qty);
}
function take(l: Line, day: string, at: number) {
  for (const x of l.stock) {
    const g = x.grams * l.qty;
    const p = fp[x.product_id]!;
    p.qty -= g;
    if (day === TODAY) p.sold += g;
    addSold(day, x.product_id, g);
    if (p.qty <= 0) p.sold_out_at = at;
  }
  l.deducted = l.stock.length > 0;
}
function giveBack(l: Line, day: string, mode: 'back' | 'waste', at: number, staff: string, approver: string | null, reason: string) {
  for (const x of l.stock) {
    const g = x.grams * l.qty;
    const p = fp[x.product_id]!;
    addSold(day, x.product_id, -g);
    if (day === TODAY) p.sold -= g;
    if (mode === 'back') p.qty += g;
    else {
      if (day === TODAY) p.discard += g;
      dayDiscard[x.product_id] = (dayDiscard[x.product_id] ?? 0) + g;
      ins('stock_logs', { id: uuidv7(at), store_id: S, business_date: businessDate(at), product_id: x.product_id, type: 'out', qty: g, con: null, unit_cost: null, reason, staff_id: staff, approved_by: approver, void: 0, ...stamp(at) });
    }
  }
}
let dayDiscard: Record<string, number> = {};
let dayIn: Record<string, number> = {};

// ================================================================ chi phí, kho thịt sống, nguyên liệu
type Exp = { id: string; day: string; at: number; shift: Shift | null; category: string; description: string; amount: number; source: 'cash' | 'bank'; photo: string | null; recipient: string | null; staff: string; status: string; approval_id?: string | null; approved_by?: string | null; ref_type?: string | null; ref_id?: string | null; voided_at?: number | null; voided_by?: string | null; void_reason?: string | null };
const expenses: Exp[] = [];
const stockLogDiscards: Array<{ id: string; day: string; name: string; qty: number }> = [];
function expense(day: string, at: number, staff: string, category: string, description: string, amount: number, x: Partial<Exp> = {}) {
  const source = x.source ?? 'cash';
  const e: Exp = { id: uuidv7(at), day, at, shift: source === 'cash' ? shiftOf(day, at) : null, category, description, amount, source, photo: `demo/hoa-don-${category}.jpg`, recipient: null, staff, status: 'done', ...x };
  expenses.push(e);
  audit('cash.expense', at, staff, { device: DEV.pos, amount, reason: `${category}: ${description}${e.status === 'pending' ? ' — chờ duyệt' : ''}` });
  return e;
}

const rawBuys: Array<Record<string, unknown>> = [];
const ING = [
  { id: 'gao', name: 'Gạo', unit: 'kg', low: 20000, cost: 18000, perDay: 9000, supplier: 'Gạo Tám Lợi', buy: 50000 },
  { id: 'nuocmam', name: 'Nước mắm', unit: 'chai', low: 3000, cost: 45000, perDay: 700, supplier: 'Chợ Bà Chiểu', buy: 6000 },
  { id: 'duong', name: 'Đường', unit: 'kg', low: 3000, cost: 22000, perDay: 600, supplier: 'Chợ Bà Chiểu', buy: 5000 },
  { id: 'dauan', name: 'Dầu ăn', unit: 'lít', low: 3000, cost: 42000, perDay: 800, supplier: 'Chợ Bà Chiểu', buy: 10000 },
  { id: 'mattong', name: 'Mật ong quét da', unit: 'lít', low: 1000, cost: 180000, perDay: 150, supplier: 'Chợ Bà Chiểu', buy: 2000 },
  { id: 'nguvi', name: 'Ngũ vị hương', unit: 'gói', low: 5000, cost: 8000, perDay: 900, supplier: 'Chợ Bà Chiểu', buy: 10000 },
  { id: 'gung', name: 'Gừng', unit: 'kg', low: 1000, cost: 40000, perDay: 300, supplier: 'Chợ Bà Chiểu', buy: 3000 },
  { id: 'rausong', name: 'Rau sống', unit: 'kg', low: 2000, cost: 25000, perDay: 1500, supplier: 'Chợ Bà Chiểu', buy: 4000 },
  { id: 'hopxop', name: 'Hộp xốp', unit: 'cái', low: 100000, cost: 1200, perDay: 45000, supplier: 'Đại lý Hùng Phát', buy: 500000 },
  { id: 'tuinilon', name: 'Túi nilon', unit: 'kg', low: 1000, cost: 45000, perDay: 250, supplier: 'Đại lý Hùng Phát', buy: 3000 },
  { id: 'bia', name: 'Bia lon', unit: 'lon', low: 24000, cost: 14000, perDay: 12000, supplier: 'Đại lý Hùng Phát', buy: 96000 },
  { id: 'nuocngot', name: 'Nước ngọt lon', unit: 'lon', low: 24000, cost: 9500, perDay: 8000, supplier: 'Đại lý Hùng Phát', buy: 72000 },
  { id: 'caphe', name: 'Cà phê bột', unit: 'kg', low: 500, cost: 220000, perDay: 120, supplier: 'Siêu thị MM', buy: 2000 },
  { id: 'tra', name: 'Trà khô', unit: 'kg', low: 300, cost: 150000, perDay: 80, supplier: 'Siêu thị MM', buy: 1000 },
];
const ingStock: Record<string, number> = Object.fromEntries(ING.map((i) => [i.id, i.low * 2]));
const ingReal: Record<string, number> = { ...ingStock };
const ingRows: Array<Record<string, unknown>> = [];
const ingApprovals: Array<{ batch: string; at: number; staff: string; total: number; supplier: string; payment: string; lines: string[] }> = [];

// ================================================================ sinh từng ngày
const stockCounts: Array<Record<string, unknown>> = [];
const missingAppCodes: Array<{ day: string; order: Ord }> = [];
const HA_SHORT: Record<string, number> = { '2026-12-01': -15000, '2026-12-04': -45000, '2026-12-08': -30000, '2026-12-10': -25000, '2026-12-12': -50000 };

for (const day of days) {
  const isToday = day === TODAY;
  const wd = weekday(day);
  const dec = day >= '2026-12-01';
  dayDiscard = {};
  dayIn = {};
  if (isToday) for (const p of PRODUCTS) Object.assign(fp[p.id]!, { sold: 0, discard: 0, meal: 0, shrink: 0 });
  const sh1 = shiftOf(day, T(day, 7, 0));
  const sh2 = shiftOf(day, T(day, 15, 0));
  const lastHour = 20;

  // ---- 1. Nháp đơn trong ngày
  const n = Math.round((wd >= 6 ? 74 : 54) * (dec ? 1.08 : 1) * (0.88 + rnd() * 0.24));
  type D = { at: number; kind: 'take' | 'dine' | 'table' | 'delivery'; draft: Draft };
  const drafts: D[] = [];
  for (let i = 0; i < n; i++) {
    const h = wpick(HOUR_W);
    if (h > lastHour) continue;
    const at = T(day, h, ri(0, 59), ri(0, 59));
    const kind = wpick([['take', 52], ['dine', 17], ['table', h >= 10 ? 13 : 2], ['delivery', h >= 10 ? 14 : 3]] as const);
    drafts.push({ at, kind, draft: basket(kind, h) });
  }
  // Hôm nay: 2 bàn khách vào lúc tối, chưa thanh toán (sơ đồ bàn, chốt ca bị chặn).
  if (isToday) for (const [hh, mm] of [[20, 15], [20, 40]] as const) drafts.push({ at: T(day, hh, mm), kind: 'table', draft: basket('table', hh) });
  drafts.sort((a, b) => a.at - b.at);

  // Đơn hẹn lấy hôm nay (tạo từ hôm trước / sáng nay) + đơn hẹn cho ngày mai (tạo hôm nay).
  type P = { created: number; pickup: number; draft: Draft; name: string; phone: string; deposit: number | null; depMethod: 'cash' | 'qr' | null; cancel?: boolean };
  const pres: P[] = [];
  const mkPre = (createdDay: string, pickupDay: string, h: number, m?: number): P => {
    const draft = basket('pre', h);
    const est = draft.reduce((a, [u, q]) => a + U[u]!.price * q, 0);
    const dep = chance(0.6) ? Math.min(est, wpick([[100000, 2], [200000, 3], [300000, 2], [500000, 1]] as const)) : null;
    const pickup = T(pickupDay, h, m ?? pick([0, 15, 30, 45]));
    const created = createdDay === pickupDay ? Math.max(T(createdDay, 7, ri(0, 30)), pickup - ri(120, 240) * MIN) : T(createdDay, ri(9, 19), ri(0, 59));
    return {
      created, pickup, draft,
      name: `${pick(['Anh', 'Chị', 'Cô', 'Chú'])} ${pick(FIRST)}`, phone: `09${ri(10000000, 99999999)}`, deposit: dep, depMethod: dep ? (chance(0.5) ? 'cash' : 'qr') : null,
    };
  };
  if (day > FROM) for (let i = 0, k = ri(1, wd >= 5 ? 4 : 2); i < k; i++) pres.push(mkPre(chance(0.6) ? addDays(day, -1) : day, day, pick([10, 11, 16, 17, 18])));
  if (isToday) pres.push(mkPre(addDays(day, -1), day, 20, 45)); // khách chưa tới lấy → quá giờ hẹn
  if (day === '2026-11-27') {
    const p = mkPre('2026-11-26', day, 17);
    const est = p.draft.reduce((a, [u, qq]) => a + U[u]!.price * qq, 0);
    pres.push({ ...p, deposit: Math.min(300000, est), depMethod: 'cash', cancel: true });
  }

  // ---- 2. Lên kế hoạch nhập lò theo nhu cầu (inventory.md: nhập lò sáng + mẻ chiều)
  const demand = (pid: string, before: number) =>
    drafts.filter((d) => d.at < before).reduce((a, d) => a + d.draft.reduce((x, [u, q]) => x + U[u]!.stock.filter((s) => s.product_id === pid).reduce((y, s) => y + s.grams * q, 0), 0), 0) +
    pres.filter((p) => p.pickup - 45 * MIN < before && !p.cancel).reduce((a, p) => a + p.draft.reduce((x, [u, q]) => x + U[u]!.stock.filter((s) => s.product_id === pid).reduce((y, s) => y + s.grams * q, 0), 0), 0);
  const roaster = roasterOf(day);
  const soldOutGa = ['2026-11-21', '2026-12-05', '2026-12-12', TODAY].includes(day);
  type Batch = { at: number; pid: string; grams: number; con: number | null };
  const batches: Batch[] = [];
  // Ngày có mua thử / đơn app giả: chừa thêm hàng.
  const spare = ['2026-11-20', '2026-12-05', '2026-12-10', '2026-12-13'].includes(day) ? 800 : 0;
  for (const p of PRODUCTS) {
    const meal = (p.id === 'vitquay' ? 500 : 0) + (p.per_con ? spare : 0);
    const d1 = demand(p.id, T(day, 14, 30)) + meal;
    const dAll = demand(p.id, T(day, 23, 0)) + meal;
    const left = p.id === 'gaquay' && soldOutGa ? -ri(600, 1200) : ri(200, p.per_con ? 1300 : 600);
    const have = fp[p.id]!.qty;
    if (p.per_con) {
      const c1 = Math.max(1, Math.ceil((d1 - have + 300) / p.per_con));
      const c2 = Math.max(0, Math.ceil((dAll + left - have - c1 * p.per_con) / p.per_con));
      batches.push({ at: T(day, 6, ri(0, 25)), pid: p.id, grams: c1 * p.per_con, con: c1 });
      if (c2) batches.push({ at: T(day, 14, ri(20, 45)), pid: p.id, grams: c2 * p.per_con, con: c2 });
    } else {
      const g1 = Math.max(1000, Math.ceil((d1 - have + 300) / 500) * 500);
      const g2 = Math.max(0, Math.ceil((dAll + left - have - g1) / 500) * 500);
      batches.push({ at: T(day, 6, ri(0, 25)), pid: p.id, grams: g1, con: null });
      if (g2) batches.push({ at: T(day, 14, ri(20, 45)), pid: p.id, grams: g2, con: null });
    }
  }

  // ---- 3. Thịt sống: mua khi tủ không đủ (raw-meat.md). Lan nhận hàng trại; 07/12 Tùng tự mua + tự nhập lò (cảnh báo "1 người 2 đầu").
  for (const r of RAW) {
    const need = batches.filter((b) => b.pid === r.id).reduce((a, b) => a + (b.con ?? 0), 0);
    if (rawStock[r.id]! < need + 2) {
      const con = need + 2 - rawStock[r.id]! + ri(6, 10);
      const at = T(day, 5, ri(30, 55));
      const cashBuy = day === '2026-12-09' && r.id === 'vitquay';
      const staff = day === '2026-12-07' || cashBuy ? ST.tung : works(ST.lan, day) ? ST.lan : ST.owner;
      const amount = con * (r.price + (cashBuy ? 15000 : ri(-1, 1) * 5000));
      const id = uuidv7(at);
      const flag = day === '2026-12-11' && r.id === 'vitquay' ? JSON.stringify({ farm_con: con - 1, note: `Hóa đơn trại ghi ${con - 1} con, phiếu ghi ${con} con` }) : null;
      rawBuys.push({
        id, store_id: S, business_date: day, raw_id: r.id, con, amount, supplier: cashBuy ? 'Chợ đầu mối Bình Điền' : r.supplier, payment: cashBuy ? 'cash' : 'debt', paid: cashBuy ? 1 : 0,
        paid_at: cashBuy ? at : null, photo: `demo/phieu-giao-${r.id}.jpg`, staff_id: staff, flag, farm_checked: 0, void: 0, void_reason: null, voided_by: null, ...stamp(at),
      });
      audit('raw.buy', at, staff, { amount, reason: `${r.name}: ${con} con · ${cashBuy ? 'Chợ đầu mối Bình Điền (tiền mặt)' : `${r.supplier} (ghi nợ)`}` });
      rawStock[r.id]! += con;
    }
  }
  // Chết/hỏng (raw_losses) — ảnh bắt buộc.
  for (const [d, rid, con, reason] of [['2026-11-18', 'vitquay', 1, 'Vịt chết trong lồng'], ['2026-12-06', 'gaquay', 1, 'Gà yếu, chết sáng sớm'], ['2026-12-12', 'vitquay', 2, 'Vịt bị dập khi vận chuyển']] as const) {
    if (d !== day) continue;
    const at = T(day, 6, 40);
    ins('raw_losses', { id: uuidv7(at), store_id: S, business_date: day, raw_id: rid, con, reason, photo: `demo/thit-song-hong.jpg`, staff_id: roaster, ...stamp(at) });
    audit('raw.loss', at, roaster, { reason: `${rid === 'vitquay' ? 'Vịt sống' : 'Gà sống'}: ${con} con — ${reason}` });
    rawStock[rid]! -= con;
  }

  // ---- 4. Mô phỏng theo giờ
  type Ev = { at: number; run: () => void };
  const evs: Ev[] = [];
  for (const b of batches) {
    evs.push({
      at: b.at,
      run: () => {
        const p = PRODUCTS.find((x) => x.id === b.pid)!;
        const unitCost = round1k(p.unitCost * (0.95 + rnd() * 0.1));
        const f = fp[b.pid]!;
        const oldQty = Math.max(0, f.qty);
        f.cost = oldQty + b.grams > 0 ? Math.round((oldQty * f.cost + b.grams * unitCost) / (oldQty + b.grams)) : unitCost;
        f.qty += b.grams;
        dayIn[b.pid] = (dayIn[b.pid] ?? 0) + b.grams;
        if (b.con) rawStock[b.pid]! -= b.con;
        ins('stock_logs', { id: uuidv7(b.at), store_id: S, business_date: day, product_id: b.pid, type: 'in', qty: b.grams, con: b.con, unit_cost: unitCost, reason: b.at < T(day, 12) ? 'Mẻ sáng' : 'Mẻ chiều', staff_id: roaster, approved_by: null, void: 0, ...stamp(b.at) });
        audit('stock.in', b.at, roaster, { device: DEV.pos, reason: `${p.name}: +${b.grams} g${b.con ? ` (${b.con} con)` : ''}` });
      },
    });
  }
  // NV ăn trưa (meal) + báo bỏ/hỏng (out).
  evs.push({
    at: T(day, 11, 10),
    run: () => {
      const g = ri(3, 5) * 100;
      const at = T(day, 11, 10);
      const by = managerOf(day);
      fp.vitquay!.qty -= g;
      if (isToday) fp.vitquay!.meal += g;
      ins('stock_logs', { id: uuidv7(at), store_id: S, business_date: day, product_id: 'vitquay', type: 'meal', qty: g, con: null, unit_cost: null, reason: `Cơm nhân viên ${ri(4, 6)} người`, staff_id: by, approved_by: null, void: 0, ...stamp(at) });
      audit('stock.discard', at, by, { reason: `Vịt quay: NV ăn ${g} g` });
    },
  });
  const discN = day === '2026-12-10' ? 1 : ['2026-12-07', '2026-12-08'].includes(day) ? 3 : chance(0.3) ? 1 : 0;
  for (let i = 0; i < discN; i++) {
    const at = T(day, ri(12, 19), ri(0, 59));
    evs.push({
      at,
      run: () => {
        const pid = pick(['vitquay', 'vitquay', 'gaquay', 'heoquay']);
        const g = Math.min(Math.max(0, fp[pid]!.qty), ri(1, 4) * 100);
        if (g <= 0) return;
        const by = dec && ['2026-12-07', '2026-12-08'].includes(day) ? ST.ha : shiftOf(day, at).cashier;
        const approver = by === ST.lan ? null : managerOf(day) === by ? null : managerOf(day);
        fp[pid]!.qty -= g;
        if (isToday) fp[pid]!.discard += g;
        dayDiscard[pid] = (dayDiscard[pid] ?? 0) + g;
        const reason = pick(['Rơi xuống đất', 'Cháy da, không bán được', 'Khách trả lại vì nguội', 'Chặt hỏng']);
        const lid = uuidv7(at);
        stockLogDiscards.push({ id: lid, day, name: PRODUCTS.find((p) => p.id === pid)!.name, qty: g });
        ins('stock_logs', { id: lid, store_id: S, business_date: day, product_id: pid, type: 'out', qty: g, con: null, unit_cost: null, reason, staff_id: by, approved_by: approver, void: 0, photo: 'demo/hang-bo.jpg', ...stamp(at) });
        audit('stock.discard', at, by, { approver, reason: `${PRODUCTS.find((p) => p.id === pid)!.name}: bỏ ${g} g — ${reason}` });
      },
    });
  }

  // Đơn bán.
  const openTablesToday = new Set<string>();
  const busy = new Map<string, number>();
  for (const d of drafts) {
    evs.push({
      at: d.at,
      run: () => {
        const sh = shiftOf(day, d.at);
        let staff = sh.cashier;
        if ((d.kind === 'delivery' || d.kind === 'table') && works(ST.lan, day) && chance(0.35)) staff = ST.lan;
        const lines = d.draft.map(([u, qq, op, note]) => mkLine(u, qq, op, note, null, d.at));
        if (d.kind === 'delivery') {
          const source = chance(0.6) ? 'GrabFood' : 'ShopeeFood';
          const o = newOrder(day, d.at, 'delivery', 'delivery', staff, {
            source, app_code: `${source === 'GrabFood' ? 'GF' : 'SF'}-${ri(100000, 999999)}`, customer_name: `${pick(['Anh', 'Chị'])} ${pick(FIRST)}`,
            phone: chance(0.5) ? `09${ri(10000000, 99999999)}` : null, address: `${ri(1, 250)} ${pick(STREETS)}, Q.${pick([1, 3, 10, 'Phú Nhuận', 'Bình Thạnh'])}`, is_dine_in: false,
          });
          o.lines = d.draft.map(([u, qq, op, note]) => mkLine(u, qq, op, note, source, d.at)).filter(canTake);
          if (!o.lines.length) return;
          for (const l of o.lines) take(l, day, d.at);
          price(o, d.at, { customer: false });
          o.shift = sh;
          o.method = 'app';
          o.pays.push({ id: uuidv7(d.at), method: 'app', amount: o.total, received: null, change: null, qr_code: null, is_deposit: false, is_refund: false, points_redeemed: null, at: d.at, day, shift: sh, staff, });
          o.ready_at = d.at + ri(6, 14) * MIN;
          o.closed_at = o.ready_at + ri(3, 15) * MIN;
          o.payAt = d.at;
          if (dec && day < TODAY) {
            o.app_check = 'ok';
            o.app_checked_by = ST.owner;
            o.app_checked_at = T(addDays(day, 1), 9, ri(0, 40));
          }
          orders.push(o);
          return;
        }
        if (d.kind === 'table') {
          const free = TABLES.filter((t) => (busy.get(t) ?? 0) < d.at && !openTablesToday.has(t));
          if (!free.length) return;
          const table = pick(free);
          const o = newOrder(day, d.at, 'table', 'table', staff, { table_id: table, is_dine_in: true });
          o.lines = lines.filter(canTake);
          if (!o.lines.length) return;
          for (const l of o.lines) take(l, day, d.at);
          // Gọi thêm món sau 15–30 phút.
          if (chance(0.35)) {
            const at2 = d.at + ri(15, 30) * MIN;
            const more = (d.at >= T(day, 16) ? [['bia-lon', ri(2, 6), [], '']] : [['comthem-phan', ri(1, 2), [], ''], ['trada-ly', 2, [], '']]) as Draft;
            for (const [u, qq, op, note] of more) {
              const l = mkLine(u, qq, op, note, null, at2);
              take(l, day, at2);
              o.lines.push(l);
            }
          }
          if (chance(0.06)) {
            // Hủy món đã gửi bếp (cần QL duyệt nếu NV order).
            const l = o.lines[0]!;
            const at3 = d.at + ri(3, 10) * MIN;
            l.status = 'void';
            l.void_reason = pick(['Khách đổi món', 'Bếp làm chậm, khách không lấy', 'Gọi nhầm']);
            const approver = staff === ST.lan ? null : managerOf(day) === staff ? null : managerOf(day);
            giveBack(l, day, 'back', at3, staff, approver, l.void_reason);
            (o as any).itemVoid = { at: at3, approver, line: l };
          }
          const stay = ri(35, 95) * MIN;
          busy.set(table, d.at + stay);
          if (openTablesToday.size < 2 && isToday && d.at >= T(day, 20, 10)) {
            o.status = 'new';
            for (const l of o.lines) if (l.status !== 'void') l.status = chance(0.5) ? 'served' : 'cooking';
            o.subtotal = o.total = o.lines.filter((l) => l.status !== 'void').reduce((a, l) => a + (l.unit_price + l.options.reduce((x, op) => x + op.extra_price, 0)) * l.qty, 0);
            o.shift = sh;
            openTablesToday.add(table);
            orders.push(o);
            return;
          }
          const payAt = Math.min(d.at + stay, T(day, 21, 25));
          const psh = shiftOf(day, payAt);
          if (chance(0.3)) o.cust = pickCustomer(day);
          price(o, payAt, { customer: true });
          o.shift = psh;
          o.payAt = payAt;
          settle(o, o.total, payAt, psh, psh.cashier);
          o.ready_at = payAt;
          o.closed_at = payAt;
          orders.push(o);
          return;
        }
        // Bán nhanh: mang về / ăn tại chỗ.
        const dine = d.kind === 'dine';
        const o = newOrder(day, d.at, 'quick', dine ? 'dine_in' : 'counter', staff, { is_dine_in: dine });
        o.lines = lines.filter(canTake);
        if (!o.lines.length) return;
        for (const l of o.lines) take(l, day, d.at);
        if (chance(0.32)) o.cust = pickCustomer(day);
        price(o, d.at, { customer: true });
        for (const l of o.lines) if (l.gift) take(l, day, d.at);
        o.shift = sh;
        o.payAt = d.at;
        settle(o, o.total, d.at, sh, staff);
        o.ready_at = d.at + ri(2, 9) * MIN;
        o.closed_at = o.ready_at + ri(1, 6) * MIN;
        if (isToday && d.at > T(day, 20, 40)) {
          // Đơn cuối ngày đang làm (KDS / màn khách).
          o.status = chance(0.5) ? 'paid' : 'ready';
          o.closed_at = null;
          if (o.status === 'paid') o.ready_at = null;
          for (const l of o.lines) l.status = o.status === 'paid' ? pick(['new', 'cooking']) : 'ready';
        }
        orders.push(o);
      },
    });
  }

  // Đơn hẹn.
  for (const p of pres) {
    const cday = businessDate(p.created);
    const csh = shiftOf(cday, p.created);
    const o = newOrder(cday, p.created, 'preorder', 'preorder', csh.cashier, { customer_name: p.name, phone: p.phone, pickup_at: p.pickup, deposit: p.deposit, deposit_method: p.depMethod, is_dine_in: false, note: chance(0.4) ? 'Gọi trước 15 phút khi tới lấy' : null, status: 'new' });
    o.lines = p.draft.map(([u, qq, op, note]) => mkLine(u, qq, op, note, null, p.created));
    const est = o.lines.reduce((a, l) => a + (l.unit_price + l.options.reduce((x, op) => x + op.extra_price, 0)) * l.qty, 0);
    o.subtotal = o.total = est;
    o.shift = csh;
    if (p.deposit) {
      o.pays.push(p.depMethod === 'cash' ? cashPay(o, p.deposit, p.created, csh, csh.cashier, { is_deposit: true, points_redeemed: null }) : qrPay(o, p.deposit, p.created, csh, csh.cashier, { is_deposit: true, points_redeemed: null }));
    }
    orders.push(o);
    if (p.cancel) {
      const at = T(day, 15, 10);
      evs.push({
        at,
        run: () => {
          const vsh = shiftOf(day, at);
          o.status = 'void';
          o.voided_at = at;
          o.voided_by = ST.lan;
          o.void_reason = 'Khách báo hủy tiệc';
          for (const l of o.lines) Object.assign(l, { status: 'void', void_reason: o.void_reason });
          o.pays.push({ ...cashPay(o, -(p.deposit ?? 0), at, vsh, ST.lan), received: null, change: null, is_refund: true, points_redeemed: null });
          (o as any).cancelAt = at;
        },
      });
      continue;
    }
    const kitchenAt = p.pickup - 45 * MIN;
    evs.push({
      at: kitchenAt,
      run: () => {
        o.lines = o.lines.filter(canTake);
        for (const l of o.lines) {
          take(l, day, kitchenAt);
          l.status = 'cooking';
        }
        o.kitchen_at = kitchenAt;
        o.ready_at = p.pickup - ri(5, 15) * MIN;
        for (const l of o.lines) l.status = 'ready';
        if (isToday && p.pickup > T(day, 20, 30)) {
          o.status = 'ready'; // khách chưa tới lấy — quá giờ hẹn
          return;
        }
        const payAt = p.pickup + ri(-10, 20) * MIN;
        const psh = shiftOf(day, payAt);
        if (chance(0.25)) o.cust = pickCustomer(day);
        price(o, payAt, { customer: true });
        o.status = 'completed';
        o.closed_at = payAt;
        o.payAt = payAt;
        o.shift = psh;
        for (const l of o.lines) l.status = 'served';
        const deposit = o.pays.filter((x) => x.is_deposit).reduce((a, x) => a + x.amount, 0);
        const due = o.total - deposit;
        if (due > 0) settle(o, due, payAt, psh, psh.cashier);
        else if (due < 0) o.pays.push({ ...cashPay(o, due, payAt, psh, psh.cashier), received: null, change: null, is_refund: true });
        if (!o.method) o.method = o.deposit_method ?? 'cash';
      },
    });
  }
  // Ngày mai: đơn hẹn tạo hôm nay (đang chờ).
  if (isToday) {
    for (const h of [10, 11, 17]) {
      const p = mkPre(day, addDays(day, 1), h);
      p.created = T(day, ri(15, 20), ri(0, 59));
      const csh = shiftOf(day, p.created);
      const o = newOrder(day, p.created, 'preorder', 'preorder', csh.cashier, { customer_name: p.name, phone: p.phone, pickup_at: p.pickup, deposit: p.deposit, deposit_method: p.depMethod, is_dine_in: false, status: 'new', note: 'Khách đặt cho tiệc tân gia' });
      o.lines = p.draft.map(([u, qq, op, note]) => Object.assign(mkLine(u, qq, op, note, null, p.created), { status: 'new' }));
      o.subtotal = o.total = o.lines.reduce((a, l) => a + l.unit_price * l.qty, 0);
      o.shift = csh;
      if (p.deposit) o.pays.push(p.depMethod === 'cash' ? cashPay(o, p.deposit, p.created, csh, csh.cashier, { is_deposit: true, points_redeemed: null }) : qrPay(o, p.deposit, p.created, csh, csh.cashier, { is_deposit: true, points_redeemed: null }));
      orders.push(o);
    }
  }

  // Mua thử bí mật (owner-checks): 2 lần khớp đơn → tạo đúng đơn đó; 2 lần không có đơn.
  for (const [d, hh, mm, unit, staff] of [['2026-11-20', 11, 42, 'comvit-phan', ST.ha], ['2026-12-05', 18, 10, 'vitquay-tu', ST.mai]] as const) {
    if (d !== day) continue;
    const at = T(day, hh, mm);
    evs.push({
      at,
      run: () => {
        const sh = shiftOf(day, at);
        const o = newOrder(day, at, 'quick', 'counter', staff);
        o.lines = [mkLine(unit, 1, [], '', null, at)];
        for (const l of o.lines) take(l, day, at);
        price(o, at, { customer: false });
        o.shift = sh;
        o.payAt = at;
        o.pays.push(cashPay(o, o.total, at, sh, staff));
        o.method = 'cash';
        o.ready_at = at + 4 * MIN;
        o.closed_at = at + 6 * MIN;
        (o as any).mystery = true;
        orders.push(o);
      },
    });
  }
  // Đơn "app" không có thật (fraud-detection.md: bán quầy ghi thành đơn app để không vào két).
  for (const [d, hh, mm, staff, unit] of [['2026-12-10', 10, 35, ST.ha, 'vitquay-tu'], ['2026-12-13', 12, 50, ST.ha, 'gaquay-nua']] as const) {
    if (d !== day) continue;
    const at = T(day, hh, mm);
    evs.push({
      at,
      run: () => {
        const sh = shiftOf(day, at);
        const o = newOrder(day, at, 'delivery', 'delivery', staff, { source: 'GrabFood', app_code: `GF-${ri(100000, 999999)}`, customer_name: 'Khách Grab', is_dine_in: false });
        o.lines = [mkLine(unit, 1, [], '', 'GrabFood', at)];
        for (const l of o.lines) take(l, day, at);
        price(o, at, { customer: false });
        o.shift = sh;
        o.method = 'app';
        o.pays.push({ id: uuidv7(at), method: 'app', amount: o.total, received: null, change: null, qr_code: null, is_deposit: false, is_refund: false, points_redeemed: null, at, day, shift: sh, staff });
        o.ready_at = at + 8 * MIN;
        o.closed_at = at + 12 * MIN;
        o.payAt = at;
        o.app_check = 'missing';
        o.app_checked_by = ST.owner;
        o.app_checked_at = T(addDays(day, 1), 9, 15);
        missingAppCodes.push({ day, order: o });
        orders.push(o);
      },
    });
  }

  evs.sort((a, b) => a.at - b.at);
  for (const e of evs) e.run();

  // ---- 5. Hủy hóa đơn đã thu (pos-order.md "Hủy hóa đơn"). 08/12: Hà hủy 4 HĐ trong 1 ngày.
  const todays = orders.filter((o) => o.day === day && o.type === 'quick' && o.status === 'completed' && !o.cust && !(o as any).mystery);
  const nVoid = day === '2026-12-08' ? 4 : chance(0.45) ? 1 : 0;
  for (let i = 0; i < nVoid && todays.length; i++) {
    const cand = day === '2026-12-08' ? todays.filter((o) => o.staff === ST.ha && o.status === 'completed') : todays.filter((o) => o.status === 'completed');
    if (!cand.length) break;
    const o = pick(cand);
    const at = o.at + ri(4, 30) * MIN;
    const vsh = shiftOf(day, at);
    const by = o.staff;
    const waste = day === '2026-12-12' || chance(0.25);
    const ownerOk = waste && o.pays.some((p) => p.method === 'cash'); // Hàng bỏ + trả tiền mặt → cần Chủ duyệt
    const approver = ownerOk ? ST.owner : by === ST.lan ? null : managerOf(day) === by ? null : managerOf(day);
    o.status = 'void';
    o.voided_at = at;
    o.voided_by = by;
    o.void_reason = pick(['Khách đổi ý', 'Ghi nhầm món', 'Khách chờ lâu, không lấy nữa', 'Thu nhầm tiền']);
    for (const l of o.lines) {
      if (l.status === 'void') continue;
      if (l.deducted) giveBack(l, day, waste ? 'waste' : 'back', at, by, approver, `Hủy HĐ: ${o.void_reason}`);
      l.status = 'void';
      l.void_reason = o.void_reason;
    }
    const paid = o.pays.reduce((a, p) => a + p.amount, 0);
    const refundMethod = o.method === 'qr' ? 'qr' : 'cash';
    o.pays.push({ id: uuidv7(at), method: refundMethod, amount: -paid, received: null, change: null, qr_code: null, is_deposit: false, is_refund: true, points_redeemed: null, at, day, shift: vsh, staff: by });
    (o as any).voidInfo = { at, approver, waste, refund: refundMethod === 'cash' ? 'cash' : 'ck', paid };
  }

  // ---- 6. Chi phí trong ngày (expense.md). NV order phải chụp hóa đơn.
  {
    const c1 = sh1.cashier;
    expense(day, T(day, 7, ri(0, 30)), c1, 'da', `Đá cây ${ri(2, 3)} bao`, ri(3, 5) * 10000, { recipient: 'Cô Tư đá' });
    if (day.slice(-2) === '01' || chance(0.45)) expense(day, T(day, 8, ri(0, 50)), managerOf(day), 'than', `Than củi ${ri(2, 3)} bao`, ri(16, 24) * 10000);
    if (chance(0.55)) {
      const noPhoto = day === '2026-12-05' && c1 === ST.ha;
      expense(day, T(day, 9, ri(0, 50)), c1, 'nhapphu', pick(['Rau thơm, dưa leo', 'Hành lá, ngò, ớt', 'Chanh, ớt, tỏi']), ri(6, 15) * 10000, { photo: noPhoto ? null : 'demo/hoa-don-nhapphu.jpg' });
    }
    if (chance(0.12)) expense(day, T(day, 16, ri(0, 50)), sh2.cashier, 'khac', pick(['Gas bình 12kg', 'Nước rửa chén, khăn lau', 'Sửa vòi nước']), ri(10, 39) * 10000);
    if (day === '2026-12-11') for (const [hh, desc, amt] of [[8, 'Túi đựng', 50000], [10, 'Đá thêm 2 bao', 60000], [12, 'Hành tỏi', 45000], [13, 'Giấy ăn', 35000]] as const) expense(day, T(day, hh, ri(0, 50)), ST.ha, 'khac', desc, amt, { photo: null });
    if (day === '2026-11-30') expense(day, T(day, 10, 0), ST.owner, 'dien', 'Tiền điện tháng 11', 2_870_000, { source: 'bank', recipient: 'EVN HCMC' });
    if (day === '2026-11-16') {
      const e = expense(day, T(day, 9, 20), ST.ha, 'khac', 'Mua bao bì (ghi trùng)', 80000);
      Object.assign(e, { voided_at: T(day, 9, 45), voided_by: ST.lan, void_reason: 'Ghi trùng phiếu' });
      audit('cash.expense_delete', T(day, 9, 45), ST.lan, { amount: 80000, reason: 'khac: Mua bao bì (ghi trùng) — Ghi trùng phiếu' });
    }
  }

  // ---- 7. Nguyên liệu (ingredients.md): nhập theo lô, kiểm kê CN.
  for (const i of ING) ingReal[i.id] = Math.max(0, ingReal[i.id]! - Math.round(i.perDay * (0.8 + rnd() * 0.4)));
  // 07/12 và hôm nay: lô lớn của đại lý (> 2.000.000₫ → chủ duyệt).
  const forced = day === '2026-12-07' || isToday ? ING.filter((i) => i.supplier === 'Đại lý Hùng Phát') : [];
  const lowOnes = [...new Set([...ING.filter((i) => ingStock[i.id]! < i.low * 1.5 || ingReal[i.id]! < i.low), ...forced])];
  if (lowOnes.length) {
    const bySup = new Map<string, typeof ING>();
    for (const i of lowOnes) bySup.set(i.supplier, [...(bySup.get(i.supplier) ?? []), i]);
    let k = 0;
    for (const [supplier, list] of bySup) {
      const at = T(day, 9, 30 + k++ * 7);
      const batch = uuidv7(at);
      const payment: 'cash' | 'bank' | 'debt' = supplier === 'Chợ Bà Chiểu' ? 'cash' : supplier === 'Siêu thị MM' ? 'bank' : 'debt';
      const staff = works(ST.lan, day) ? ST.lan : sh1.cashier;
      const spike = day === '2026-12-10';
      let total = 0;
      const names: string[] = [];
      list.forEach((i, j) => {
        const qty = i.buy;
        const unitPrice = i.id === 'gao' && spike ? 25000 : round1k(i.cost * (0.95 + rnd() * 0.1)) || i.cost;
        const lineTotal = Math.round((qty * unitPrice) / 1000);
        total += lineTotal;
        names.push(i.name);
        ingStock[i.id]! += qty;
        ingReal[i.id]! += qty;
        ingRows.push({
          id: uuidv7(at + j), store_id: S, business_date: day, batch_id: batch, ingredient_id: i.id, qty, unit_price: unitPrice, total: lineTotal, supplier, payment,
          paid: payment === 'debt' ? 0 : 1, paid_at: payment === 'debt' ? null : at, photo: 'demo/hoa-don-nguyen-lieu.jpg', staff_id: spike && i.id === 'gao' ? ST.ha : staff, void: 0, void_reason: null, voided_by: null, ...stamp(at),
        });
      });
      if (payment !== 'debt') expense(day, at, staff, 'nhapphu', `Nhập NL ${supplier}: ${names.join(', ')}`.slice(0, 200), total, { source: payment, recipient: payment === 'bank' ? supplier : null, ref_type: 'ingredient_purchase', ref_id: batch, photo: 'demo/hoa-don-nguyen-lieu.jpg' });
      audit('ingredient.buy', at, staff, { amount: total, reason: `${supplier} (${payment === 'debt' ? 'ghi nợ' : payment === 'cash' ? 'tiền két' : 'chuyển khoản'}): ${names.join(', ')}` });
      if (total > 2_000_000 && staff !== ST.owner) ingApprovals.push({ batch, at, staff, total, supplier, payment, lines: list.map((i) => i.name) });
    }
  }
  if (wd === 7 && !isToday) {
    const at = T(day, 20, 30);
    const by = works(ST.lan, day) ? ST.lan : ST.owner;
    for (const i of ING) {
      const sys = ingStock[i.id]!;
      const actual = ingReal[i.id]!;
      ins('ingredient_counts', { id: uuidv7(at), store_id: S, business_date: day, ingredient_id: i.id, system_qty: sys, actual_qty: actual, diff: sys - actual, staff_id: by, ...stamp(at) });
      ingStock[i.id] = actual;
    }
    audit('ingredient.count', at, by, { reason: `Kiểm kê ${ING.length} nguyên liệu` });
  }

  // ---- 8. Chốt kho cuối ngày (inventory.md): cân thực, hao hụt, bỏ phần dư.
  if (!isToday) {
    const at = T(day, 21, 15);
    const by = managerOf(day);
    const rows: Array<{ name: string; pos: number; actual: number }> = [];
    for (const p of PRODUCTS) {
      const pos = Math.max(0, fp[p.id]!.qty);
      const inQty = dayIn[p.id] ?? 0;
      let pct = chance(0.25) ? 0 : ri(3, 25); // phần nghìn
      let note: string | null = null;
      if (day === '2026-12-04' && p.id === 'vitquay') (pct = 72), (note = 'Cân lại 2 lần vẫn thiếu, chưa rõ lý do');
      if (day === '2026-12-11' && p.id === 'gaquay') (pct = 115), (note = 'Thiếu nhiều, nghi chặt dư cho khách quen');
      const variance = Math.min(pos, Math.round((inQty * pct) / 1000 / 10) * 10);
      const actual = pos - variance;
      const vp = inQty > 0 ? Math.round((variance * 1000) / inQty) : 0;
      stockCounts.push({
        id: uuidv7(at), store_id: S, business_date: day, product_id: p.id, pos_qty: pos, actual_qty: actual, variance, variance_pct: vp, in_qty: inQty,
        discard_qty: actual, keep_qty: 0, note, photo: actual > 0 ? 'demo/chot-kho.jpg' : null, closed_by: by, confirmed_by: by, closed_at: at, ...stamp(at),
      });
      ins('stock_logs', { id: uuidv7(at), store_id: S, business_date: day, product_id: p.id, type: 'count', qty: actual, con: null, unit_cost: null, reason: `Chốt kho: máy ${pos} g, cân ${actual} g, giữ 0 g${note ? ` — ${note}` : ''}`, staff_id: by, approved_by: null, void: 0, photo: actual > 0 ? 'demo/chot-kho.jpg' : null, ...stamp(at) });
      fp[p.id]!.qty = 0;
      rows.push({ name: p.name, pos, actual });
    }
    audit('stock.count', at, by, { reason: rows.map((r) => `${r.name}: ${r.pos - r.actual} g`).join(', ') });
    if (day >= '2026-12-13') ins('print_jobs', { id: uuidv7(at), store_id: S, order_id: null, type: 'stock', station_id: null, status: 'done', tries: 1, reprint: 0, payload: buildStockCount({ day, by: NAME[by]!, rows, note: null }), error: null, ...stamp(at) });
    // Đếm tủ thịt sống tối (raw_counts). 11/12: thiếu 1 vịt.
    if (chance(0.8) || day === '2026-12-11') {
      const at2 = T(day, 20, 45);
      const parts: string[] = [];
      for (const r of RAW) {
        const expected = rawStock[r.id]!;
        const counted = day === '2026-12-11' && r.id === 'vitquay' ? expected - 1 : expected;
        ins('raw_counts', { id: uuidv7(at2), store_id: S, business_date: day, raw_id: r.id, counted, expected, staff_id: by, ...stamp(at2) });
        parts.push(`${r.name}: phải còn ${expected}, đếm ${counted}${counted !== expected ? ` (${counted - expected})` : ''}`);
        rawStock[r.id] = counted;
      }
      audit('raw.count', at2, by, { reason: parts.join('; ') });
    }
  }
}

// ================================================================ mã đơn, số thứ tự (theo ngày tạo đơn)
{
  const byDay = new Map<string, Ord[]>();
  for (const o of orders) byDay.set(o.day, [...(byDay.get(o.day) ?? []), o]);
  for (const [day, list] of byDay) {
    list.sort((a, b) => a.at - b.at);
    let seq = 0;
    let queue = 0;
    for (const o of list) {
      o.code = `${day.replace(/-/g, '')}-${String(++seq).padStart(3, '0')}`;
      if (o.type === 'quick') o.queue_no = ++queue;
    }
  }
}

// ================================================================ xuất đơn, món, thanh toán, nhật ký, lệnh in
const bankTx: Array<Record<string, unknown>> = [];
let bankSeq = 1000;
const printFrom = '2026-12-13';
for (const o of orders) {
  const ch = channelLabel(o.channel, o.is_dine_in);
  for (const l of o.lines) {
    ins('order_items', {
      id: l.id, store_id: S, order_id: o.id, item_id: l.item_id, unit_id: l.unit_id, item_name: l.item_name, unit_name: l.unit_name, station_id: l.station_id, qty: l.qty,
      unit_price: l.unit_price, options_json: JSON.stringify(l.options), note: l.note, status: l.status, void_reason: l.void_reason, void_req: 0,
      stock_deducted: l.deducted ? 1 : 0, conversion: l.stock.reduce((a, x) => a + x.grams * l.qty, 0), created_at: l.created_at, updated_at: o.closed_at ?? l.created_at,
    });
  }
  for (const p of o.pays) {
    const sh = p.shift;
    if (p.method === 'cash') {
      if (p.amount > 0 && !p.is_deposit) sh.cash_in += p.amount;
      else if (p.amount > 0) sh.deposits += p.amount;
      else sh.refunds += -p.amount;
    }
    // Đối soát QR (payment-webhook.md): giao dịch ngân hàng khớp mã QR.
    let bankRef: string | null = null;
    let unmatched = false;
    if (p.method === 'qr' && p.amount > 0) {
      const skip = (o.day === '2026-12-09' && o.staff === ST.ha && chance(0.5)) || chance(0.004);
      if (skip) unmatched = true;
      else {
        bankRef = `FT26${o.day.slice(5, 7)}${o.day.slice(8)}${String(++bankSeq).padStart(6, '0')}`;
        bankTx.push({ id: uuidv7(p.at + 40_000), store_id: S, bank_ref: bankRef, amount: p.amount, content: `${p.qr_code} chuyen khoan`, qr_code: p.qr_code, payment_id: p.id, status: 'matched', received_at: p.at + ri(20, 90) * 1000, raw: JSON.stringify({ demo: true }), ...stamp(p.at + 40_000) });
      }
    }
    ins('payments', {
      id: p.id, store_id: S, business_date: p.day, order_id: o.id, shift_id: sh.id, method: p.method, amount: p.amount, received: p.received, change: p.change, qr_code: p.qr_code,
      bank_ref: bankRef, qr_unmatched: unmatched ? 1 : 0, is_deposit: p.is_deposit ? 1 : 0, is_refund: p.is_refund ? 1 : 0, points_redeemed: p.points_redeemed, staff_id: p.staff, ...stamp(p.at),
    });
    if (unmatched) audit('payment.qr_unmatched', p.at + 5 * MIN, p.staff, { order_id: o.id, order_code: o.code, amount: p.amount, reason: `Chưa thấy tiền về cho mã ${p.qr_code}` });
    if (p.is_refund) {
      const vi = (o as any).voidInfo;
      audit('payment.refund', p.at, p.staff, { approver: vi?.approver ?? null, order_id: o.id, order_code: o.code, amount: -p.amount, reason: o.type === 'preorder' && o.status === 'void' ? `Hoàn cọc đơn #${o.code}: cash` : vi ? vi.refund : `Trả lại cọc dư đơn #${o.code}: tiền mặt` });
    } else {
      audit('payment.received', p.at, p.staff, { device: o.device, order_id: o.id, order_code: o.code, amount: p.amount, reason: p.is_deposit ? `Cọc đơn hẹn: ${p.method}` : o.type === 'delivery' ? `app:${o.source} #${o.app_code}` : `${p.method}:${p.amount}` });
    }
  }
  if (o.discount_ref && o.discount_label && o.payAt) audit('promo.auto', o.payAt, o.staff, { order_id: o.id, order_code: o.code, amount: o.discount - o.points_discount || o.discount, reason: o.discount_label });
  if (o.points_used && o.payAt) audit('loyalty.redeem', o.payAt, o.staff, { order_id: o.id, order_code: o.code, amount: o.points_discount, reason: `${o.points_used} điểm` });
  const vi = (o as any).voidInfo;
  if (vi) audit('order.bill_void', vi.at, o.voided_by, { approver: vi.approver, device: o.device, order_id: o.id, order_code: o.code, amount: o.total, reason: o.void_reason ?? '', data: { stock_mode: vi.waste ? 'waste' : 'back', refund_mode: vi.refund } });
  if ((o as any).cancelAt) audit('order.preorder_cancel', (o as any).cancelAt, o.voided_by, { device: o.device, order_id: o.id, order_code: o.code, amount: o.total, reason: o.void_reason ?? '', data: { stock_mode: 'back', refund_mode: 'cash' } });
  const iv = (o as any).itemVoid;
  if (iv) audit('order.item_void', iv.at, o.staff, { approver: iv.approver, device: o.device, order_id: o.id, order_code: o.code, amount: iv.line.unit_price * iv.line.qty, reason: `${iv.line.item_name} ${iv.line.unit_name} x${iv.line.qty} — ${iv.line.void_reason}`, data: { stock_mode: 'back' } });
  if (o.app_check) audit('owner.app_check', o.app_checked_at!, ST.owner, { order_id: o.id, order_code: o.code, amount: o.total, reason: o.app_check === 'ok' ? `Có trên app ${o.source}` : `Đơn ${o.source} KHÔNG CÓ trên app` });

  // Lệnh in 2 ngày gần nhất (printing.md): phiếu bếp theo trạm + hóa đơn.
  if (o.day >= printFrom) {
    const rLines: ReceiptLine[] = o.lines.filter((l) => l.status !== 'void').map((l) => ({ item_name: l.item_name, unit_name: l.unit_name, qty: l.qty, unit_price: l.unit_price, options: l.options, note: l.note, station_id: l.station_id }));
    const kAt = o.type === 'preorder' ? o.kitchen_at : o.at;
    const late = o.day === TODAY && (kAt ?? 0) > T(TODAY, 20, 50);
    if (kAt) {
      for (const st of STATIONS) {
        const sl = rLines.filter((l) => l.station_id === st.id);
        if (!sl.length) continue;
        const label = o.type === 'table' ? `Bàn ${TABLE_NAME[o.table_id!]}` : o.type === 'delivery' ? `${o.source} #${o.app_code}` : ch;
        const err = o.day === TODAY && st.id === 'nau' && o.at > T(TODAY, 19, 0) && o.at < T(TODAY, 19, 20);
        ins('print_jobs', {
          id: uuidv7(kAt), store_id: S, order_id: o.id, type: 'kitchen', station_id: st.id, status: late ? 'pending' : err ? 'error' : 'done', tries: err ? 3 : late ? 0 : 1, reprint: 0,
          payload: buildKitchen({ station_name: st.name, queue_no: o.queue_no, code: o.code, at: kAt, channel_label: label, is_dine_in: o.is_dine_in, lines: sl, note: o.note }), error: err ? 'Máy in bếp không phản hồi (hết giấy?)' : null, ...stamp(kAt),
        });
      }
    }
    if (o.payAt && o.type !== 'delivery') {
      const pays = o.pays.filter((p) => !p.is_deposit && !p.is_refund && p.at === o.payAt).map((p) => ({ method: p.method, amount: p.amount, received: p.received, change: p.change }));
      ins('print_jobs', {
        id: uuidv7(o.payAt), store_id: S, order_id: o.id, type: 'receipt', station_id: null, status: late ? 'pending' : 'done', tries: late ? 0 : 1, reprint: 0,
        payload: buildReceipt({
          store: STORE, code: o.code, queue_no: o.queue_no, at: o.payAt, cashier: NAME[o.pays[0]?.staff ?? o.staff]!, channel_label: ch, lines: rLines, subtotal: o.subtotal,
          discount: o.discount - o.points_discount, discount_label: o.discount_label, points_used: o.points_used, points_discount: o.points_discount, total: o.total, payments: pays,
          customer: o.cust ? { phone: o.cust.phone, points_earned: o.points_earned, points_after: o.cust.total_points - o.cust.used_points } : null,
          deposit: o.deposit ?? undefined, info: o.type === 'table' ? [`Bàn: ${TABLE_NAME[o.table_id!]}`] : undefined,
        }),
        error: null, ...stamp(o.payAt),
      });
    }
  }
}
// In lại HĐ (cần PIN QL với NV order) — Hà in lại nhiều lần cùng 1 HĐ.
{
  const cands = orders.filter((o) => o.type === 'quick' && o.status === 'completed' && o.staff === ST.ha && o.day >= '2026-12-01');
  for (let i = 0; i < 6 && cands.length; i++) {
    const o = i < 3 ? cands[Math.min(5, cands.length - 1)]! : pick(cands);
    const at = o.at + ri(5, 40) * MIN;
    audit('order.reprint', at, ST.ha, { approver: managerOf(o.day), device: DEV.pos, order_id: o.id, order_code: o.code, amount: o.total, reason: pick(['Khách xin thêm hóa đơn', 'Máy in mờ', 'Khách làm mất hóa đơn']) });
  }
}

// ================================================================ chi phí + phiếu duyệt (approval-workflow.md)
const approvals: Array<Record<string, unknown>> = [];
function approval(x: { type: string; ref_id: string; payload: unknown; amount: number | null; reason: string; by: string; base: 'manager' | 'owner'; at: number; status: 'pending' | 'approved' | 'rejected' | 'expired'; decided_by?: string; decision_reason?: string; decidedAt?: number }) {
  const id = uuidv7(x.at);
  approvals.push({
    id, store_id: S, type: x.type, ref_id: x.ref_id, payload: JSON.stringify(x.payload), amount: x.amount, reason: x.reason, requested_by: x.by, requested_name: NAME[x.by],
    approver_base: x.base, status: x.status, decided_by: x.decided_by ?? null, decided_name: x.decided_by ? NAME[x.decided_by] : null,
    decided_at: x.status === 'pending' ? null : x.decidedAt ?? x.at + 25 * MIN, decision_reason: x.decision_reason ?? null, expires_at: x.at + 24 * 3600_000, ...stamp(x.at),
  });
  if (x.decided_by) audit('auth.approve', x.decidedAt ?? x.at + 25 * MIN, x.decided_by, { amount: x.amount, reason: `${x.status === 'approved' ? 'Duyệt' : 'Từ chối'}: ${x.reason}` });
  return id;
}
// Chi vượt hạn mức NV (≤ 200k/lần).
for (const [day, hh, by, desc, amt, status, decider, why] of [
  ['2026-11-24', 10, ST.ha, 'Sửa quạt hút bếp', 350000, 'approved', ST.lan, null],
  ['2026-12-03', 15, ST.mai, 'Thay bóng đèn bảng hiệu', 280000, 'approved', ST.lan, null],
  ['2026-12-09', 9, ST.ha, 'Mua bao bì in logo', 300000, 'rejected', ST.lan, 'Đã có đại lý giao, không mua lẻ'],
  ['2026-12-14', 15, ST.lan, 'Thay máy bơm nước', 2_500_000, 'pending', null, null],
  ['2026-12-14', 16, ST.mai, 'Sửa tủ kính trưng bày', 450000, 'pending', null, null],
] as const) {
  const at = T(day, hh, ri(0, 40));
  const e = expense(day, at, by, 'khac', desc, amt, { status, approved_by: status === 'approved' ? decider : null, void_reason: status === 'rejected' ? why : null });
  e.approval_id = approval({
    type: 'expense', ref_id: e.id, payload: { category: 'khac', description: desc, source: 'cash', photo: e.photo, recipient: null }, amount: amt, reason: `Chi vượt hạn mức: ${desc}`, by,
    base: by === ST.lan ? 'owner' : 'manager', at, status, decided_by: decider ?? undefined, decision_reason: why ?? undefined,
  });
}
// Nhập NL > 2.000.000₫ → chủ duyệt.
for (const a of ingApprovals) {
  approval({ type: 'ingredient_purchase', ref_id: a.batch, payload: { supplier: a.supplier, payment: a.payment, lines: a.lines }, amount: a.total, reason: `Phiếu nhập NL ${a.supplier} > 2.000.000₫`, by: a.staff, base: 'owner', at: a.at, status: a.at > T('2026-12-13', 0) ? 'pending' : 'approved', decided_by: a.at > T('2026-12-13', 0) ? undefined : ST.owner });
}
// Sửa phiếu nhập lò (đã duyệt) + hủy phiếu bỏ hàng (đang chờ).
{
  const day = '2026-12-12';
  const at = T(day, 7, 30);
  const oldId = uuidv7(T(day, 6, 5));
  const newId = uuidv7(at + 30 * MIN);
  ins('stock_logs', { id: oldId, store_id: S, business_date: day, product_id: 'heoquay', type: 'in', qty: 6500, con: null, unit_cost: 160000, reason: 'Mẻ sáng (cân nhầm)', staff_id: ST.tung, approved_by: null, void: 1, void_reason: 'Đã sửa: cân nhầm bì khay', voided_by: ST.owner, voided_at: at + 30 * MIN, ...stamp(T(day, 6, 5)) });
  ins('stock_logs', { id: newId, store_id: S, business_date: day, product_id: 'heoquay', type: 'in', qty: 0, con: null, unit_cost: 160000, reason: 'Mẻ sáng (cân nhầm) (sửa: cân nhầm bì khay)', staff_id: ST.lan, approved_by: ST.owner, void: 0, edit_of: oldId, ...stamp(at + 30 * MIN) });
  approval({ type: 'stock_edit', ref_id: oldId, payload: { new_qty: 0, new_id: newId, reason: 'cân nhầm bì khay' }, amount: null, reason: 'Sửa phiếu nhập Heo quay 6.500 g → 0 g (nhập trùng)', by: ST.lan, base: 'manager', at, status: 'approved', decided_by: ST.owner, decidedAt: at + 30 * MIN });
  audit('stock.edit', at, ST.lan, { reason: 'Gửi duyệt: Sửa phiếu nhập Heo quay 6.500 g → 0 g' });
  const at2 = T(TODAY, 19, 30);
  const logId = uuidv7(T(TODAY, 18, 50));
  const vq = Math.min(200, Math.max(0, fp.vitquay!.qty));
  ins('stock_logs', { id: logId, store_id: S, business_date: TODAY, product_id: 'vitquay', type: 'out', qty: vq, con: null, unit_cost: null, reason: 'Báo hỏng nhầm', staff_id: ST.mai, approved_by: ST.lan, void: 0, photo: 'demo/hang-bo.jpg', ...stamp(T(TODAY, 18, 50)) });
  fp.vitquay!.qty -= vq;
  fp.vitquay!.discard += vq;
  approval({ type: 'stock_void', ref_id: logId, payload: { reason: 'Báo nhầm, hàng vẫn bán được' }, amount: null, reason: `Hủy phiếu bỏ Vịt quay ${vq} g`, by: ST.lan, base: 'manager', at: at2, status: 'pending' });
  audit('stock.void', at2, ST.lan, { reason: `Gửi duyệt: Hủy phiếu bỏ Vịt quay ${vq} g` });
  // Phiếu hủy bỏ hàng 10/12 không ai duyệt → hết hạn 24h.
  const at3 = T('2026-12-10', 16, 10);
  const discard = stockLogDiscards.find((x) => x.day === '2026-12-10');
  if (discard) approval({ type: 'stock_void', ref_id: discard.id, payload: { reason: 'Muốn lấy lại phần đã bỏ' }, amount: null, reason: `Hủy phiếu bỏ ${discard.name} ${discard.qty} g`, by: ST.lan, base: 'manager', at: at3, status: 'expired', decision_reason: 'Hết hạn 24h', decidedAt: at3 + 24 * 3600_000 });
}
// ================================================================ ca: chốt két (shift-cashier.md)
for (const e of expenses) {
  if (e.shift && e.source === 'cash' && !e.voided_at && ['done', 'approved'].includes(e.status)) e.shift.expenses += e.amount;
}
const shiftList = [...shifts.values()].sort((a, b) => a.opened_at - b.opened_at);
for (const sh of shiftList) {
  const expected = sh.opening + sh.cash_in + sh.deposits - sh.expenses - sh.refunds;
  const open = sh.day === TODAY && sh.part === 'c';
  let diff = 0;
  if (sh.cashier === ST.ha && HA_SHORT[sh.day] && sh.part === 's') diff = HA_SHORT[sh.day]!;
  else if (chance(0.3)) diff = pick([-5000, -3000, -2000, 1000, 2000, 5000]);
  if (sh.day === '2026-11-19' && sh.part === 'c') diff = 15000;
  const counted = expected + diff;
  const keep = 1_000_000;
  const closedBy = managerOf(sh.day);
  const closed = sh.end + ri(3, 12) * MIN;
  const staffCounted = open ? null : counted + (chance(0.15) ? pick([-2000, 2000]) : 0);
  const note = Math.abs(diff) > 20000 ? pick(['NV nói thối nhầm cho khách', 'Chưa rõ lý do, NV xin kiểm tra camera', 'NV nhận thiếu tiền khách']) : null;
  const notReceived = sh.day === TODAY || (sh.day === '2026-12-13' && sh.part === 'c');
  ins('shifts', {
    id: sh.id, store_id: S, business_date: sh.day, name: sh.name, cashier_id: sh.cashier, opened_by: sh.opened_by, opening_cash: sh.opening, opened_at: sh.opened_at,
    staff_counted_cash: staffCounted, staff_counted_at: open ? null : closed - 4 * MIN, staff_note: staffCounted != null && staffCounted !== counted ? 'Đếm lại thấy lệch 2 nghìn' : null,
    expected_cash: open ? null : expected, counted_cash: open ? null : counted, diff: open ? null : diff, keep_cash: open ? null : keep, hand_over: open ? null : counted - keep,
    received: open || notReceived ? 0 : 1, received_by: open || notReceived ? null : ST.owner, received_at: open || notReceived ? null : T(addDays(sh.day, 1), 8, ri(0, 30)),
    note, closed_by: open ? null : closedBy, closed_at: open ? null : closed, created_at: sh.opened_at, updated_at: open ? sh.opened_at : closed,
  });
  audit('shift.open', sh.opened_at, sh.opened_by, { device: DEV.pos, amount: sh.opening, reason: `${sh.name} · ${NAME[sh.cashier]}` });
  audit('auth.login', sh.opened_at + MIN, sh.cashier, { device: DEV.pos, reason: 'Đăng nhập POS' });
  if (!open) {
    audit('shift.count', closed - 4 * MIN, sh.cashier, { amount: staffCounted, reason: '' });
    audit('shift.close', closed, closedBy, { amount: diff, reason: `${sh.name} · ${NAME[sh.cashier]} · lệch ${fmtK(diff)}₫${note ? ` — ${note}` : ''}`, data: { opening: sh.opening, cash_in: sh.cash_in, deposits: sh.deposits, expenses: sh.expenses, refunds: sh.refunds, expected, counted, keep, hand_over: counted - keep, alert: Math.abs(diff) > 20000 } });
    if (sh.day >= printFrom) ins('print_jobs', { id: uuidv7(closed), store_id: S, order_id: null, type: 'shift', station_id: null, status: 'done', tries: 1, reprint: 0, payload: buildShift({ name: sh.name, cashier: NAME[sh.cashier]!, from: sh.opened_at, to: closed, opening: sh.opening, cash_in: sh.cash_in, deposits: sh.deposits, expenses: sh.expenses, refunds: sh.refunds, expected, staff_counted: staffCounted, counted, diff, note, keep, hand_over: counted - keep }), error: null, ...stamp(closed) });
  }
}

for (const e of expenses) {
  ins('expenses', {
    id: e.id, store_id: S, business_date: e.day, shift_id: e.shift?.id ?? null, category: e.category, description: e.description, amount: e.amount, source: e.source, photo: e.photo,
    recipient: e.recipient, staff_id: e.staff, status: e.status, approval_id: e.approval_id ?? null, approved_by: e.approved_by ?? null, ref_type: e.ref_type ?? null, ref_id: e.ref_id ?? null,
    voided_at: e.voided_at ?? null, voided_by: e.voided_by ?? null, void_reason: e.void_reason ?? null, ...stamp(e.at),
  });
}
for (const a of approvals) ins('approval_requests', a);

// ================================================================ thịt sống: trả nợ trại hằng tuần (Chủ chuyển khoản)
for (const r of rawBuys) {
  const day = r.business_date as string;
  if (r.payment !== 'debt') continue;
  const flagged = Boolean(r.flag);
  if (flagged) continue; // lệch hóa đơn trại → chưa trả được
  // Trả vào thứ 2 kế tiếp cho các phiếu trước đó ≥ 3 ngày, trừ tuần này.
  let payDay = addDays(day, 1);
  while (weekday(payDay) !== 1) payDay = addDays(payDay, 1);
  if (payDay >= TODAY) continue;
  const at = T(payDay, 10, ri(0, 30));
  r.paid = 1;
  r.paid_at = at;
  r.farm_checked = 1;
  ins('expenses', { id: uuidv7(at), store_id: S, business_date: payDay, shift_id: null, category: 'nhapthit', description: `Trả nợ ${r.supplier}`, amount: r.amount, source: 'bank', photo: null, recipient: r.supplier, staff_id: ST.owner, status: 'done', approval_id: null, approved_by: null, ref_type: 'debt_pay', ref_id: r.id, voided_at: null, voided_by: null, void_reason: null, ...stamp(at) });
  audit('debt.pay', at, ST.owner, { amount: r.amount as number, reason: `Trả nợ ${r.supplier} (chuyển khoản)`, data: { kind: 'raw', id: r.id } });
}
for (const r of rawBuys) ins('raw_buys', r);
// Nguyên liệu ghi nợ tháng 11 → Chủ trả 01/12 (chuyển khoản), tháng 12 còn nợ.
{
  const debt = new Map<string, { supplier: string; total: number; batch: string }>();
  for (const r of ingRows) if (r.payment === 'debt' && String(r.business_date) < '2026-12-01') {
    const k = r.batch_id as string;
    const cur = debt.get(k) ?? { supplier: r.supplier as string, total: 0, batch: k };
    cur.total += r.total as number;
    debt.set(k, cur);
  }
  let k = 0;
  for (const d of debt.values()) {
    const at = T('2026-12-01', 10, 40 + k++);
    for (const r of ingRows) if (r.batch_id === d.batch) (r.paid = 1), (r.paid_at = at);
    ins('expenses', { id: uuidv7(at), store_id: S, business_date: '2026-12-01', shift_id: null, category: 'nhapphu', description: `Trả nợ ${d.supplier}`, amount: d.total, source: 'bank', photo: null, recipient: d.supplier, staff_id: ST.owner, status: 'done', approval_id: null, approved_by: null, ref_type: 'debt_pay', ref_id: d.batch, voided_at: null, voided_by: null, void_reason: null, ...stamp(at) });
    audit('debt.pay', at, ST.owner, { amount: d.total, reason: `Trả nợ ${d.supplier} (chuyển khoản)`, data: { kind: 'ingredient', id: d.batch } });
  }
}
for (const r of ingRows) ins('ingredient_purchases', r);
for (const sc of stockCounts) ins('stock_counts', sc);

// ================================================================ ngân hàng: giao dịch lạ / gán tay
for (const t of bankTx) ins('bank_transactions', t);
{
  const at = T('2026-12-08', 18, 22);
  ins('bank_transactions', { id: uuidv7(at), store_id: S, bank_ref: 'FT26120899001', amount: 250000, content: 'CHUYEN TIEN AN UONG', qr_code: null, payment_id: null, status: 'unmatched', received_at: at, raw: JSON.stringify({ demo: true }), ...stamp(at) });
  const at2 = T('2026-12-13', 12, 5);
  ins('bank_transactions', { id: uuidv7(at2), store_id: S, bank_ref: 'FT26121399002', amount: 95000, content: 'NGUYEN VAN A chuyen khoan', qr_code: null, payment_id: null, status: 'unmatched', received_at: at2, raw: JSON.stringify({ demo: true }), ...stamp(at2) });
}

// ================================================================ khách hàng, điểm
// Thưởng sinh nhật + điểm hết hạn (cron) + chặn tích điểm SĐT NV.
{
  const old = custs[custs.length - 1]!;
  const at = T('2026-11-21', 0, 0);
  pointLogs.push({ id: uuidv7(at), store_id: S, customer_id: old.id, order_id: null, type: 'expire', points: -(old.total_points - old.used_points), balance_after: 0, ...stamp(at) });
  old.used_points = old.total_points;
  const bday = custs.find((c) => c.seen && c.created_at > 0 && c.birthday)!;
  const at2 = T('2026-12-02', 10, 0);
  pointLogs.push({ id: uuidv7(at2), store_id: S, customer_id: bday.id, order_id: null, type: 'bonus', points: 50, balance_after: bday.total_points - bday.used_points + 50, ...stamp(at2) });
  bday.total_points += 50;
  for (const c of [old, bday]) (c as any).touched = true;
  for (const [d, hh] of [['2026-12-05', 11], ['2026-12-12', 18]] as const) audit('loyalty.staff_phone', T(d, hh, 15), ST.ha, { device: DEV.pos, reason: 'Nhập SĐT nhân viên (Hà) để tích điểm — đã chặn' });
}
for (const c of custs) {
  if (!c.seen || c.created_at <= 0) continue;
  ins('customers', { id: c.id, store_id: S, phone: c.phone, name: c.name, birthday: c.birthday, zalo_oa_id: c.zalo, total_points: c.total_points, used_points: c.used_points, visits: c.visits, spent: c.spent, last_visit: c.last_visit, ...stamp(c.created_at), updated_at: (c as any).touched ? NOW : Math.max(c.created_at, c.last_visit ?? 0) });
}
for (const p of pointLogs) ins('point_logs', p);

// ================================================================ tổng hợp ngày (cron 0:00 VN, DB-06)
for (const day of days) {
  if (day >= TODAY) continue;
  const os = orders.filter((o) => o.day === day);
  const ok = os.filter((o) => o.status !== 'void');
  const pays = orders.flatMap((o) => o.pays).filter((p) => p.day === day);
  const sum = (m: string) => pays.filter((p) => p.method === m).reduce((a, p) => a + p.amount, 0);
  const at = T(addDays(day, 1), 0, 0, 5);
  ins('daily_summaries', {
    store_id: S, business_date: day, orders: ok.length, revenue: ok.reduce((a, o) => a + o.total, 0), cash: sum('cash'), qr: sum('qr'), discount: ok.reduce((a, o) => a + o.discount, 0),
    voided: os.length - ok.length, sold_json: JSON.stringify(soldByDay.get(day) ?? {}), ...stamp(at),
  });
}

// ================================================================ chấm công + nghỉ phép (attendance.md)
const SCHED: Array<[string, number, number, number, number]> = [
  [ST.lan, 6, 50, 15, 40],
  [ST.ha, 6, 20, 14, 15],
  [ST.mai, 13, 45, 21, 45],
  [ST.tung, 4, 50, 13, 10],
  [ST.binh, 9, 30, 20, 30],
  [ST.phuc, 10, 30, 20, 45],
];
const attendance: Array<{ staff: string; day: string; in_at: number; out_at: number | null }> = [];
for (const day of days) {
  for (const [sid, ih, im, oh, om] of SCHED) {
    const roastSub = sid === ST.lan && !works(ST.tung, day);
    if (!works(sid, day)) continue;
    let inAt = T(day, roastSub ? 4 : ih, roastSub ? 50 : im) + ri(-8, 12) * MIN;
    let outAt: number | null = T(day, oh, om) + ri(-10, 15) * MIN;
    let edited = 0;
    let note: string | null = null;
    if (sid === ST.ha && day === '2026-12-08') (inAt = T(day, 7, 50)), (edited = 1), (note = 'Xe hư, đi muộn 1,5 giờ');
    if (sid === ST.mai && day === '2026-11-26') (edited = 1), (note = 'Quên bấm ra ca, QL sửa giờ');
    if (sid === ST.tung && day === '2026-12-13') outAt = null; // quên ra ca hôm qua
    if (day === TODAY && (sid === ST.mai || sid === ST.binh || sid === ST.phuc)) outAt = null; // còn đang làm
    const by = sid === ST.lan ? ST.owner : managerOf(day);
    const id = uuidv7(inAt);
    ins('attendance', { id, store_id: S, staff_id: sid, day, in_at: inAt, out_at: outAt, clocked_by: by, edited, note, created_at: inAt, updated_at: outAt ?? inAt });
    audit('attendance.clock', inAt, by, { reason: `${NAME[sid]} vào ca` });
    if (outAt) audit('attendance.clock', outAt, by, { reason: `${NAME[sid]} ra ca` });
    if (edited) audit('attendance.edit', outAt ?? inAt, managerOf(day), { reason: `${NAME[sid]}: ${note}` });
    attendance.push({ staff: sid, day, in_at: inAt, out_at: outAt });
  }
}
for (const l of LEAVES) ins('leaves', { id: uuidv7(T(l.day, 7, 0)), store_id: S, staff_id: l.staff, day: l.day, type: l.type, reason: l.reason, recorded_by: l.by, cancelled: l.cancelled ? 1 : 0, ...stamp(T(addDays(l.day, -1), 20, 0)) });

// Lương tháng 11 (attendance.md "Tính lương" → Sổ chi `luong`, ref payroll).
const WAGE: Record<string, ['hourly' | 'daily' | 'monthly', number, string]> = {
  [ST.owner]: ['monthly', 0, 'Sáng'],
  [ST.lan]: ['daily', 350000, 'Cả ngày'],
  [ST.ha]: ['hourly', 30000, 'Sáng'],
  [ST.tung]: ['daily', 320000, 'Sáng sớm'],
  [ST.binh]: ['daily', 260000, 'Cả ngày'],
  [ST.mai]: ['hourly', 28000, 'Chiều'],
  [ST.phuc]: ['daily', 250000, 'Cả ngày'],
};
let payrollNov = 0;
let payrollN = 0;
for (const [sid, [type, rate]] of Object.entries(WAGE)) {
  if (!rate) continue;
  const mine = attendance.filter((a) => a.staff === sid && a.day.startsWith('2026-11'));
  const hours = Math.round(mine.filter((a) => a.out_at).reduce((x, a) => x + (a.out_at! - a.in_at), 0) / 1_800_000) / 2;
  const paidLeave = LEAVES.filter((l) => l.staff === sid && l.day.startsWith('2026-11') && !l.cancelled && (l.type === 'P' || l.type === 'O')).length;
  const salary = type === 'hourly' ? Math.round(hours * rate) : type === 'daily' ? (new Set(mine.map((a) => a.day)).size + paidLeave) * rate : rate;
  if (salary > 0) (payrollNov += salary), payrollN++;
}

// ================================================================ sổ sách (bookkeeping.md) — chỉ dòng nhập tay / máy ghi cần lưu
const books: Array<Record<string, unknown>> = [];
function book(day: string, hh: number, group: string, direction: 'in' | 'out', fund: string, amount: number, description: string, x: Record<string, unknown> = {}) {
  const at = T(day, hh, ri(0, 50));
  books.push({ id: uuidv7(at), store_id: S, day, group, direction, fund, amount, description, doc: null, source: 'manual', period: null, pair_id: null, ref_type: null, ref_id: null, staff_id: ST.owner, edited: 0, deleted: 0, ...stamp(at), ...x });
}
book('2026-11-05', 10, 'matbang', 'out', 'bank', 8_000_000, 'Tiền thuê mặt bằng tháng 11', { period: '2026-11', doc: 'UNC 0511' });
book('2026-12-05', 10, 'matbang', 'out', 'bank', 8_000_000, 'Tiền thuê mặt bằng tháng 12', { period: '2026-12', doc: 'UNC 0512' });
book('2026-11-08', 11, 'diennuoc', 'out', 'bank', 420_000, 'Tiền nước tháng 10', { period: '2026-10' });
book('2026-12-08', 11, 'diennuoc', 'out', 'bank', 455_000, 'Tiền nước tháng 11', { period: '2026-11' });
book('2026-11-15', 9, 'von', 'in', 'bank', 10_000_000, 'Chủ góp thêm vốn mua lò quay thứ 2');
book('2026-11-20', 17, 'thukhac', 'in', 'cash', 150_000, 'Bán ve chai, thùng giấy');
book('2026-11-30', 15, 'khac', 'out', 'bank', 22_000, 'Phí quản lý tài khoản ngân hàng');
book('2026-12-01', 9, 'thue', 'out', 'bank', 1_500_000, 'Thuế khoán quý 4', { period: '2026-12', doc: 'Biên lai 4521' });
book('2026-12-10', 20, 'rutvon', 'out', 'bank', 5_000_000, 'Chủ rút tiền chi tiêu gia đình');
book('2026-11-22', 16, 'khac', 'out', 'cash', 120_000, 'Mua hoa cúng (ghi nhầm)', { deleted: 1 });
book('2026-12-02', 16, 'khac', 'out', 'cash', 180_000, 'Quà sinh nhật NV', { edited: 1 });
book('2026-12-03', 21, 'luong', 'out', 'bank', payrollNov, `Lương tháng 2026-11 — ${payrollN} nhân viên`, { source: 'auto_saved', period: '2026-11', ref_type: 'payroll', ref_id: '2026-11' });
// NV bồi thường thiếu két (ref shift_comp, mỗi ca 1 lần).
{
  const sh = shiftList.find((x) => x.day === '2026-12-04' && x.part === 's')!;
  book('2026-12-05', 8, 'boithuong', 'in', 'cash', 45000, `${NAME[ST.ha]} bồi thường thiếu két ca ${sh.name} 04/12`, { ref_type: 'shift_comp', ref_id: sh.id });
}
// Nộp tiền mặt vào ngân hàng mỗi thứ 2 (chuyển quỹ: 1 chi + 1 thu, cùng pair_id).
for (const day of days) {
  if (weekday(day) !== 1 || day >= TODAY) continue;
  const amt = ri(25, 45) * 1_000_000 / 10;
  const pair = uuidv7(T(day, 11, 0));
  book(day, 11, 'chuyenquy', 'out', 'cash', amt, 'Nộp tiền mặt vào tài khoản', { source: 'transfer', pair_id: pair });
  book(day, 11, 'chuyenquy', 'in', 'bank', amt, 'Nộp tiền mặt vào tài khoản', { source: 'transfer', pair_id: pair });
}
// App trả tiền về (Grab hằng tuần, Shopee 2 tuần) — số đã trừ phí 25%.
for (const [source, every] of [['GrabFood', 7], ['ShopeeFood', 14]] as const) {
  for (let d = addDays(FROM, every); d < TODAY; d = addDays(d, every)) {
    const sales = orders.filter((o) => o.source === source && o.status !== 'void' && o.day < d && o.day >= addDays(d, -every)).reduce((a, o) => a + o.total, 0);
    if (!sales) continue;
    book(d, 14, 'appve', 'in', 'bank', Math.round(sales * 0.75), `${source} trả tiền về`, { source: 'auto_saved', ref_type: 'app_settle', ref_id: source, doc: `${source === 'GrabFood' ? 'GF' : 'SF'}-STL-${d.replace(/-/g, '')}` });
  }
}
// Tài sản (Sổ sách › Tài sản): mua bằng NH / tiền mặt → dòng "Mua tài sản".
const ASSETS: Array<[string, number, number, string, 'bank' | 'cash' | 'existing', boolean]> = [
  ['Lò quay vịt inox', 18_000_000, 60, '2025-06-01', 'existing', true],
  ['Tủ kính trưng bày', 6_500_000, 36, '2025-06-01', 'existing', true],
  ['Tủ đông 400L', 7_200_000, 48, '2025-08-15', 'existing', true],
  ['Nồi cơm điện công nghiệp (cũ)', 1_200_000, 24, '2024-12-01', 'existing', false],
  ['Máy in nhiệt hóa đơn', 1_450_000, 24, '2026-11-03', 'bank', true],
  ['Máy tính bảng POS', 4_990_000, 36, '2026-11-03', 'bank', true],
  ['Lò quay vịt thứ 2', 12_000_000, 60, '2026-11-16', 'bank', true],
  ['Quạt hơi nước', 2_100_000, 24, '2026-12-02', 'cash', true],
];
for (const [name, price, months, bought, paid, active] of ASSETS) {
  const at = bought >= FROM ? T(bought, 15, 0) : T(FROM, 8, 0);
  const id = uuidv7(at);
  ins('assets', { id, store_id: S, name, price, months, bought_on: bought, paid_with: paid, active: active ? 1 : 0, ...stamp(at) });
  if (paid !== 'existing') books.push({ id: uuidv7(at + 1), store_id: S, day: bought, group: 'taisan', direction: 'out', fund: paid, amount: price, description: `Mua tài sản: ${name}`, doc: null, source: 'auto_saved', period: null, pair_id: null, ref_type: 'asset', ref_id: id, staff_id: ST.owner, edited: 0, deleted: 0, ...stamp(at) });
  audit('books.edit', at, ST.owner, { amount: price, reason: `Thêm tài sản: ${name}`, data: { action: 'asset' } });
}
audit('books.edit', T(FROM, 8, 5), ST.owner, { reason: 'Danh sách tài sản đã đủ', data: { action: 'assets_ok' } });
for (const b of books) ins('book_entries', b);

// Đối chiếu quỹ mỗi tối (FundCheck) + chốt ngày / khóa tháng (book_locks).
{
  let cashBal = 3_000_000;
  let bankBal = 25_000_000;
  for (const day of days) {
    if (day > LOCKED_UNTIL) break;
    const pays = orders.flatMap((o) => o.pays).filter((p) => p.day === day);
    const cashOut = expenses.filter((e) => e.day === day && e.source === 'cash' && !e.voided_at && ['done', 'approved'].includes(e.status)).reduce((a, e) => a + e.amount, 0);
    cashBal += pays.filter((p) => p.method === 'cash').reduce((a, p) => a + p.amount, 0) - cashOut;
    bankBal += pays.filter((p) => p.method === 'qr').reduce((a, p) => a + p.amount, 0);
    if (day >= '2026-12-01') {
      const at = T(day, 21, 50);
      const by = managerOf(day);
      const cd = day === '2026-12-04' ? -45000 : 0;
      ins('fund_checks', { id: uuidv7(at), store_id: S, day, fund: 'cash', expected: cashBal, actual: cashBal + cd, diff: cd, staff_id: by, ...stamp(at) });
      ins('fund_checks', { id: uuidv7(at + 1), store_id: S, day, fund: 'bank', expected: bankBal, actual: bankBal, diff: 0, staff_id: by, ...stamp(at + 1) });
    }
  }
}
const snap = (from: string, to: string) => {
  const os = orders.filter((o) => o.day >= from && o.day <= to && o.status !== 'void');
  const revenue = os.reduce((a, o) => a + o.total, 0);
  const app = os.filter((o) => o.type === 'delivery').reduce((a, o) => a + o.total, 0);
  const gross = Math.round(revenue - app * 0.25 - revenue * 0.42);
  const nDays = days.filter((d) => d >= from && d <= to).length;
  const pbt = Math.round(gross - (36_000_000 / 30) * nDays);
  return {
    revenue, orders: os.length, gross, profit_before_tax: pbt, profit_after_tax: Math.round(pbt - revenue * 0.045),
    shrink_g: stockCounts.filter((c) => (c.business_date as string) >= from && (c.business_date as string) <= to).reduce((a, c) => a + (c.variance as number), 0),
    stock_end: PRODUCTS.map((p) => ({ id: p.id, name: p.name, qty: 0 })),
  };
};
for (const day of days) {
  if (day > LOCKED_UNTIL) break;
  const at = T(day, 22, 5);
  const by = managerOf(day);
  const s = snap(day, day);
  ins('book_locks', { id: uuidv7(at), store_id: S, kind: 'day', period: day, snapshot: JSON.stringify(s), locked_by: by, locked_at: at, unlocked_by: null, unlocked_at: null, unlock_reason: null, ...stamp(at) });
  audit('books.lock', at, by, { amount: s.revenue, reason: `Chốt ngày ${day}`, data: { kind: 'day', period: day } });
}
{
  const at = T('2026-12-02', 9, 0);
  const s = snap('2026-11-01', '2026-11-30');
  ins('book_locks', { id: uuidv7(at), store_id: S, kind: 'month', period: '2026-11', snapshot: JSON.stringify(s), locked_by: ST.owner, locked_at: at, unlocked_by: null, unlocked_at: null, unlock_reason: null, ...stamp(at) });
  audit('books.lock', at, ST.owner, { amount: s.profit_after_tax, reason: 'Khóa sổ tháng 2026-11', data: { kind: 'month', period: '2026-11' } });
}

// ================================================================ đối chiếu của chủ: mua thử, thẻ phát hiện
{
  const mbs: Array<[string, string, number, string, string | null]> = [];
  for (const o of orders.filter((x) => (x as any).mystery)) mbs.push([o.day, new Date(o.at + 25_200_000).toISOString().slice(11, 16), o.total, o.code, NAME[o.staff]!]);
  mbs.push(['2026-12-10', '13:20', 170000, '', null], ['2026-12-13', '12:30', 65000, '', null]);
  const ids: string[] = [];
  for (const [day, time, amount, code, cashier] of mbs) {
    const at = T(day, Number(time.slice(0, 2)), Number(time.slice(3)) + 30);
    const id = uuidv7(at);
    ids.push(id);
    ins('mystery_buys', { id, store_id: S, business_date: day, buy_time: time, amount, note: code ? 'Người quen mua giúp, trả tiền mặt' : 'Nhờ người quen mua 1 phần, NV thu tiền mặt', order_code: code || null, cashier_name: cashier, staff_id: ST.owner, ...stamp(at) });
    audit('fraud.mystery', at, ST.owner, { amount, reason: code ? `Mua thử ${time} ${fmtK(amount)}₫ — khớp đơn #${code}` : `Mua thử ${time} ${fmtK(amount)}₫ — KHÔNG có đơn` });
  }
  const res = (day: string, at: number, finding: string, title: string, result: 'ok' | 'bad', note: string, whoName: string | null, money: number, reopened?: number) => {
    ins('finding_resolutions', { id: uuidv7(at), store_id: S, business_date: day, finding_id: finding, title, result, note, who: whoName, money, staff_id: ST.owner, reopened_at: reopened ?? null, reopened_by: reopened ? ST.owner : null, ...stamp(at) });
    audit('owner.finding_done', at, ST.owner, { amount: money, reason: `${title} → ${result === 'ok' ? 'Không sao' : 'Có sai phạm'}: ${note}` });
    if (reopened) audit('owner.finding_reopen', reopened, ST.owner, { reason: title });
  };
  const m1 = missingAppCodes.find((m) => m.day === '2026-12-10')!.order;
  res('2026-12-11', T('2026-12-11', 9, 40), `app:${m1.code}`, `Đơn GrabFood #${m1.code} (${fmtK(m1.total)}₫) không có trên app`, 'bad', 'Hà nhận ghi đơn quầy thành đơn Grab, đã trừ lương', 'Hà', m1.total);
  res('2026-12-11', T('2026-12-11', 9, 50), `mt:${ids[2]}`, `Mua thử lúc 13:20, trả 170.000₫: không có đơn nào trên máy`, 'bad', 'Xem camera: Hà thu tiền nhưng không bấm máy', 'Hà', 170000);
  const m2 = missingAppCodes.find((m) => m.day === '2026-12-13')!.order;
  res('2026-12-14', T('2026-12-14', 9, 30), `app:${m2.code}`, `Đơn GrabFood #${m2.code} (${fmtK(m2.total)}₫) không có trên app`, 'ok', 'Tưởng khách hủy trên app', 'Hà', m2.total, T('2026-12-14', 10, 5));
}

// ================================================================ thiết bị, mã ghép, nhật ký hệ thống
{
  const dv = (id: string, kind: string, name: string, at: number, extra: Record<string, unknown> = {}) =>
    ins('devices', { id, store_id: S, kind, name, token_hash: randomHex(32), offline_salt: randomHex(16), revoked_at: null, last_seen_at: NOW - ri(1, 30) * MIN, ...stamp(at), ...extra });
  dv(DEV.manage, 'manage', 'Web Quản lý', T(FROM, 6, 0));
  dv(DEV.pos, 'pos', 'Máy quầy (mẫu)', T(FROM, 6, 0));
  dv(DEV.display, 'display', 'Màn khách (mẫu)', T(FROM, 6, 1));
  dv(DEV.printer, 'print_bridge', 'Máy in quầy (mẫu)', T(FROM, 6, 2));
  dv(DEV.pos2, 'pos', 'Điện thoại Lan', T('2026-12-11', 9, 40), { revoked_at: T('2026-12-12', 8, 15), last_seen_at: T('2026-12-11', 21, 0) });
  for (const [id, name, kind, at, by] of [[DEV.pos, 'Máy quầy (mẫu)', 'pos', T(FROM, 6, 0), ST.owner], [DEV.display, 'Màn khách (mẫu)', 'display', T(FROM, 6, 1), ST.owner], [DEV.printer, 'Máy in quầy (mẫu)', 'print_bridge', T(FROM, 6, 2), ST.owner], [DEV.pos2, 'Điện thoại Lan', 'pos', T('2026-12-11', 9, 40), ST.lan]] as const) {
    audit('device.pair', at, by, { device: id, reason: `${kind} · ${name}` });
  }
  audit('device.revoke', T('2026-12-12', 8, 15), ST.owner, { device: DEV.pos2, reason: 'Thu hồi: máy cá nhân, không dùng bán hàng' });
  ins('pairing_codes', { code: String(ri(100000, 999999)), store_id: S, kind: 'pos', name: 'Điện thoại Lan', created_by: ST.lan, expires_at: T('2026-12-11', 9, 48), used_at: T('2026-12-11', 9, 40), ...stamp(T('2026-12-11', 9, 38)) });
  ins('pairing_codes', { code: String(ri(100000, 999999)), store_id: S, kind: 'display', name: 'Màn khách 2', created_by: ST.owner, expires_at: T('2026-12-13', 15, 10), used_at: null, ...stamp(T('2026-12-13', 15, 0)) });
  audit('settings.change', T(FROM, 7, 0), ST.owner, { reason: 'Cài đặt quán: giờ mở cửa, mức lệch két 20.000₫' });
  audit('staff.pin_reset', T('2026-12-02', 8, 30), ST.owner, { reason: 'Đặt lại PIN cho Mai (quên PIN)' });
  audit('staff.edit', T('2026-11-15', 21, 0), ST.owner, { reason: 'Tuấn nghỉ việc — khóa tài khoản' });
  for (const p of PROMOS) audit('promo.edit', p.created_at, ST.owner, { reason: `Tạo KM: ${p.name}` });
  audit('promo.edit', T('2026-11-23', 21, 0), ST.owner, { reason: 'Tạm dừng KM: Thứ 2 vui vẻ giảm 5%' });
  for (const [d, hh, mm] of [['2026-12-09', 10, 12], ['2026-12-09', 10, 13], ['2026-12-12', 14, 2]] as const) audit('auth.pin_fail', T(d, hh, mm), ST.mai, { device: DEV.pos, reason: 'Sai PIN' });
  for (const [d, hh] of [['2026-12-04', 15], ['2026-12-10', 11], ['2026-12-12', 16]] as const) audit('cash.drawer_open', T(d, hh, ri(0, 59)), ST.ha, { device: DEV.pos, reason: 'Mở két không bán hàng (đổi tiền lẻ)' });
  for (const [d, n] of [['2026-12-08', 3], ['2026-12-10', 4], ['2026-12-12', 2], ['2026-11-25', 1]] as const) for (let i = 0; i < n; i++) audit('order.cart_clear', T(d, ri(9, 13), ri(0, 59)), ST.ha, { device: DEV.pos, amount: ri(4, 35) * 10000, reason: 'Xóa giỏ chưa thanh toán' });
  // Đăng nhập Quản lý của chủ mỗi sáng.
  for (const day of days) audit('auth.login', T(day, 8, ri(0, 30)), ST.owner, { device: DEV.manage, reason: 'Đăng nhập Quản lý' });
  // Hết món trong ngày.
  for (const day of ['2026-11-21', '2026-12-05', '2026-12-12', TODAY]) audit('menu.sold_out', T(day, 19, ri(10, 50)), managerOf(day), { reason: 'Gà quay: hết món' });
}

// ================================================================ đơn hàng (xuất sau cùng vì đã gán mã + điểm)
for (const o of orders) {
  ins('orders', {
    id: o.id, store_id: S, business_date: o.day, code: o.code, type: o.type, channel: o.channel, source: o.source, table_id: o.table_id, customer_id: o.cust?.id ?? null,
    customer_name: o.customer_name, phone: o.phone, address: o.address, app_code: o.app_code, pickup_at: o.pickup_at, deposit: o.deposit, deposit_method: o.deposit_method,
    is_dine_in: o.is_dine_in ? 1 : 0, queue_no: o.queue_no, status: o.status, subtotal: o.subtotal, discount: o.discount, discount_type: o.discount_type, discount_ref: o.discount_ref,
    discount_label: o.discount_label, points_used: o.points_used, points_discount: o.points_discount, points_earned: o.points_earned, total: o.total, method: o.method, mix: o.mix,
    cod_due: 0, shift_id: o.shift?.id ?? null, staff_id: o.staff, device_id: o.device, price_mismatch: 0, synced_at: null, ready_at: o.ready_at, closed_at: o.closed_at,
    voided_at: o.voided_at, voided_by: o.voided_by, void_reason: o.void_reason, note: o.note, kitchen_at: o.kitchen_at, app_check: o.app_check, app_checked_by: o.app_checked_by,
    app_checked_at: o.app_checked_at, created_at: o.at, updated_at: o.voided_at ?? o.closed_at ?? o.at,
  });
}

// ================================================================ ghép SQL
const DEL_TABLES = [
  'approval_requests', 'approver_tokens', 'assets', 'attendance', 'audit_log', 'bank_transactions', 'book_entries', 'book_locks', 'customers', 'daily_summaries',
  'device_staff_pins', 'devices', 'expenses', 'finding_resolutions', 'fund_checks', 'idempotency_keys', 'ingredient_counts', 'ingredient_purchases', 'ingredients',
  'leaves', 'mystery_buys', 'order_items', 'orders', 'pairing_codes', 'payments', 'point_logs', 'print_jobs', 'promotions', 'raw_buys', 'raw_counts', 'raw_losses',
  'raw_meats', 'sessions', 'shifts', 'stock_counts', 'stock_logs',
];
const pre: string[] = [
  '-- Sinh tự động bởi scripts/gen-seed-rich.ts — KHÔNG sửa tay. Dữ liệu mẫu, không phải dữ liệu thật.',
  `-- Khoảng thời gian: ${FROM} → ${TODAY}. Chạy SAU seed.sql. Xóa toàn bộ dữ liệu nghiệp vụ cũ (kể cả thiết bị đã ghép, phiên đăng nhập).`,
  '-- Tạm bỏ trigger chỉ-ghi-thêm (DB-05) để xóa/nạp lại; tạo lại ở cuối file.',
  'DROP TRIGGER IF EXISTS audit_log_no_update;',
  'DROP TRIGGER IF EXISTS audit_log_no_delete;',
  'DROP TRIGGER IF EXISTS payments_no_update;',
  'DROP TRIGGER IF EXISTS payments_no_delete;',
  'DROP TRIGGER IF EXISTS stock_logs_no_update;',
  'DROP TRIGGER IF EXISTS stock_logs_no_delete;',
  'DROP TRIGGER IF EXISTS point_logs_no_update;',
  'DROP TRIGGER IF EXISTS point_logs_no_delete;',
  ...DEL_TABLES.map((t) => `DELETE FROM ${t} WHERE store_id = '${S}';`),
  `DELETE FROM staff WHERE id IN ('${ST.mai}', '${ST.phuc}', '${ST.tuan}');`,
  `DELETE FROM tables WHERE store_id = '${S}' AND id IN ('n1', 'n2', 'n3', 'n4');`,
  `DELETE FROM areas WHERE store_id = '${S}' AND id = 'ngoai';`,
];
// Quán + NV + danh mục bổ sung.
const pepper = readPepper();
const staffRows: string[] = [];
for (const [id, name, role, pin, phone, active] of [
  [ST.mai, 'Mai', 'staff', '72948', '0944444444', 1],
  [ST.phuc, 'Phúc (chặt)', 'chop', null, '0955555555', 1],
  [ST.tuan, 'Tuấn', 'staff', null, null, 0],
] as const) {
  const salt = pin ? randomHex(16) : null;
  const hash = pin && salt ? await hashPin(pin, salt, pepper) : null;
  const lookup = pin ? await pinLookup(S, pin, pepper) : null;
  const at = id === ST.tuan ? T('2026-08-01', 8, 0) : T('2026-10-20', 8, 0);
  staffRows.push(`INSERT INTO staff (id, store_id, name, role_id, pin_salt, pin_hash, pin_lookup, phone, active, locked, pin_fails, wage_type, wage_rate, shift, created_at, updated_at) VALUES (${[id, S, name, role, salt, hash, lookup, phone, active, active ? 0 : 1, 0, WAGE[id]?.[0] ?? 'daily', WAGE[id]?.[1] ?? 0, WAGE[id]?.[2] ?? null, at, at].map(q).join(', ')});`);
}
for (const [sid, [type, rate, shiftName]] of Object.entries(WAGE)) {
  if ([ST.mai, ST.phuc].includes(sid as any)) continue;
  staffRows.push(`UPDATE staff SET wage_type = ${q(type)}, wage_rate = ${rate}, shift = ${q(shiftName)}, updated_at = ${T(FROM, 7, 0)} WHERE id = ${q(sid)};`);
}
const setup: string[] = [
  `UPDATE stores SET paid_leave = 1, fixed_cost = '{"rent":8000000,"salary":24000000,"util":3000000,"other":1000000}', tax_rate = 45, opening_cash = 3000000, opening_bank = 25000000, books_start = '${FROM}', food_cost_threshold = 400, cash_diff_limit = 20000, milestone_gift_item_id = 'comvit', locked_until = '${LOCKED_UNTIL}', wifi_note = 'WiFi: QuanQuay · MK: vitquay123' WHERE id = '${S}';`,
  ...staffRows,
  `INSERT INTO areas (id, store_id, name, created_at, updated_at) VALUES ('ngoai', '${S}', 'Ngoài trời', ${T(FROM, 7, 0)}, ${T(FROM, 7, 0)});`,
  ...['n1', 'n2', 'n3', 'n4'].map((t, i) => `INSERT INTO tables (id, store_id, area_id, name, seats, created_at, updated_at) VALUES ('${t}', '${S}', 'ngoai', 'Ngoài ${i + 1}', ${i < 2 ? 6 : 4}, ${T(FROM, 7, 0)}, ${T(FROM, 7, 0)});`),
];
for (const r of RAW) ins('raw_meats', { id: r.id, store_id: S, name: r.name, per_con: r.per_con, ...stamp(T(FROM, 7, 0)) });
for (const i of ING) ins('ingredients', { id: i.id, store_id: S, name: i.name, unit: i.unit, stock: ingStock[i.id], low: i.low, cost: i.cost, off: 0, ...stamp(T(FROM, 7, 0)), updated_at: NOW });
ins('ingredients', { id: 'tuongot', store_id: S, name: 'Tương ớt (ngừng dùng)', unit: 'chai', stock: 0, low: 0, cost: 18000, off: 1, ...stamp(T(FROM, 7, 0)) });
for (const p of PROMOS) {
  ins('promotions', {
    id: p.id, store_id: S, name: p.name, type: p.type, value: p.value, max_discount: p.max_discount, buy: p.buy ? JSON.stringify(p.buy) : null, gift: p.gift ? JSON.stringify(p.gift) : null,
    combo: null, min_order: p.min_order, hours: p.hours ? JSON.stringify(p.hours) : null, weekdays: p.weekdays ? JSON.stringify(p.weekdays) : null, start_date: p.start_date, end_date: p.end_date,
    channels: p.channels ? JSON.stringify(p.channels) : null, usage_limit: p.usage_limit, per_customer: p.per_customer, used: p.used, active: p.active ? 1 : 0, created_by: p.created_by, ...stamp(p.created_at),
  });
}
const fpUpdates = PRODUCTS.map((p) => {
  const f = fp[p.id]!;
  return `UPDATE finished_products SET qty = ${Math.max(0, f.qty)}, cost = ${f.cost}, sold = ${f.sold}, discard = ${f.discard}, meal = ${f.meal}, shrink = 0, sold_out_at = ${q(f.sold_out_at)}, off = 0, updated_at = ${NOW} WHERE store_id = '${S}' AND id = '${p.id}';`;
});

const post = [
  'CREATE TRIGGER IF NOT EXISTS audit_log_no_update BEFORE UPDATE ON audit_log BEGIN SELECT RAISE(ABORT, \'audit_log is append-only\'); END;',
  'CREATE TRIGGER IF NOT EXISTS audit_log_no_delete BEFORE DELETE ON audit_log BEGIN SELECT RAISE(ABORT, \'audit_log is append-only\'); END;',
  `CREATE TRIGGER IF NOT EXISTS payments_no_update BEFORE UPDATE ON payments
WHEN NOT (
  OLD.id IS NEW.id AND OLD.order_id IS NEW.order_id AND OLD.method IS NEW.method
  AND OLD.amount IS NEW.amount AND OLD.received IS NEW.received AND OLD.change IS NEW.change
  AND OLD.is_deposit IS NEW.is_deposit AND OLD.is_refund IS NEW.is_refund
  AND OLD.created_at IS NEW.created_at AND OLD.business_date IS NEW.business_date
)
BEGIN SELECT RAISE(ABORT, 'payments is append-only'); END;`,
  'CREATE TRIGGER IF NOT EXISTS payments_no_delete BEFORE DELETE ON payments BEGIN SELECT RAISE(ABORT, \'payments is append-only\'); END;',
  `CREATE TRIGGER IF NOT EXISTS stock_logs_no_update BEFORE UPDATE ON stock_logs
WHEN NOT (
  OLD.id IS NEW.id AND OLD.product_id IS NEW.product_id AND OLD.type IS NEW.type
  AND OLD.qty IS NEW.qty AND OLD.con IS NEW.con AND OLD.reason IS NEW.reason
  AND OLD.staff_id IS NEW.staff_id AND OLD.approved_by IS NEW.approved_by
  AND OLD.created_at IS NEW.created_at AND OLD.business_date IS NEW.business_date
  AND OLD.edit_of IS NEW.edit_of AND OLD.photo IS NEW.photo
  AND OLD.void = 0
)
BEGIN SELECT RAISE(ABORT, 'stock_logs is append-only (only void allowed once)'); END;`,
  'CREATE TRIGGER IF NOT EXISTS stock_logs_no_delete BEFORE DELETE ON stock_logs BEGIN SELECT RAISE(ABORT, \'stock_logs is append-only\'); END;',
  'CREATE TRIGGER IF NOT EXISTS point_logs_no_update BEFORE UPDATE ON point_logs BEGIN SELECT RAISE(ABORT, \'point_logs is append-only\'); END;',
  'CREATE TRIGGER IF NOT EXISTS point_logs_no_delete BEFORE DELETE ON point_logs BEGIN SELECT RAISE(ABORT, \'point_logs is append-only\'); END;',
];

const body: string[] = [];
const counts = new Map<string, number>();
for (const key of groupOrder) {
  const g = groups.get(key)!;
  counts.set(g.table, (counts.get(g.table) ?? 0) + g.rows.length);
  for (let i = 0; i < g.rows.length; i += 60) {
    body.push(`INSERT INTO ${g.table} (${g.cols.map((c) => `"${c}"`).join(', ')}) VALUES\n${g.rows.slice(i, i + 60).join(',\n')};`);
  }
}
writeFileSync(join(root, 'seed', 'seed-rich.sql'), [...pre, ...setup, ...body, ...fpUpdates, ...post].join('\n') + '\n');
console.log(`seed/seed-rich.sql (${FROM} → ${TODAY})`);
for (const [t, n] of [...counts].sort((a, b) => a[0].localeCompare(b[0]))) console.log(`  ${t.padEnd(22)} ${n}`);
