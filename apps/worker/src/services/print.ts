/**
 * Dựng nội dung in ở server (PRN-04) theo mẫu ui/printing.md, xuất ESC/POS base64.
 * Giới hạn bản đầu: máy in nhiệt giá rẻ thường không có bảng mã tiếng Việt chung → in KHÔNG DẤU (ASCII).
 * Khổ 80mm, font A: 42 cột (an toàn cho cả máy 42 và 48 cột).
 */
import { formatDateTime, formatMoney, maskPhone } from '@pos/shared';

export const COLS = 42;

const ESC = 0x1b;
const GS = 0x1d;

export function ascii(text: string): string {
  return text
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'D')
    .replace(/₫/g, 'd')
    .replace(/[‐-―−]/g, '-')
    .replace(/[‘’]/g, "'")
    .replace(/[“”]/g, '"')
    .replace(/[·•]/g, '.')
    .replace(/…/g, '...')
    .replace(/[\u00a0\u2007\u202f]/g, ' ')
    .replace(/[^\x20-\x7e]/g, '?');
}

class Doc {
  private bytes: number[] = [ESC, 0x40];
  raw(...b: number[]) {
    this.bytes.push(...b);
    return this;
  }
  text(s: string) {
    for (const ch of ascii(s)) this.bytes.push(ch.charCodeAt(0));
    this.bytes.push(0x0a);
    return this;
  }
  align(a: 'left' | 'center' | 'right') {
    return this.raw(ESC, 0x61, a === 'left' ? 0 : a === 'center' ? 1 : 2);
  }
  bold(on: boolean) {
    return this.raw(ESC, 0x45, on ? 1 : 0);
  }
  /** Cỡ chữ: 0 thường, 1 cao gấp đôi, 2 to gấp đôi cả 2 chiều, 3 rất to (số thứ tự). */
  size(n: 0 | 1 | 2 | 3) {
    return this.raw(GS, 0x21, [0x00, 0x01, 0x11, 0x33][n]!);
  }
  line(ch = '-') {
    return this.text(ch.repeat(COLS));
  }
  /** Trái ... phải trên cùng 1 dòng. */
  lr(left: string, right: string) {
    const l = ascii(left);
    const r = ascii(right);
    const space = COLS - l.length - r.length;
    if (space >= 1) return this.text(l + ' '.repeat(space) + r);
    return this.text(l).text(' '.repeat(Math.max(0, COLS - r.length)) + r);
  }
  feed(n = 1) {
    return this.raw(ESC, 0x64, n);
  }
  /** Mở két (chân 2) — chỉ khi đơn có tiền mặt. */
  drawer() {
    return this.raw(ESC, 0x70, 0x00, 0x19, 0xfa);
  }
  cut() {
    return this.feed(3).raw(GS, 0x56, 0x42, 0x00);
  }
  base64(): string {
    let s = '';
    for (const b of this.bytes) s += String.fromCharCode(b);
    return btoa(s);
  }
}

const m = (v: number) => formatMoney(v);

export interface ReceiptLine {
  item_name: string;
  unit_name: string;
  qty: number;
  unit_price: number;
  options: Array<{ name: string; extra_price: number }>;
  note: string;
  station_id: string | null;
}

export interface ReceiptData {
  store: { name: string; address: string; phone: string };
  code: string;
  queue_no: number | null;
  at: number;
  cashier: string;
  channel_label: string;
  lines: ReceiptLine[];
  subtotal: number;
  discount: number;
  discount_label: string | null;
  points_used: number;
  points_discount: number;
  total: number;
  payments: Array<{ method: 'cash' | 'qr' | 'mix' | 'cod' | 'app'; amount: number; received: number | null; change: number | null }>;
  customer: { phone: string; points_earned: number; points_after: number } | null;
  /** Đơn hẹn: "Đã cọc: XX₫" (preorder.md "Thanh toán đơn hẹn"). */
  deposit?: number;
  /** Dòng thông tin thêm dưới kênh (bàn, giờ hẹn, mã app). */
  info?: string[];
  reprint?: { n: number; by: string; reason: string; at: number } | null;
}

