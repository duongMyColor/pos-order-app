/**
 * Sổ sách (features/bookkeeping.md) — chỉ Chủ. 3 nhóm tab: Hằng ngày (Kết quả, Sổ thu chi, Sổ quỹ, Công nợ),
 * Cuối tháng (Khóa & xuất sổ), ⚙ Thiết lập (Thuế, Tài sản, Số dư đầu). API EP-53 / EP-54.
 */
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import clsx from 'clsx';
import { useState, type ReactNode } from 'react';
import { businessDate, formatDateTime, formatMoneyShort, formatPermille, formatVnd, uuidv7 } from '@pos/shared';
import { Button, EmptyState, Field, InfoBox, Input, Modal, Pill, Seg, Tabs, toast } from '../../../design-system/components';
import { api, errorMessage, getAuth } from '../../../shared/api';
import { KpiCard } from './ui';

type TabKey = 'kq' | 'so' | 'quy' | 'no' | 'khoa' | 'thue' | 'ts' | 'sodu';
type PeriodKey = 'today' | '7d' | 'month' | 'prev_month' | 'custom';
interface Period {
  period: PeriodKey;
  from: string;
  to: string;
}

const GROUP_LABEL: Record<string, string> = {
  ban: 'Bán hàng', thukhac: 'Thu khác', coc: 'Tiền cọc', appve: 'App trả tiền về', von: 'Góp vốn', phiapp: 'Phí app Grab/Shopee',
  hoantien: 'Hoàn tiền khách', nguyenlieu: 'Nguyên liệu, thịt, hàng hóa', vanhanh: 'Vận hành (than, gas, đá…)', luong: 'Lương nhân viên',
  matbang: 'Thuê mặt bằng', diennuoc: 'Điện, nước, internet', khac: 'Chi khác', thue: 'Nộp thuế', trano: 'Trả nợ NCC', rutvon: 'Rút vốn',
  taisan: 'Mua tài sản', chuyenquy: 'Chuyển quỹ', chenhquy: 'Chênh lệch quỹ khi chốt ca', boithuong: 'NV bồi thường', dieuchinh: 'Điều chỉnh',
};
const IN_GROUPS = ['thukhac', 'von', 'appve', 'boithuong'];
const OUT_GROUPS = ['luong', 'matbang', 'diennuoc', 'khac', 'vanhanh', 'thue', 'rutvon'];
const PERIOD_GROUPS = ['luong', 'matbang', 'diennuoc'];
const FUND_LABEL: Record<string, string> = { cash: 'Tiền mặt', bank: 'Ngân hàng', app: 'Trên app', none: 'Không ảnh hưởng quỹ' };
const APP_SOURCES = ['GrabFood', 'ShopeeFood'];

const today = () => businessDate(Date.now());
const qs = (p: Period) => `period=${p.period}${p.period === 'custom' ? `&from=${p.from}&to=${p.to}` : ''}`;
const vnDate = (d: string) => `${d.slice(8, 10)}/${d.slice(5, 7)}/${d.slice(0, 4)}`;
const sel = 'min-h-[42px] w-full rounded-btn border border-line bg-surface px-3';
const label = 'text-label font-semibold uppercase text-muted';
const card = 'rounded border border-line bg-surface';
const parseMoney = (v: string) => Number(v.replace(/\D/g, '')) || 0;
const moneyInput = (v: string) => (v ? Number(v.replace(/\D/g, '')).toLocaleString('vi-VN') : '');

function Pct({ v, invert }: { v: number | null; invert?: boolean }) {
  if (v == null) return <span className="text-muted">—</span>;
  const good = invert ? v < 0 : v > 0;
  return <span className={clsx('text-xs font-semibold', v === 0 ? 'text-muted' : good ? 'text-accent' : 'text-danger')}>{v > 0 ? '▲' : v < 0 ? '▼' : ''} {formatPermille(Math.abs(v))}</span>;
}

