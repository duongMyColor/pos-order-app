/** Hằng số + tiện ích dùng chung của Sổ sách (features/bookkeeping.md). */
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { businessDate } from '@pos/shared';
import { toast } from '../../../design-system/components';
import { errorMessage, getAuth } from '../../../shared/api';

export type PeriodKey = 'today' | '7d' | 'month' | 'prev_month' | 'custom';
export interface Period {
  period: PeriodKey;
  from: string;
  to: string;
}

export const GROUP_LABEL: Record<string, string> = {
  ban: 'Bán hàng', thukhac: 'Thu khác', coc: 'Tiền cọc', appve: 'App trả tiền về', von: 'Góp vốn', phiapp: 'Phí app Grab/Shopee',
  hoantien: 'Hoàn tiền khách', nguyenlieu: 'Nguyên liệu, thịt, hàng hóa', vanhanh: 'Vận hành (than, gas, đá…)', luong: 'Lương nhân viên',
  matbang: 'Thuê mặt bằng', diennuoc: 'Điện, nước, internet', khac: 'Chi khác', thue: 'Nộp thuế', trano: 'Trả nợ NCC', rutvon: 'Rút vốn',
  taisan: 'Mua tài sản', chuyenquy: 'Chuyển quỹ', chenhquy: 'Chênh lệch quỹ khi chốt ca', boithuong: 'NV bồi thường', dieuchinh: 'Điều chỉnh',
};
/** Tên nhóm ngắn hiện ở dòng phụ của Sổ thu chi / Sổ quỹ (prototype BK_SHORT). */
export const GROUP_SHORT: Record<string, string> = {
  ban: 'Bán hàng', thukhac: 'Thu khác', coc: 'Cọc đơn hẹn', appve: 'App trả về', von: 'Chủ góp vốn', phiapp: 'Phí app', hoantien: 'Hoàn tiền',
  nguyenlieu: 'Nguyên liệu', vanhanh: 'Vận hành', luong: 'Lương', matbang: 'Mặt bằng', diennuoc: 'Điện nước', khac: 'Chi khác', thue: 'Nộp thuế',
  trano: 'Trả nợ', rutvon: 'Chủ rút', taisan: 'Mua tài sản', chuyenquy: 'Chuyển quỹ', chenhquy: 'Thừa/thiếu quỹ', boithuong: 'NV bồi thường', dieuchinh: 'Điều chỉnh',
};
/** Phần nghìn → "46%" (làm tròn, như prototype). */
export const pct0 = (permille: number) => `${Math.round(permille / 10)}%`;
/** Phần nghìn → "4,5%". */
export const pct1 = (permille: number) => `${(permille / 10).toLocaleString('vi-VN', { maximumFractionDigits: 1 })}%`;
export const IN_GROUPS = ['thukhac', 'von', 'appve', 'boithuong'];
export const OUT_GROUPS = ['luong', 'matbang', 'diennuoc', 'khac', 'vanhanh', 'thue', 'rutvon'];
export const PERIOD_GROUPS = ['luong', 'matbang', 'diennuoc'];
export const FUND_LABEL: Record<string, string> = { cash: 'Tiền mặt', bank: 'Ngân hàng', app: 'Trên app', none: 'Không ảnh hưởng quỹ' };
export const APP_SOURCES = ['GrabFood', 'ShopeeFood'];

export const today = () => businessDate(Date.now());
export const qs = (p: Period) => `period=${p.period}${p.period === 'custom' ? `&from=${p.from}&to=${p.to}` : ''}`;
export const vnDate = (d: string) => `${d.slice(8, 10)}/${d.slice(5, 7)}/${d.slice(0, 4)}`;
export const sel = 'min-h-[42px] w-full rounded-btn border border-line bg-surface px-3';
export const parseMoney = (v: string) => Number(v.replace(/\D/g, '')) || 0;
export const moneyInput = (v: string) => (v ? Number(v.replace(/\D/g, '')).toLocaleString('vi-VN') : '');
/** Kỳ mặc định của Sổ sách: 7 ngày (prototype S.bk.per = '7'), dùng chung cho mọi tab. */
export const defaultPeriod = (period: PeriodKey = '7d'): Period => ({ period, from: `${today().slice(0, 7)}-01`, to: today() });

const addDays = (d: string, n: number) => new Date(Date.parse(`${d}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);
/** Khoảng ngày để HIỂN THỊ cạnh bộ chọn kỳ — cùng quy ước resolvePeriod của máy chủ. */
export function rangeOf(p: Period): { from: string; to: string } {
  const t = today();
  if (p.period === 'today') return { from: t, to: t };
  if (p.period === '7d') return { from: addDays(t, -6), to: t };
  if (p.period === 'prev_month') {
    const end = addDays(`${t.slice(0, 7)}-01`, -1);
    return { from: `${end.slice(0, 7)}-01`, to: end };
  }
  if (p.period === 'custom') return { from: p.from, to: p.to };
  return { from: `${t.slice(0, 7)}-01`, to: t };
}

export function useMut<T>(fn: () => Promise<T>, ok: string, keys: string[][], after?: (r: T) => void) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: fn,
    onSuccess: (r) => {
      if (ok) toast(ok);
      for (const k of keys) void qc.invalidateQueries({ queryKey: k });
      after?.(r);
    },
    onError: (e) => toast(errorMessage(e), 'danger'),
  });
}

/** Tải CSV (BOM) — fetch kèm header xác thực rồi lưu file. */
export async function download(path: string) {
  const a = getAuth();
  const res = await fetch(`/api/v1${path}`, { headers: { ...(a.device ? { 'X-Device-Token': a.device } : {}), ...(a.session ? { Authorization: `Bearer ${a.session}` } : {}) } });
  if (!res.ok) {
    const j = (await res.json().catch(() => null)) as { error?: { message?: string } } | null;
    throw new Error(j?.error?.message ?? `Lỗi ${res.status}`);
  }
  const blob = await res.blob();
  const name = /filename="([^"]+)"/.exec(res.headers.get('Content-Disposition') ?? '')?.[1] ?? 'so-sach.csv';
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

// ---------------------------------------------------------------- kiểu dữ liệu API dùng chung
export interface Line {
  id: string;
  day: string;
  at: string;
  group: string;
  group_label: string;
  direction: 'in' | 'out';
  fund: string;
  amount: number;
  description: string;
  doc: string | null;
  source: 'auto' | 'manual' | 'adj' | 'transfer' | 'auto_saved';
  staff: string;
  period: string | null;
  pair_id: string | null;
  edited: boolean;
  deleted: boolean;
  locked: boolean;
  can_edit: boolean;
  can_delete: boolean;
  can_adjust: boolean;
  bk_ref: string | null;
  photo: string | null;
  ref_type: string | null;
  shift_id: string | null;
  compensated: boolean;
}
export interface Debt {
  kind: 'raw' | 'ingredient';
  id: string;
  day: string;
  supplier: string;
  item: string;
  amount: number;
  staff: string;
  photo: string | null;
  flagged: boolean;
}
export interface AppDebt {
  source: string;
  sales: number;
  est_fee: number;
  paid: number;
  extra_fee: number;
  outstanding: number;
}
export interface Asset {
  id: string;
  name: string;
  price: number;
  months: number;
  bought_on: string;
  paid_with: 'bank' | 'cash' | 'existing';
  active: boolean;
  monthly: number;
  months_used: number;
  remaining_value: number;
  status: 'depreciating' | 'done' | 'inactive' | 'not_started';
}