const METHOD_LABEL: Record<string, string> = {
  cash: 'Tiền mặt',
  qr: 'Chuyển khoản QR',
  mix: 'Tiền mặt + QR',
  cod: 'Người giao thu hộ',
  app: 'App trả',
};

/** Hóa đơn khách (printing.md mục 1, reprint mục 3). */
export function buildReceipt(r: ReceiptData): string {
  const d = new Doc();
  if (r.reprint) {
    d.align('center').bold(true).text(`*** BẢN IN LẠI (lần ${r.reprint.n}) ***`).bold(false);
  }
  d.align('center').line('=').bold(true).size(1).text(r.store.name).size(0).bold(false);
  if (r.store.address) d.text(r.store.address);
  if (r.store.phone) d.text(`ĐT: ${r.store.phone}`);
  d.line('=').align('left');
  d.text(`HĐ: #${r.code}`).text(`Ngày: ${formatDateTime(r.at)}`).text(`NV: ${r.cashier}`).text(`Kênh: ${r.channel_label}`);
  for (const x of r.info ?? []) d.text(x);
  d.line();
  for (const l of r.lines) {
    d.lr(`${l.item_name} ${l.unit_name}${l.qty > 1 ? ` x${l.qty}` : ''}`, m(l.unit_price * l.qty));
    for (const o of l.options) d.lr(`  + ${o.name}`, o.extra_price ? m(o.extra_price * l.qty) : '');
  }
  d.line();
  d.lr('Tạm tính', m(r.subtotal));
  if (r.discount) d.lr(r.discount_label ?? 'Giảm giá', `-${m(r.discount)}`);
  if (r.points_discount) d.lr(`Điểm (${r.points_used}đ)`, `-${m(r.points_discount)}`);
  d.line();
  d.bold(true).lr('THANH TOÁN', m(r.total)).bold(false);
  if (r.deposit) {
    d.lr('Đã cọc', m(r.deposit));
    d.bold(true).lr('CÒN PHẢI TRẢ', m(Math.max(0, r.total - r.deposit))).bold(false);
  }
  for (const p of r.payments) {
    d.lr(METHOD_LABEL[p.method] ?? p.method, m(p.method === 'cash' && p.received != null ? p.received : p.amount));
    if (p.method === 'cash' && p.change) d.lr('Thối lại', m(p.change));
  }
  if (r.customer) {
    d.line();
    d.text(`Tích điểm: +${r.customer.points_earned} điểm`);
    d.text(`Tổng điểm: ${r.customer.points_after} điểm`);
    d.text(`Thành viên: ${maskPhone(r.customer.phone)}`);
  }
  if (r.queue_no != null) {
    d.line().align('center').text('SỐ THỨ TỰ').bold(true).size(3).text(String(r.queue_no)).size(0).bold(false);
  }
  d.align('center').line('=').text('Cảm ơn quý khách!').text('Hẹn gặp lại lần sau!').line('=');
  if (r.reprint) {
    d.bold(true).text('*** BẢN IN LẠI ***').bold(false).align('left');
    d.text(`In lại bởi: ${r.reprint.by}`).text(`Lý do: ${r.reprint.reason}`).text(`Lúc: ${formatDateTime(r.reprint.at)}`);
    d.line('=');
  }
  if (!r.reprint && r.payments.some((p) => p.method === 'cash')) d.drawer();
  return d.cut().base64();
}