function useMut<T>(fn: () => Promise<T>, ok: string, keys: string[][], after?: (r: T) => void) {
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
async function download(path: string) {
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

function PeriodPicker({ value, onChange }: { value: Period; onChange: (p: Period) => void }) {
  return (
    <div className="flex flex-col gap-2">
      <Seg
        value={value.period}
        onChange={(period) => onChange({ ...value, period })}
        options={[
          { value: 'today', label: 'Hôm nay' },
          { value: '7d', label: '7 ngày' },
          { value: 'month', label: 'Tháng này' },
          { value: 'prev_month', label: 'Tháng trước' },
          { value: 'custom', label: 'Tùy chọn' },
        ]}
      />
      {value.period === 'custom' ? (
        <div className="flex gap-2">
          <Input type="date" value={value.from} max={value.to} onChange={(e) => onChange({ ...value, from: e.target.value })} />
          <Input type="date" value={value.to} min={value.from} max={today()} onChange={(e) => onChange({ ...value, to: e.target.value })} />
        </div>
      ) : null}
    </div>
  );
}

const defaultPeriod = (period: PeriodKey = 'month'): Period => ({ period, from: `${today().slice(0, 7)}-01`, to: today() });

// ================================================================ khung
interface Summary {
  profit_after_tax_month: number;
  cash_on_hand: { cash: number; bank: number; total: number };
  debts: { count: number; total: number };
  app_owes: number;
  fund_check_tonight: { cash: boolean; bank: boolean; done: boolean };
  setup: { opening: boolean; fixed_cost: boolean; tax: boolean; assets: boolean };
}

export default function Books() {
  const [tab, setTab] = useState<TabKey>('kq');
  const [hideSetup, setHideSetup] = useState(() => localStorage.getItem('books.setup.hidden') === '1');
  const sum = useQuery({ queryKey: ['books', 'summary'], queryFn: () => api<Summary>('GET', '/reports/books/summary') });
  const s = sum.data;
  const missing = s ? (Object.entries(s.setup) as Array<[keyof Summary['setup'], boolean]>).filter(([, v]) => !v).map(([k]) => k) : [];
  const SETUP_LABEL: Record<string, string> = { opening: 'Số dư đầu quỹ', fixed_cost: 'Chi phí cố định hằng tháng', tax: 'Tỷ lệ thuế', assets: 'Tài sản (lò, tủ, xe…)' };
  const card5 = (k: TabKey, lbl: string, v: ReactNode, sub: ReactNode, tone?: 'ok' | 'warn' | 'bad') => (
    <button type="button" onClick={() => setTab(k)} className="rounded border border-line bg-surface p-3 text-left hover:bg-surface-2">
      <div className="text-label font-semibold uppercase text-muted">{lbl}</div>
      <div className={clsx('font-display text-xl font-bold', tone === 'bad' && 'text-danger', tone === 'warn' && 'text-warn', tone === 'ok' && 'text-accent')}>{v}</div>
      <div className="text-sm text-muted">{sub}</div>
    </button>
  );
  return (
    <div className="flex flex-col gap-4">
      {s ? (
        <div className="grid grid-cols-[repeat(auto-fill,minmax(180px,1fr))] gap-3">
          {card5('kq', 'Lãi sau thuế tháng này', formatMoneyShort(s.profit_after_tax_month), formatVnd(s.profit_after_tax_month), s.profit_after_tax_month < 0 ? 'bad' : 'ok')}
          {card5('quy', 'Tiền đang có', formatMoneyShort(s.cash_on_hand.total), `Két ${formatMoneyShort(s.cash_on_hand.cash)} · NH ${formatMoneyShort(s.cash_on_hand.bank)}`)}
          {card5('no', 'Quán còn nợ', `${s.debts.count} khoản`, formatVnd(s.debts.total), s.debts.count ? 'warn' : undefined)}
          {card5('no', 'App còn nợ quán', formatMoneyShort(s.app_owes), 'Grab/Shopee chưa trả')}
          {card5('quy', 'Đối chiếu tối nay', s.fund_check_tonight.done ? '✓ Đã xong' : 'Chưa làm', `Két ${s.fund_check_tonight.cash ? '✓' : '—'} · NH ${s.fund_check_tonight.bank ? '✓' : '—'}`, s.fund_check_tonight.done ? 'ok' : 'warn')}
        </div>
      ) : null}
      {missing.length && !hideSetup ? (
        <InfoBox tone="info">
          <div className="flex flex-wrap items-center gap-2">
            <b>Thiết lập lần đầu:</b> {missing.map((k) => SETUP_LABEL[k]).join(' · ')}
            <span className="flex-1" />
            <Button size="sm" onClick={() => setTab(missing[0] === 'assets' ? 'ts' : missing[0] === 'tax' ? 'thue' : 'sodu')}>Thiết lập</Button>
            <Button size="sm" variant="ghost" onClick={() => (localStorage.setItem('books.setup.hidden', '1'), setHideSetup(true))}>Ẩn</Button>
          </div>
        </InfoBox>
      ) : null}
      <div className="flex flex-col gap-1">
        <Tabs
          value={tab}
          onChange={setTab}
          tabs={[
            { value: 'kq', label: 'Kết quả' },
            { value: 'so', label: 'Sổ thu chi' },
            { value: 'quy', label: 'Sổ quỹ' },
            { value: 'no', label: 'Công nợ', count: s?.debts.count },
            { value: 'khoa', label: 'Khóa & xuất sổ' },
            { value: 'thue', label: '⚙ Thuế' },
            { value: 'ts', label: '⚙ Tài sản' },
            { value: 'sodu', label: '⚙ Số dư đầu' },
          ]}
        />
      </div>
      {tab === 'kq' ? <Result /> : null}
      {tab === 'so' ? <Ledger /> : null}
      {tab === 'quy' ? <Fund /> : null}
      {tab === 'no' ? <Debts /> : null}
      {tab === 'khoa' ? <Locks /> : null}
      {tab === 'thue' ? <Tax /> : null}
      {tab === 'ts' ? <Assets /> : null}
      {tab === 'sodu' ? <Opening /> : null}
    </div>
  );
}

// ================================================================ 1. Kết quả kinh doanh
interface PLResp {
  period: { from: string; to: string };
  prev_period: { from: string; to: string };
  rows: Array<{ key: string; label: string; value: number; prev: number; pct: number | null; kind: 'line' | 'total' | 'minus'; note?: string }>;
  breakeven: { per_day: number; ducks: number | null; gross_ratio: number } | null;
  channels: Record<string, { orders: number; revenue: number }>;
  cost_check: { by_purchase: number; by_sales: number; diff_permille: number | null; status: 'ok' | 'warn' | 'bad' | 'na'; note: string };
  items: Array<{ item_id: string; name: string; qty: number; revenue: number; cost: number; gross: number; margin: number; share: number }>;
  days: Array<{ day: string; revenue: number; orders: number; cash: number; qr: number; app: number; gross_est: number; shrink_g: number | null; shrink_pct: number | null; raw_missing: number; locked: boolean }>;
}
const CHANNEL_LABEL: Record<string, string> = { counter: 'Tại quầy (mang về)', dine_in: 'Ăn tại chỗ', table: 'Bàn', delivery: 'Giao hàng (app)', preorder: 'Đặt trước' };

function Bars({ data }: { data: Array<{ label: string; value: number; sub?: string }> }) {
  const max = Math.max(1, ...data.map((d) => d.value));
  return (
    <div className="flex flex-col gap-2">
      {data.map((d) => (
        <div key={d.label} className="flex flex-col gap-1">
          <div className="flex justify-between text-sm">
            <span>{d.label}</span>
            <span className="font-semibold">{formatVnd(d.value)}{d.sub ? <span className="ml-1 font-normal text-muted">{d.sub}</span> : null}</span>
          </div>
          <div className="h-2 overflow-hidden rounded-full bg-surface-2">
            <div className="h-full origin-left bg-accent" style={{ transform: `scaleX(${Math.max(0, d.value) / max})` }} />
          </div>
        </div>
      ))}
    </div>
  );
}

function Result() {
  const [p, setP] = useState<Period>(defaultPeriod());
  const q = useQuery({ queryKey: ['books', 'pl', p], queryFn: () => api<PLResp>('GET', `/reports/books/pl?${qs(p)}`) });
  const [sub, setSub] = useState<'pl' | 'items' | 'days'>('pl');
  const d = q.data;
  return (
    <div className="flex flex-col gap-3">
      <PeriodPicker value={p} onChange={setP} />
      {q.isLoading ? <EmptyState>Đang tải…</EmptyState> : null}
      {q.error ? <EmptyState>{errorMessage(q.error)}</EmptyState> : null}
      {d ? (
        <>
          <div className="text-sm text-muted">
            Kỳ {vnDate(d.period.from)} – {vnDate(d.period.to)} · so với {vnDate(d.prev_period.from)} – {vnDate(d.prev_period.to)}
          </div>
          <Seg value={sub} onChange={setSub} options={[{ value: 'pl', label: 'Lãi lỗ' }, { value: 'items', label: 'Theo món' }, { value: 'days', label: 'Theo ngày' }]} />
          {sub === 'pl' ? (
            <>
              <div className={clsx(card, 'divide-y divide-line')}>
                {d.rows.map((r) => (
                  <div key={r.key} className={clsx('flex items-center gap-2 px-3 py-2', r.kind === 'total' && 'bg-surface-2 font-bold')}>
                    <div className="min-w-0 flex-1">
                      <div className={r.kind === 'minus' ? 'pl-3' : ''}>{r.kind === 'minus' ? '− ' : ''}{r.label}</div>
                      {r.note ? <div className="pl-3 text-xs text-muted">{r.note}</div> : null}
                    </div>
                    <div className="text-right">
                      <div className={clsx(r.value < 0 && 'text-danger')}>{formatVnd(r.value)}</div>
                      <div className="text-xs text-muted">Trước: {formatMoneyShort(r.prev)} <Pct v={r.pct} invert={r.kind === 'minus'} /></div>
                    </div>
                  </div>
                ))}
              </div>
              <div className="grid grid-cols-12 gap-3">
                <KpiCard
                  label="Điểm hòa vốn"
                  value={d.breakeven ? `${formatMoneyShort(d.breakeven.per_day)}/ngày` : '—'}
                  sub={d.breakeven ? `Mỗi ngày cần bán tối thiểu ${formatVnd(d.breakeven.per_day)}${d.breakeven.ducks ? ` (≈ ${d.breakeven.ducks} con vịt)` : ''} · lãi gộp ${formatPermille(d.breakeven.gross_ratio)}` : 'Chưa đủ dữ liệu lãi gộp'}
                />
                <KpiCard
                  label="Kiểm tra chéo giá vốn"
                  value={d.cost_check.diff_permille == null ? '—' : `Lệch ${formatPermille(d.cost_check.diff_permille)}`}
                  sub={`Theo tiền mua ${formatMoneyShort(d.cost_check.by_purchase)} · theo món bán ${formatMoneyShort(d.cost_check.by_sales)} · ${d.cost_check.note}`}
                  tone={d.cost_check.status === 'ok' ? 'ok' : d.cost_check.status === 'warn' ? 'warn' : d.cost_check.status === 'bad' ? 'bad' : undefined}
                />
              </div>
              <div className={clsx(card, 'p-3')}>
                <div className={clsx(label, 'mb-2')}>Doanh thu theo kênh</div>
                <Bars data={Object.entries(d.channels).map(([k, v]) => ({ label: CHANNEL_LABEL[k] ?? k, value: v.revenue, sub: `${v.orders} đơn` }))} />
              </div>
            </>
          ) : null}
          {sub === 'items' ? (
            <div className={clsx(card, 'overflow-x-auto')}>
              <table className="w-full min-w-[560px] text-sm">
                <thead className="bg-surface-2 text-left text-muted">
                  <tr><th className="p-2">Món</th><th className="p-2 text-right">SL</th><th className="p-2 text-right">Doanh thu</th><th className="p-2 text-right">Giá vốn</th><th className="p-2 text-right">Lãi gộp</th><th className="p-2 text-right">% lãi</th><th className="p-2 text-right">Phần tổng lãi</th></tr>
                </thead>
                <tbody className="divide-y divide-line">
                  {d.items.map((i) => (
                    <tr key={i.item_id}>
                      <td className="p-2">{i.name}</td>
                      <td className="p-2 text-right">{i.qty}</td>
                      <td className="p-2 text-right">{formatMoneyShort(i.revenue)}</td>
                      <td className="p-2 text-right">{formatMoneyShort(i.cost)}</td>
                      <td className="p-2 text-right font-semibold">{formatMoneyShort(i.gross)}</td>
                      <td className="p-2 text-right">{formatPermille(i.margin)}</td>
                      <td className="p-2 text-right">{formatPermille(i.share)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              <div className="p-2 text-xs text-muted">Giá vốn theo món = thịt quy đổi × giá vốn/kg; món phụ chưa có giá vốn riêng.</div>
              {!d.items.length ? <EmptyState>Chưa bán món nào</EmptyState> : null}
            </div>
          ) : null}
          {sub === 'days' ? (
            <div className={clsx(card, 'overflow-x-auto')}>
              <table className="w-full min-w-[760px] text-sm">
                <thead className="bg-surface-2 text-left text-muted">
                  <tr><th className="p-2">Ngày</th><th className="p-2 text-right">Doanh thu</th><th className="p-2 text-right">Đơn</th><th className="p-2 text-right">Tiền mặt</th><th className="p-2 text-right">QR</th><th className="p-2 text-right">App</th><th className="p-2 text-right">Lãi gộp ~</th><th className="p-2 text-right">Hao hụt</th><th className="p-2 text-right">Thịt thiếu</th><th className="p-2">Sổ</th></tr>
                </thead>
                <tbody className="divide-y divide-line">
                  {d.days.map((r) => (
                    <tr key={r.day}>
                      <td className="p-2">{vnDate(r.day)}</td>
                      <td className="p-2 text-right font-semibold">{formatMoneyShort(r.revenue)}</td>
                      <td className="p-2 text-right">{r.orders}</td>
                      <td className="p-2 text-right">{formatMoneyShort(r.cash)}</td>
                      <td className="p-2 text-right">{formatMoneyShort(r.qr)}</td>
                      <td className="p-2 text-right">{formatMoneyShort(r.app)}</td>
                      <td className="p-2 text-right">{formatMoneyShort(r.gross_est)}</td>
                      <td className={clsx('p-2 text-right', (r.shrink_pct ?? 0) > 100 ? 'text-danger' : (r.shrink_pct ?? 0) > 50 ? 'text-warn' : '')}>{r.shrink_pct == null ? '—' : formatPermille(r.shrink_pct)}</td>
                      <td className={clsx('p-2 text-right', r.raw_missing > 0 && 'text-danger')}>{r.raw_missing ? `${r.raw_missing} con` : '—'}</td>
                      <td className="p-2">{r.locked ? <Pill tone="served">Đã khóa</Pill> : <Pill tone="new">Mở</Pill>}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : null}
        </>
      ) : null}
    </div>
  );
}

// ================================================================ 2. Sổ thu chi
interface Line {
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
}

function Ledger() {
  const [p, setP] = useState<Period>(defaultPeriod());
  const [group, setGroup] = useState('');
  const [kind, setKind] = useState<'all' | 'auto' | 'manual'>('all');
  const [search, setSearch] = useState('');
  const [form, setForm] = useState<{ mode: 'create' | 'edit' | 'adjust'; line?: Line } | null>(null);
  const [transfer, setTransfer] = useState(false);
  const [del, setDel] = useState<Line | null>(null);
  const q = useQuery({
    queryKey: ['books', 'ledger', p, group, kind, search],
    queryFn: () => api<{ totals: { count: number; in: number; out: number; net: number }; items: Line[]; truncated: boolean }>('GET', `/reports/books/ledger?${qs(p)}&kind=${kind}${group ? `&group=${group}` : ''}${search ? `&q=${encodeURIComponent(search)}` : ''}`),
  });
  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap gap-2">
        <Button variant="primary" onClick={() => setForm({ mode: 'create' })}>+ Thêm khoản</Button>
        <Button onClick={() => setTransfer(true)}>⇄ Chuyển quỹ</Button>
      </div>
      <PeriodPicker value={p} onChange={setP} />
      <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
        <Input placeholder="Tìm diễn giải, chứng từ…" value={search} onChange={(e) => setSearch(e.target.value)} />
        <select className={sel} value={group} onChange={(e) => setGroup(e.target.value)}>
          <option value="">Tất cả nhóm</option>
          {Object.entries(GROUP_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
        </select>
        <Seg value={kind} onChange={setKind} options={[{ value: 'all', label: 'Tất cả' }, { value: 'auto', label: 'Máy ghi' }, { value: 'manual', label: 'Nhập tay' }]} />
      </div>
      {q.data ? (
        <div className="grid grid-cols-12 gap-3">
          <KpiCard label="Số dòng" value={q.data.totals.count} />
          <KpiCard label="Tổng thu" value={formatMoneyShort(q.data.totals.in)} sub={formatVnd(q.data.totals.in)} tone="ok" />
          <KpiCard label="Tổng chi" value={formatMoneyShort(q.data.totals.out)} sub={formatVnd(q.data.totals.out)} />
          <KpiCard label="Chênh lệch" value={formatMoneyShort(q.data.totals.net)} sub={formatVnd(q.data.totals.net)} tone={q.data.totals.net < 0 ? 'bad' : undefined} />
        </div>
      ) : null}
      {q.data?.truncated ? <InfoBox tone="warn">Chỉ hiện 3.000 dòng mới nhất — thu hẹp kỳ để xem đủ.</InfoBox> : null}
      {q.isLoading ? <EmptyState>Đang tải…</EmptyState> : null}
      {q.data && !q.data.items.length ? <EmptyState>Không có dòng nào</EmptyState> : null}
      <div className={clsx(card, 'divide-y divide-line')}>
        {q.data?.items.map((l) => (
          <div key={l.id} className={clsx('flex flex-wrap items-start gap-2 px-3 py-2', l.deleted && 'opacity-60')}>
            <div className="min-w-0 flex-1">
              <div className={clsx('font-semibold', l.deleted && 'line-through')}>
                {l.group_label}
                {l.source === 'manual' ? <Pill tone="new" className="ml-2">Nhập tay</Pill> : null}
                {l.source === 'adj' ? <Pill tone="cooking" className="ml-2">Điều chỉnh</Pill> : null}
                {l.source === 'transfer' ? <Pill tone="stock" className="ml-2">Chuyển quỹ</Pill> : null}
                {l.deleted ? <Pill tone="danger" className="ml-2">Đã hủy</Pill> : l.edited ? <Pill tone="low" className="ml-2">Đã sửa</Pill> : null}
              </div>
              <div className="text-sm">{l.description}{l.doc ? <span className="text-muted"> · CT: {l.doc}</span> : null}</div>
              <div className="text-xs text-muted">
                {vnDate(l.day)} {formatDateTime(Date.parse(l.at)).slice(11)} · {FUND_LABEL[l.fund] ?? l.fund}{l.staff ? ` · ${l.staff}` : ''}{l.period ? ` · chi phí tháng ${l.period}` : ''}
              </div>
            </div>
            <div className="text-right">
              <div className={clsx('font-semibold', l.direction === 'in' ? 'text-accent' : 'text-danger')}>{l.direction === 'in' ? '+' : '−'}{formatVnd(l.amount)}</div>
              <div className="mt-1 flex justify-end gap-1">
                {l.can_edit ? <Button size="sm" onClick={() => setForm({ mode: 'edit', line: l })}>Sửa</Button> : null}
                {l.can_delete ? <Button size="sm" variant="danger" onClick={() => setDel(l)}>Xóa</Button> : null}
                {l.can_adjust ? <Button size="sm" onClick={() => setForm({ mode: 'adjust', line: l })}>Điều chỉnh</Button> : null}
              </div>
            </div>
          </div>
        ))}
      </div>
      {form ? <EntryForm {...form} onClose={() => setForm(null)} /> : null}
      {transfer ? <TransferForm onClose={() => setTransfer(false)} /> : null}
      {del ? <DeleteEntry line={del} onClose={() => setDel(null)} /> : null}
    </div>
  );
}

function EntryForm({ mode, line, onClose }: { mode: 'create' | 'edit' | 'adjust'; line?: Line; onClose: () => void }) {
  const adj = mode === 'adjust' || line?.group === 'dieuchinh';
  const [dir, setDir] = useState<'in' | 'out'>(line?.direction ?? 'out');
  const [group, setGroup] = useState(adj ? 'dieuchinh' : line?.group ?? 'khac');
  const [fund, setFund] = useState<string>(mode === 'adjust' ? line?.fund === 'app' ? 'none' : line?.fund ?? 'cash' : line?.fund ?? 'cash');
  const [amount, setAmount] = useState(mode === 'edit' && line ? String(line.amount) : '');
  const [day, setDay] = useState(mode === 'edit' && line ? line.day : today());
  const [desc, setDesc] = useState(mode === 'edit' && line ? line.description : mode === 'adjust' && line ? `Điều chỉnh: ${line.description} (${vnDate(line.day)})` : '');
  const [doc, setDoc] = useState(mode === 'edit' ? line?.doc ?? '' : '');
  const [period, setPeriod] = useState(line?.period ?? today().slice(0, 7));
  const [appSource, setAppSource] = useState(APP_SOURCES[0]!);
  const [reason, setReason] = useState('');
  const groups = dir === 'in' ? IN_GROUPS : OUT_GROUPS;
  const payload = () => ({
    day,
    group,
    direction: group === 'dieuchinh' ? dir : undefined,
    fund,
    amount: parseMoney(amount),
    description: desc.trim(),
    doc: doc.trim() || null,
    period: PERIOD_GROUPS.includes(group) ? period : null,
    app_source: group === 'appve' ? appSource : null,
  });
  const m = useMut(
    () => {
      if (mode === 'edit' && line) return api('POST', `/books/entries/${line.id}/edit`, { ...payload(), reason: reason.trim() });
      const id = uuidv7();
      return api('POST', '/books/entries', { id, ...payload() }, { idempotencyKey: id });
    },
    mode === 'edit' ? 'Đã sửa dòng sổ' : 'Đã ghi sổ',
    [['books']],
    onClose,
  );
  const valid = parseMoney(amount) > 0 && desc.trim() && (mode !== 'edit' || reason.trim());
  return (
    <Modal
      title={mode === 'edit' ? 'Sửa khoản' : mode === 'adjust' ? 'Tạo dòng điều chỉnh' : 'Thêm khoản'}
      onClose={onClose}
      footer={<Button variant="primary" block disabled={!valid || m.isPending} onClick={() => m.mutate()}>Lưu</Button>}
    >
      <div className="flex flex-col gap-3">
        {mode === 'adjust' ? <InfoBox tone="info">Ngày {line ? vnDate(line.day) : ''} đã khóa — không sửa được dòng cũ, máy tạo dòng "Điều chỉnh" mới vào ngày chưa khóa.</InfoBox> : null}
        <Seg value={dir} onChange={(v) => { setDir(v); if (!adj) setGroup(v === 'in' ? 'thukhac' : 'khac'); }} options={[{ value: 'in', label: 'Thu' }, { value: 'out', label: 'Chi' }]} />
        {!adj ? (
          <Field label="Nhóm">
            <select className={sel} value={group} onChange={(e) => setGroup(e.target.value)}>
              {groups.map((g) => <option key={g} value={g}>{GROUP_LABEL[g]}</option>)}
            </select>
          </Field>
        ) : null}
        <Field label="Số tiền">
          <Input num inputMode="numeric" value={moneyInput(amount)} onChange={(e) => setAmount(e.target.value)} autoFocus />
        </Field>
        <Field label="Quỹ">
          <Seg
            value={fund}
            onChange={setFund}
            options={[{ value: 'cash', label: 'Tiền mặt' }, { value: 'bank', label: 'Ngân hàng' }, ...(adj ? [{ value: 'none', label: 'Không qua quỹ' }] : [])]}
          />
        </Field>
        {group === 'appve' ? (
          <Field label="App đã trả">
            <Seg value={appSource} onChange={setAppSource} options={APP_SOURCES.map((x) => ({ value: x, label: x }))} />
          </Field>
        ) : null}
        <Field label="Ngày">
          <Input type="date" value={day} max={today()} onChange={(e) => setDay(e.target.value)} />
        </Field>
        {PERIOD_GROUPS.includes(group) ? (
          <Field label="Tháng của chi phí" hint="Ghi chi phí của tháng trước / sau nếu cần">
            <Input type="month" value={period} onChange={(e) => setPeriod(e.target.value)} />
          </Field>
        ) : null}
        <Field label="Diễn giải">
          <Input value={desc} maxLength={200} onChange={(e) => setDesc(e.target.value)} />
        </Field>
        <Field label="Chứng từ (không bắt buộc)">
          <Input value={doc} maxLength={200} onChange={(e) => setDoc(e.target.value)} placeholder="Số phiếu, mã đối soát…" />
        </Field>
        {mode === 'edit' ? (
          <Field label="Lý do sửa (ghi nhật ký)">
            <Input value={reason} maxLength={200} onChange={(e) => setReason(e.target.value)} />
          </Field>
        ) : null}
      </div>
    </Modal>
  );
}

function DeleteEntry({ line, onClose }: { line: Line; onClose: () => void }) {
  const [reason, setReason] = useState('');
  const [confirm, setConfirm] = useState(false);
  const m = useMut(() => api('POST', `/books/entries/${line.id}/delete`, { reason: reason.trim() }), 'Đã xóa dòng sổ', [['books']], onClose);
  return (
    <Modal
      title="Xóa dòng sổ"
      onClose={onClose}
      footer={
        <Button variant="danger" block disabled={!reason.trim() || m.isPending} onClick={() => (confirm ? m.mutate() : setConfirm(true))}>
          {confirm ? 'Bấm lần nữa để xóa' : 'Xóa'}
        </Button>
      }
    >
      <div className="flex flex-col gap-3">
        <div>
          <b>{line.group_label}</b> · {formatVnd(line.amount)} · {vnDate(line.day)}
          <div className="text-sm text-muted">{line.description}</div>
        </div>
        {line.pair_id ? <InfoBox tone="warn">Dòng chuyển quỹ: xóa cả cặp (1 chi + 1 thu). Muốn sửa thì xóa rồi tạo lại.</InfoBox> : null}
        <Field label="Lý do xóa (ghi nhật ký)">
          <Input value={reason} maxLength={200} onChange={(e) => setReason(e.target.value)} autoFocus />
        </Field>
      </div>
    </Modal>
  );
}

function TransferForm({ onClose }: { onClose: () => void }) {
  const [from, setFrom] = useState<'cash' | 'bank'>('cash');
  const [amount, setAmount] = useState('');
  const [day, setDay] = useState(today());
  const [desc, setDesc] = useState('');
  const m = useMut(
    () => {
      const id = uuidv7();
      return api('POST', '/books/transfers', { id, from, amount: parseMoney(amount), day, description: desc.trim() || undefined }, { idempotencyKey: id });
    },
    'Đã ghi chuyển quỹ',
    [['books']],
    onClose,
  );
  return (
    <Modal title="⇄ Chuyển quỹ" onClose={onClose} footer={<Button variant="primary" block disabled={parseMoney(amount) <= 0 || m.isPending} onClick={() => m.mutate()}>Ghi</Button>}>
      <div className="flex flex-col gap-3">
        <Seg value={from} onChange={setFrom} options={[{ value: 'cash', label: 'Tiền mặt → Ngân hàng' }, { value: 'bank', label: 'Ngân hàng → Tiền mặt' }]} />
        <Field label="Số tiền"><Input num inputMode="numeric" value={moneyInput(amount)} onChange={(e) => setAmount(e.target.value)} autoFocus /></Field>
        <Field label="Ngày" hint="Không ghi ngày tương lai, không ghi ngày đã khóa"><Input type="date" value={day} max={today()} onChange={(e) => setDay(e.target.value)} /></Field>
        <Field label="Diễn giải"><Input value={desc} maxLength={200} onChange={(e) => setDesc(e.target.value)} placeholder="VD: Nộp tiền két vào tài khoản" /></Field>
      </div>
    </Modal>
  );
}

// ================================================================ 3. Sổ quỹ
interface FundResp {
  fund: 'cash' | 'bank';
  opening: number;
  in: number;
  out: number;
  closing: number;
  expected_today: number;
  lines: Array<{ id: string; day: string; at: string; group_label: string; direction: 'in' | 'out'; amount: number; description: string; staff: string }>;
  checks: Array<{ id: string; day: string; expected: number; actual: number; diff: number; staff: string; at: string }>;
}

function Fund() {
  const [fund, setFund] = useState<'cash' | 'bank'>('cash');
  const [p, setP] = useState<Period>(defaultPeriod('today'));
  const [actual, setActual] = useState('');
  const [result, setResult] = useState<{ expected: number; actual: number; diff: number } | null>(null);
  const q = useQuery({ queryKey: ['books', 'fund', fund, p], queryFn: () => api<FundResp>('GET', `/reports/books/fund?fund=${fund}&${qs(p)}`) });
  const m = useMut(
    () => {
      const id = uuidv7();
      return api<{ expected: number; actual: number; diff: number }>('POST', '/books/fund-checks', { fund, actual: parseMoney(actual) }, { idempotencyKey: id });
    },
    '',
    [['books']],
    (r) => (setResult(r), setActual('')),
  );
  const d = q.data;
  return (
    <div className="flex flex-col gap-3">
      <Seg value={fund} onChange={(v) => (setFund(v), setResult(null))} options={[{ value: 'cash', label: 'Tiền mặt (két)' }, { value: 'bank', label: 'Ngân hàng' }]} />
      {d ? (
        <div className={clsx(card, 'flex flex-col gap-2 p-3')}>
          <div className={label}>Đối chiếu quỹ tối nay</div>
          <div>Theo sổ, hôm nay {fund === 'cash' ? 'két' : 'ngân hàng'} phải có: <b className="text-lg">{formatVnd(d.expected_today)}</b></div>
          <div className="flex gap-2">
            <Input num inputMode="numeric" placeholder={fund === 'cash' ? 'Số đếm két thực tế' : 'Số dư trên app ngân hàng'} value={moneyInput(actual)} onChange={(e) => setActual(e.target.value)} />
            <Button variant="primary" disabled={!actual || m.isPending} onClick={() => m.mutate()}>Đối chiếu</Button>
          </div>
          {result ? (
            <InfoBox tone={result.diff === 0 ? 'info' : 'danger'}>
              {result.diff === 0 ? '✓ Khớp' : `Lệch ${result.diff > 0 ? '+' : ''}${formatVnd(result.diff)} (thực tế ${formatVnd(result.actual)} / theo sổ ${formatVnd(result.expected)}) — dò lại các dòng hôm nay`}
            </InfoBox>
          ) : null}
        </div>
      ) : null}
      <PeriodPicker value={p} onChange={setP} />
      {d ? (
        <>
          <div className="grid grid-cols-12 gap-3">
            <KpiCard label="Đầu kỳ" value={formatMoneyShort(d.opening)} sub={formatVnd(d.opening)} />
            <KpiCard label="+ Thu trong kỳ" value={formatMoneyShort(d.in)} sub={formatVnd(d.in)} tone="ok" />
            <KpiCard label="− Chi trong kỳ" value={formatMoneyShort(d.out)} sub={formatVnd(d.out)} />
            <KpiCard label="= Cuối kỳ theo sổ" value={formatMoneyShort(d.closing)} sub={formatVnd(d.closing)} tone={d.closing < 0 ? 'bad' : undefined} />
          </div>
          <div className={label}>Lịch sử đối chiếu gần đây</div>
          {!d.checks.length ? <EmptyState>Chưa đối chiếu lần nào</EmptyState> : null}
          <div className={clsx(card, 'divide-y divide-line')}>
            {d.checks.map((x) => (
              <div key={x.id} className="flex items-center gap-2 px-3 py-2 text-sm">
                <span className="flex-1">{vnDate(x.day)} · {x.staff} · theo sổ {formatVnd(x.expected)} · thực tế {formatVnd(x.actual)}</span>
                {x.diff === 0 ? <Pill tone="ready">Khớp</Pill> : <Pill tone="danger">Lệch {formatVnd(x.diff)}</Pill>}
              </div>
            ))}
          </div>
          <div className={label}>Dòng {fund === 'cash' ? 'tiền mặt' : 'ngân hàng'} trong kỳ</div>
          {!d.lines.length ? <EmptyState>Không có dòng nào</EmptyState> : null}
          <div className={clsx(card, 'divide-y divide-line')}>
            {d.lines.map((l) => (
              <div key={l.id} className="flex items-center gap-2 px-3 py-2 text-sm">
                <div className="min-w-0 flex-1">
                  <div className="font-semibold">{l.group_label}</div>
                  <div className="truncate text-muted">{vnDate(l.day)} · {l.description}{l.staff ? ` · ${l.staff}` : ''}</div>
                </div>
                <span className={clsx('font-semibold', l.direction === 'in' ? 'text-accent' : 'text-danger')}>{l.direction === 'in' ? '+' : '−'}{formatVnd(l.amount)}</span>
              </div>
            ))}
          </div>
        </>
      ) : null}
    </div>
  );
}

// ================================================================ 4. Công nợ
interface Debt {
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
interface AppDebt {
  source: string;
  sales: number;
  est_fee: number;
  paid: number;
  extra_fee: number;
  outstanding: number;
}

function Debts() {
  const q = useQuery({ queryKey: ['books', 'debts'], queryFn: () => api<{ farm: Debt[]; ingredients: Debt[]; apps: AppDebt[]; total_owed: number; app_owes: number }>('GET', '/reports/books/debts') });
  const [pay, setPay] = useState<Debt | null>(null);
  const [settle, setSettle] = useState<AppDebt | null>(null);
  const [confirmAll, setConfirmAll] = useState<string | null>(null);
  const settleAll = useMut(
    () => {
      const id = uuidv7();
      return api<{ fee: number }>('POST', '/books/app-settle-all', { id, source: confirmAll! }, { idempotencyKey: id });
    },
    'Đã ghi phần còn lại là phí app',
    [['books']],
    () => setConfirmAll(null),
  );
  const d = q.data;
  if (q.isLoading) return <EmptyState>Đang tải…</EmptyState>;
  if (!d) return <EmptyState>{errorMessage(q.error)}</EmptyState>;
  const list = (title: string, rows: Debt[]) => (
    <div className="flex flex-col gap-2">
      <div className={label}>{title} · {formatVnd(rows.reduce((a, r) => a + r.amount, 0))}</div>
      {!rows.length ? <EmptyState>Không còn nợ</EmptyState> : null}
      <div className={clsx(card, 'divide-y divide-line')}>
        {rows.map((r) => (
          <div key={r.id} className="flex flex-wrap items-center gap-2 px-3 py-2">
            <div className="min-w-0 flex-1">
              <div className="font-semibold">{r.supplier}</div>
              <div className="text-sm text-muted">{vnDate(r.day)} · {r.item}{r.staff ? ` · ${r.staff}` : ''}</div>
              {r.flagged ? <Pill tone="danger">Lệch hóa đơn trại</Pill> : null}
            </div>
            <span className="font-semibold text-danger">{formatVnd(r.amount)}</span>
            <Button size="sm" disabled={r.flagged} onClick={() => setPay(r)}>Trả nợ</Button>
          </div>
        ))}
      </div>
    </div>
  );
  return (
    <div className="flex flex-col gap-4">
      <div className="grid grid-cols-12 gap-3">
        <KpiCard label="Quán còn nợ" value={formatMoneyShort(d.total_owed)} sub={formatVnd(d.total_owed)} tone={d.total_owed ? 'warn' : 'ok'} />
        <KpiCard label="App còn nợ quán" value={formatMoneyShort(d.app_owes)} sub={formatVnd(d.app_owes)} />
      </div>
      {list('Nợ trại (thịt sống)', d.farm)}
      {list('Nợ nguyên liệu', d.ingredients)}
      <div className="flex flex-col gap-2">
        <div className={label}>App còn nợ quán</div>
        {d.apps.map((a) => (
          <div key={a.source} className={clsx(card, 'flex flex-col gap-2 p-3')}>
            <div className="flex items-center justify-between">
              <b>{a.source}</b>
              <span className={clsx('font-display text-xl font-bold', a.outstanding > 0 && 'text-warn')}>{formatVnd(a.outstanding)}</span>
            </div>
            <div className="text-sm text-muted">
              Đơn app {formatVnd(a.sales)} − phí ước tính {formatVnd(a.est_fee)} − app đã trả {formatVnd(a.paid)}{a.extra_fee ? ` − app trừ thêm ${formatVnd(a.extra_fee)}` : ''}
            </div>
            <div className="flex gap-2">
              <Button size="sm" variant="primary" onClick={() => setSettle(a)}>Ghi app đã trả</Button>
              <Button size="sm" disabled={a.outstanding <= 0} onClick={() => setConfirmAll(a.source)}>App đã trả hết kỳ</Button>
            </div>
          </div>
        ))}
      </div>
      {pay ? <PayDebt debt={pay} onClose={() => setPay(null)} /> : null}
      {settle ? <AppSettle app={settle} onClose={() => setSettle(null)} /> : null}
      {confirmAll ? (
        <Modal title={`${confirmAll} đã trả hết kỳ`} onClose={() => setConfirmAll(null)} footer={<Button variant="primary" block disabled={settleAll.isPending} onClick={() => settleAll.mutate()}>Xác nhận</Button>}>
          Số còn lại ({formatVnd(d.apps.find((x) => x.source === confirmAll)?.outstanding ?? 0)}) sẽ ghi là phí app. Chỉ được khi phần chênh ≤ 5% doanh thu app.
        </Modal>
      ) : null}
    </div>
  );
}

function PayDebt({ debt, onClose }: { debt: Debt; onClose: () => void }) {
  const [method, setMethod] = useState<'bank' | 'cash'>('bank');
  const m = useMut(
    () => {
      const id = uuidv7();
      return api('POST', '/books/debts/pay', { kind: debt.kind, id: debt.id, method }, { idempotencyKey: id });
    },
    'Đã trả nợ — máy đã ghi Sổ chi',
    [['books']],
    onClose,
  );
  return (
    <Modal title={`Trả nợ ${debt.supplier}`} onClose={onClose} footer={<Button variant="primary" block disabled={m.isPending} onClick={() => m.mutate()}>Xác nhận trả {formatVnd(debt.amount)}</Button>}>
      <div className="flex flex-col gap-3">
        <div className="text-sm text-muted">{vnDate(debt.day)} · {debt.item}</div>
        <Seg value={method} onChange={setMethod} options={[{ value: 'bank', label: 'Chuyển khoản' }, { value: 'cash', label: 'Tiền két' }]} />
        {method === 'cash' ? <InfoBox tone="warn">Trả bằng tiền két sẽ trừ vào két ca đang mở.</InfoBox> : null}
      </div>
    </Modal>
  );
}

function AppSettle({ app, onClose }: { app: AppDebt; onClose: () => void }) {
  const [amount, setAmount] = useState('');
  const [doc, setDoc] = useState('');
  const [extra, setExtra] = useState('');
  const m = useMut(
    () => {
      const id = uuidv7();
      return api('POST', '/books/app-settle', { id, source: app.source, amount: parseMoney(amount), doc: doc.trim() || undefined, extra_fee: parseMoney(extra) || undefined }, { idempotencyKey: id });
    },
    'Đã ghi "App trả tiền về" vào quỹ Ngân hàng',
    [['books']],
    onClose,
  );
  return (
    <Modal title={`Ghi ${app.source} đã trả`} onClose={onClose} footer={<Button variant="primary" block disabled={(!parseMoney(amount) && !parseMoney(extra)) || m.isPending} onClick={() => m.mutate()}>Ghi</Button>}>
      <div className="flex flex-col gap-3">
        <Field label="Số tiền app trả về"><Input num inputMode="numeric" value={moneyInput(amount)} onChange={(e) => setAmount(e.target.value)} autoFocus /></Field>
        <Field label="Mã đối soát"><Input value={doc} maxLength={100} onChange={(e) => setDoc(e.target.value)} /></Field>
        <Field label="App trừ thêm (nếu có)"><Input num inputMode="numeric" value={moneyInput(extra)} onChange={(e) => setExtra(e.target.value)} /></Field>
      </div>
    </Modal>
  );
}

// ================================================================ 7. Khóa & xuất sổ
interface DayClose {
  day: string;
  locked: boolean;
  locked_until: string | null;
  items: Array<{ key: string; label: string; ok: boolean; detail: string | null }>;
  warnings: string[];
  ready: boolean;
}
interface LocksResp {
  locked_until: string | null;
  locks: Array<{ id: string; kind: 'day' | 'month'; period: string; snapshot: { revenue: number; gross: number; profit_after_tax: number }; locked_by: string; locked_at: string; unlocked_by: string | null; unlocked_at: string | null; unlock_reason: string | null }>;
  export: { ytd_revenue: number; threshold: number; suggested_forms: string[] };
}
const FORMS: Array<{ value: string; label: string }> = [
  { value: 'S1a', label: 'S1a-HKD — Sổ doanh thu (dưới 1 tỷ/năm)' },
  { value: 'S2b', label: 'S2b-HKD — Sổ doanh thu (trên 1 tỷ/năm)' },
  { value: 'S2c', label: 'S2c-HKD — Sổ chi tiết doanh thu, chi phí' },
  { value: 'ledger', label: 'Sổ thu chi chi tiết' },
  { value: 'pl', label: 'Kết quả kinh doanh' },
];

function Locks() {
  const [day, setDay] = useState(today());
  const prevMonth = (() => {
    const d = new Date(Date.parse(`${today().slice(0, 7)}-01T00:00:00Z`) - 86_400_000);
    return d.toISOString().slice(0, 7);
  })();
  const [month, setMonth] = useState(prevMonth);
  const [unlock, setUnlock] = useState<string | null>(null);
  const [form, setForm] = useState('S1a');
  const [p, setP] = useState<Period>(defaultPeriod('prev_month'));
  const dc = useQuery({ queryKey: ['books', 'dayclose', day], queryFn: () => api<DayClose>('GET', `/reports/books/day-close?date=${day}`) });
  const lk = useQuery({ queryKey: ['books', 'locks'], queryFn: () => api<LocksResp>('GET', '/reports/books/locks') });
  const closeDay = useMut(
    () => {
      const id = uuidv7();
      return api('POST', '/books/lock', { kind: 'day', day }, { idempotencyKey: id });
    },
    `Đã chốt ngày ${vnDate(day)}`,
    [['books']],
  );
  const lockMonth = useMut(
    () => {
      const id = uuidv7();
      return api('POST', '/books/lock', { kind: 'month', month }, { idempotencyKey: id });
    },
    `Đã khóa sổ tháng ${month}`,
    [['books']],
  );
  const [busy, setBusy] = useState(false);
  const doExport = async () => {
    setBusy(true);
    try {
      await download(`/reports/books/export?form=${form}&${qs(p)}`);
    } catch (e) {
      toast(e instanceof Error ? e.message : 'Không xuất được', 'danger');
    } finally {
      setBusy(false);
    }
  };
  const activeMonths = new Set((lk.data?.locks ?? []).filter((x) => x.kind === 'month' && !x.unlocked_at).map((x) => x.period));
  return (
    <div className="flex flex-col gap-4">
      <div className={clsx(card, 'flex flex-col gap-3 p-3')}>
        <div className={label}>Chốt ngày (khóa sổ ngày)</div>
        <Input type="date" value={day} max={today()} onChange={(e) => setDay(e.target.value)} />
        {dc.data ? (
          <>
            {dc.data.locked ? <InfoBox tone="info">Ngày {vnDate(day)} đã chốt (khóa đến {dc.data.locked_until ? vnDate(dc.data.locked_until) : ''}).</InfoBox> : null}
            <div className="flex flex-col gap-1">
              {dc.data.items.map((i) => (
                <div key={i.key} className="flex items-center gap-2 text-sm">
                  <span className={i.ok ? 'text-accent' : 'text-danger'}>{i.ok ? '✅' : '⛔'}</span>
                  <span className="flex-1">{i.label}</span>
                  {i.detail ? <span className="text-muted">{i.detail}</span> : null}
                </div>
              ))}
            </div>
            {dc.data.warnings.map((w) => <InfoBox key={w} tone="warn">{w}</InfoBox>)}
            <Button variant="primary" disabled={dc.data.locked || !dc.data.ready || closeDay.isPending} onClick={() => closeDay.mutate()}>Chốt ngày {vnDate(day)}</Button>
            <div className="text-xs text-muted">Ngày đã khóa: không sửa/xóa dòng, chỉ tạo dòng "Điều chỉnh".</div>
          </>
        ) : null}
      </div>
      <div className={clsx(card, 'flex flex-col gap-3 p-3')}>
        <div className={label}>Khóa sổ tháng</div>
        <div className="flex gap-2">
          <Input type="month" value={month} max={prevMonth} onChange={(e) => setMonth(e.target.value)} />
          <Button variant="primary" disabled={!month || month > prevMonth || activeMonths.has(month) || lockMonth.isPending} onClick={() => lockMonth.mutate()}>Khóa tháng</Button>
        </div>
        <div className="text-xs text-muted">Chỉ khóa tháng đã kết thúc. Khóa → lưu snapshot lãi lỗ tháng đó. Mở khóa phải ghi lý do.</div>
        <div className="divide-y divide-line">
          {(lk.data?.locks ?? []).filter((x) => x.kind === 'month').map((x) => (
            <div key={x.id} className="flex flex-wrap items-center gap-2 py-2 text-sm">
              <div className="min-w-0 flex-1">
                <b>Tháng {x.period}</b> · doanh thu {formatMoneyShort(x.snapshot.revenue)} · lãi sau thuế {formatMoneyShort(x.snapshot.profit_after_tax)}
                <div className="text-xs text-muted">
                  Khóa: {x.locked_by} {formatDateTime(Date.parse(x.locked_at))}
                  {x.unlocked_at ? ` · Mở khóa: ${x.unlocked_by} ${formatDateTime(Date.parse(x.unlocked_at))} — ${x.unlock_reason}` : ''}
                </div>
              </div>
              {x.unlocked_at ? <Pill tone="served">Đã mở khóa</Pill> : <Button size="sm" onClick={() => setUnlock(x.period)}>Mở khóa</Button>}
            </div>
          ))}
        </div>
      </div>
      <div className={clsx(card, 'flex flex-col gap-3 p-3')}>
        <div className={label}>Xuất sổ cho kế toán (CSV)</div>
        {lk.data ? (
          <InfoBox tone="info">
            Doanh thu năm nay {formatVnd(lk.data.export.ytd_revenue)} {lk.data.export.ytd_revenue > lk.data.export.threshold ? 'trên' : 'dưới'} ngưỡng {formatMoneyShort(lk.data.export.threshold)} → đề xuất mẫu {lk.data.export.suggested_forms.join(' + ')}-HKD
          </InfoBox>
        ) : null}
        <select className={sel} value={form} onChange={(e) => setForm(e.target.value)}>
          {FORMS.map((f) => <option key={f.value} value={f.value}>{f.label}</option>)}
        </select>
        <PeriodPicker value={p} onChange={setP} />
        <Button disabled={busy} onClick={() => void doExport()}>Tải CSV</Button>
      </div>
      {unlock ? <UnlockMonth month={unlock} onClose={() => setUnlock(null)} /> : null}
    </div>
  );
}

function UnlockMonth({ month, onClose }: { month: string; onClose: () => void }) {
  const [reason, setReason] = useState('');
  const m = useMut(
    () => {
      const id = uuidv7();
      return api('POST', '/books/unlock', { month, reason: reason.trim() }, { idempotencyKey: id });
    },
    `Đã mở khóa tháng ${month}`,
    [['books']],
    onClose,
  );
  return (
    <Modal title={`Mở khóa sổ tháng ${month}`} onClose={onClose} footer={<Button variant="danger" block disabled={!reason.trim() || m.isPending} onClick={() => m.mutate()}>Mở khóa</Button>}>
      <Field label="Lý do (bắt buộc, ghi nhật ký)"><Input value={reason} maxLength={200} onChange={(e) => setReason(e.target.value)} autoFocus /></Field>
    </Modal>
  );
}

// ================================================================ 5. Thuế
interface TaxResp {
  settings: { vat: number; pit: number; rate: number; threshold: number; ex_app: boolean; mode: 'all' | 'over' };
  year: string;
  ytd_revenue: number;
  over_threshold: boolean;
  suggested_forms: string[];
  months: Array<{ month: string; revenue: number; app_revenue: number; taxable: number; tax: number }>;
  total_tax: number;
}

function Tax() {
  const q = useQuery({ queryKey: ['books', 'tax'], queryFn: () => api<TaxResp>('GET', '/reports/books/tax') });
  const d = q.data;
  if (q.isLoading) return <EmptyState>Đang tải…</EmptyState>;
  if (!d) return <EmptyState>{errorMessage(q.error)}</EmptyState>;
  const s = d.settings;
  return (
    <div className="flex flex-col gap-3">
      <div className="grid grid-cols-12 gap-3">
        <KpiCard label="Thuế suất" value={formatPermille(s.rate)} sub={`GTGT ${formatPermille(s.vat)} + TNCN ${formatPermille(s.pit)}`} />
        <KpiCard label={`Doanh thu năm ${d.year}`} value={formatMoneyShort(d.ytd_revenue)} sub={`Ngưỡng ${formatMoneyShort(s.threshold)}/năm`} tone={d.over_threshold ? 'warn' : undefined} />
        <KpiCard label="Thuế ước tính năm" value={formatMoneyShort(d.total_tax)} sub={formatVnd(d.total_tax)} />
        <KpiCard label="Mẫu sổ" value={d.suggested_forms.map((f) => `${f}-HKD`).join(' + ')} sub="Theo Thông tư 152/2025/TT-BTC" />
      </div>
      <InfoBox tone="neutral">
        Chế độ: {s.mode === 'all' ? 'tính trên toàn bộ doanh thu' : 'chỉ phần vượt ngưỡng'} · {s.ex_app ? 'không tính đơn app vào doanh thu chịu thuế' : 'có tính đơn app'}. Sửa tỷ lệ thuế ở Cài đặt.
      </InfoBox>
      <div className={clsx(card, 'overflow-x-auto')}>
        <table className="w-full min-w-[480px] text-sm">
          <thead className="bg-surface-2 text-left text-muted">
            <tr><th className="p-2">Tháng</th><th className="p-2 text-right">Doanh thu</th><th className="p-2 text-right">Đơn app</th><th className="p-2 text-right">Chịu thuế</th><th className="p-2 text-right">Thuế ước tính</th></tr>
          </thead>
          <tbody className="divide-y divide-line">
            {d.months.map((m) => (
              <tr key={m.month}>
                <td className="p-2">{m.month}</td>
                <td className="p-2 text-right">{formatVnd(m.revenue)}</td>
                <td className="p-2 text-right">{formatVnd(m.app_revenue)}</td>
                <td className="p-2 text-right">{formatVnd(m.taxable)}</td>
                <td className="p-2 text-right font-semibold">{formatVnd(m.tax)}</td>
              </tr>
            ))}
          </tbody>
        </table>
        {!d.months.length ? <EmptyState>Chưa có doanh thu năm nay</EmptyState> : null}
      </div>
    </div>
  );
}

// ================================================================ 6. Tài sản
interface Asset {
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
const ASSET_STATUS: Record<Asset['status'], string> = { depreciating: 'Đang khấu hao', done: 'Đã hết', inactive: 'Ngưng dùng', not_started: 'Chưa bắt đầu' };

function Assets() {
  const q = useQuery({ queryKey: ['books', 'assets'], queryFn: () => api<{ items: Asset[]; monthly_total: number }>('GET', '/reports/books/assets') });
  const [add, setAdd] = useState(false);
  const [off, setOff] = useState<Asset | null>(null);
  return (
    <div className="flex flex-col gap-3">
      <div className="flex items-center gap-2">
        <Button variant="primary" onClick={() => setAdd(true)}>+ Thêm tài sản</Button>
        {q.data ? <span className="text-sm text-muted">Khấu hao tháng này: <b>{formatVnd(q.data.monthly_total)}</b></span> : null}
      </div>
      {q.data && !q.data.items.length ? <EmptyState>Chưa có tài sản (lò quay, tủ đông, tủ kính…)</EmptyState> : null}
      <div className={clsx(card, 'divide-y divide-line')}>
        {q.data?.items.map((a) => (
          <div key={a.id} className="flex flex-wrap items-center gap-2 px-3 py-2">
            <div className="min-w-0 flex-1">
              <div className="font-semibold">{a.name} <Pill tone={a.status === 'depreciating' ? 'ready' : 'served'}>{ASSET_STATUS[a.status]}</Pill></div>
              <div className="text-sm text-muted">
                {formatVnd(a.price)} · {a.months} tháng · mua {vnDate(a.bought_on)} · {a.paid_with === 'existing' ? 'Đã có từ trước' : a.paid_with === 'bank' ? 'Trả NH' : 'Trả tiền mặt'}
              </div>
              <div className="text-sm">Khấu hao {formatVnd(a.monthly)}/tháng · đã {a.months_used}/{a.months} tháng · còn lại {formatVnd(a.remaining_value)}</div>
            </div>
            {a.active ? <Button size="sm" variant="ghost" onClick={() => setOff(a)}>Ngưng dùng</Button> : null}
          </div>
        ))}
      </div>
      {add ? <AssetForm onClose={() => setAdd(false)} /> : null}
      {off ? <AssetOff asset={off} onClose={() => setOff(null)} /> : null}
    </div>
  );
}

function AssetForm({ onClose }: { onClose: () => void }) {
  const [name, setName] = useState('');
  const [price, setPrice] = useState('');
  const [months, setMonths] = useState('36');
  const [bought, setBought] = useState(today());
  const [paid, setPaid] = useState<'bank' | 'cash' | 'existing'>('existing');
  const m = useMut(
    () => {
      const id = uuidv7();
      return api('POST', '/books/assets', { id, name: name.trim(), price: parseMoney(price), months: Number(months), bought_on: bought, paid_with: paid }, { idempotencyKey: id });
    },
    'Đã thêm tài sản',
    [['books']],
    onClose,
  );
  const mo = Number(months);
  const valid = name.trim() && parseMoney(price) > 0 && mo >= 1 && mo <= 120;
  return (
    <Modal title="Thêm tài sản" onClose={onClose} footer={<Button variant="primary" block disabled={!valid || m.isPending} onClick={() => m.mutate()}>Lưu</Button>}>
      <div className="flex flex-col gap-3">
        <Field label="Tên"><Input value={name} maxLength={100} onChange={(e) => setName(e.target.value)} placeholder="VD: Lò quay 1" autoFocus /></Field>
        <Field label="Giá mua"><Input num inputMode="numeric" value={moneyInput(price)} onChange={(e) => setPrice(e.target.value)} /></Field>
        <Field label="Số tháng sử dụng (1–120)" hint={valid ? `Khấu hao ${formatVnd(Math.round(parseMoney(price) / mo))}/tháng` : undefined}>
          <Input num inputMode="numeric" value={months} onChange={(e) => setMonths(e.target.value.replace(/\D/g, ''))} />
        </Field>
        <Field label="Ngày mua"><Input type="date" value={bought} max={today()} onChange={(e) => setBought(e.target.value)} /></Field>
        <Field label="Trả bằng" hint={paid === 'existing' ? 'Không ghi Sổ chi, chỉ khấu hao' : 'Máy ghi dòng "Mua tài sản" vào Sổ chi'}>
          <Seg value={paid} onChange={setPaid} options={[{ value: 'bank', label: 'Ngân hàng' }, { value: 'cash', label: 'Tiền mặt' }, { value: 'existing', label: 'Đã có từ trước' }]} />
        </Field>
      </div>
    </Modal>
  );
}

function AssetOff({ asset, onClose }: { asset: Asset; onClose: () => void }) {
  const [reason, setReason] = useState('');
  const m = useMut(() => api('POST', `/books/assets/${asset.id}/deactivate`, { reason: reason.trim() }), 'Đã ngưng tài sản', [['books']], onClose);
  return (
    <Modal title={`Ngưng dùng ${asset.name}`} onClose={onClose} footer={<Button variant="danger" block disabled={!reason.trim() || m.isPending} onClick={() => m.mutate()}>Ngưng dùng</Button>}>
      <Field label="Lý do (ghi nhật ký)"><Input value={reason} maxLength={200} onChange={(e) => setReason(e.target.value)} autoFocus /></Field>
    </Modal>
  );
}

// ================================================================ ⚙ Số dư đầu
function Opening() {
  const q = useQuery({
    queryKey: ['books', 'opening'],
    queryFn: () => api<{ opening_cash: number | null; opening_bank: number | null; books_start: string | null; fixed_cost: { rent: number; salary: number; util: number; other: number }; app_fee: Record<string, number> }>('GET', '/reports/books/opening'),
  });
  const d = q.data;
  if (!d) return <EmptyState>{q.isLoading ? 'Đang tải…' : errorMessage(q.error)}</EmptyState>;
  const fixedTotal = d.fixed_cost.rent + d.fixed_cost.salary + d.fixed_cost.util + d.fixed_cost.other;
  return (
    <div className="flex flex-col gap-3">
      <div className={label}>Số dư đầu quỹ</div>
      <div className="grid grid-cols-12 gap-3">
        <KpiCard label="Tiền mặt (két)" value={d.opening_cash == null ? 'Chưa nhập' : formatVnd(d.opening_cash)} tone={d.opening_cash == null ? 'warn' : undefined} />
        <KpiCard label="Ngân hàng" value={d.opening_bank == null ? 'Chưa nhập' : formatVnd(d.opening_bank)} tone={d.opening_bank == null ? 'warn' : undefined} />
        <KpiCard label="Ngày bắt đầu dùng sổ" value={d.books_start ? vnDate(d.books_start) : '—'} />
      </div>
      <InfoBox tone="neutral">Số dư đầu nhập 1 lần ở Cài đặt; sửa về sau bắt buộc ghi lý do (ảnh hưởng toàn bộ Sổ quỹ).</InfoBox>
      <div className={label}>Chi phí cố định hằng tháng · {formatVnd(fixedTotal)}</div>
      <div className={clsx(card, 'divide-y divide-line')}>
        {[
          ['Thuê mặt bằng', d.fixed_cost.rent],
          ['Lương nhân viên', d.fixed_cost.salary],
          ['Điện, nước, internet', d.fixed_cost.util],
          ['Khác', d.fixed_cost.other],
        ].map(([k, v]) => (
          <div key={k as string} className="flex justify-between px-3 py-2">
            <span>{k}</span>
            <b>{formatVnd(v as number)}</b>
          </div>
        ))}
      </div>
      <div className="text-xs text-muted">Tháng chưa ghi thực chi → máy tạm phân bổ theo ngày; khi ghi thực chi (Sổ thu chi) → dùng số thực.</div>
      <div className={label}>Phí nền tảng</div>
      <div className={clsx(card, 'divide-y divide-line')}>
        {Object.entries(d.app_fee).map(([k, v]) => (
          <div key={k} className="flex justify-between px-3 py-2"><span>{k}</span><b>{formatPermille(v)}</b></div>
        ))}
      </div>
    </div>
  );
}