/** Phiếu bếp theo từng trạm (printing.md mục 2: "Mỗi station nhận phiếu riêng"). */
export function buildKitchen(k: {
  station_name: string;
  queue_no: number | null;
  code: string;
  at: number;
  channel_label: string;
  is_dine_in: boolean;
  lines: ReceiptLine[];
  /** Ghi chú đơn (printing.md mục 2 "Ghi chú: Để riêng 2 hộp"). */
  note?: string | null;
}): string {
  const d = new Doc();
  d.align('center').line('=').bold(true).text(`PHIẾU BẾP — ${k.station_name.toUpperCase()}`).bold(false).line('=');
  d.align('left');
  if (k.queue_no != null) d.bold(true).size(2).text(`Số ${k.queue_no}`).size(0).bold(false);
  const clock = formatDateTime(k.at).slice(-5);
  d.text(`Đơn #${k.code} | ${clock} | ${k.channel_label}${k.is_dine_in ? ' | ĂN TẠI CHỖ' : ''}`);
  d.line();
  for (const l of k.lines) {
    d.bold(true).size(1).text(`[x${l.qty}] ${l.item_name} ${l.unit_name}`).size(0).bold(false);
    for (const o of l.options) d.text(`     + ${o.name}`);
    if (l.note) d.text(`     >> ${l.note}`);
    d.text('');
  }
  if (k.note) d.line().text(`Ghi chú: ${k.note}`);
  d.line('=');
  return d.cut().base64();
}

export function channelLabel(channel: string, isDineIn: boolean): string {
  if (channel === 'counter') return isDineIn ? 'Ăn tại chỗ' : 'Quầy';
  return { dine_in: 'Ăn tại chỗ', table: 'Bàn', preorder: 'Đặt trước', delivery: 'Giao hàng' }[channel] ?? channel;
}

/** Phiếu chốt ca (printing.md mục 4). */
export function buildShift(x: {
  name: string;
  cashier: string;
  from: number;
  to: number;
  opening: number;
  cash_in: number;
  deposits: number;
  expenses: number;
  refunds: number;
  expected: number;
  staff_counted: number | null;
  counted: number;
  diff: number;
  note: string | null;
  keep: number;
  hand_over: number;
}): string {
  const d = new Doc();
  d.align('center').line('=').bold(true).text('BÁO CÁO CHỐT CA').bold(false).line('=').align('left');
  d.text(`Ca: ${x.name} | NV: ${x.cashier}`);
  d.text(`Từ: ${formatDateTime(x.from).slice(-5)} -> ${formatDateTime(x.to).slice(-5)}`);
  d.line();
  d.lr('Tiền đầu ca:', m(x.opening)).lr('Thu mặt:', m(x.cash_in)).lr('Cọc nhận:', m(x.deposits)).lr('Chi từ két:', m(x.expenses));
  if (x.refunds) d.lr('Hoàn tiền mặt:', m(x.refunds));
  d.line();
  d.bold(true).lr('Két phải có:', m(x.expected)).bold(false);
  if (x.staff_counted != null) d.lr('NV đếm:', m(x.staff_counted));
  d.lr('QL đếm:', m(x.counted)).lr('Chênh lệch:', `${x.diff > 0 ? '+' : ''}${m(x.diff)}`);
  if (x.note) d.text(`Lý do: ${x.note}`);
  d.line();
  d.lr('Để lại két:', m(x.keep)).lr('Nộp chủ:', m(x.hand_over));
  d.line('=');
  return d.cut().base64();
}

/** Phiếu chốt kho (printing.md mục 5). Khối lượng hiện theo kg. */
export function buildStockCount(x: {
  day: string;
  by: string;
  rows: Array<{ name: string; pos: number; actual: number }>;
  note: string | null;
}): string {
  const kg = (g: number) => (g / 1000).toFixed(1).replace('.', ',');
  const d = new Doc();
  d.align('center').line('=').bold(true).text('BÁO CÁO CHỐT KHO').bold(false).line('=').align('left');
  d.text(`Ngày: ${x.day.split('-').reverse().join('/')}`).text(`Người cân: ${x.by}`);
  d.line();
  const diffs: string[] = [];
  for (const r of x.rows) {
    const diff = r.actual - r.pos;
    d.text(`${r.name}: Máy=${kg(r.pos)} | Cân=${kg(r.actual)} | ${diff === 0 ? 'OK' : (diff > 0 ? '+' : '') + kg(diff)}`);
    if (diff) diffs.push(`${r.name} ${diff > 0 ? '+' : ''}${kg(diff)}kg`);
  }
  d.line();
  if (diffs.length) d.text(`Chênh lệch: ${diffs.join(', ')}`);
  if (x.note) d.text(`Lý do: ${x.note}`);
  d.line('=');
  return d.cut().base64();
}
