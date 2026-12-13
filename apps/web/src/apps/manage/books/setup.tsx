/**
 * ⚙ Thiết lập của Sổ sách — tab Thuế và tab Số dư đầu (features/bookkeeping.md mục 5, "Số dư đầu quỹ").
 * Sửa ngay trong tab (chỉ Chủ): thuế qua EP-64 `PATCH /settings/store`, số dư đầu qua `PATCH /settings/opening`.
 */
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import clsx from 'clsx';
import { useState } from 'react';
import { formatVnd } from '@pos/shared';
import { Button, EmptyState, Field, Input, toast } from '../../../design-system/components';
import { api, errorMessage } from '../../../shared/api';
import { moneyInput, parseMoney, pct0, sel, today, vnDate } from './shared';
import { Card, KV, Stat, Stats } from './ui';

interface TaxResp {
  settings: { vat: number; pit: number; rate: number; threshold: number; ex_app: boolean; mode: 'all' | 'over' };
  year: string;
  ytd_revenue: number;
  over_threshold: boolean;
  months: Array<{ month: string; revenue: number; app_revenue: number; taxable: number; tax: number }>;
  total_tax: number;
  data_from: string | null;
  avg_per_day: number;
  forecast: number;
  forecast_over: boolean;
}

/** Phần nghìn ↔ chữ "%" có dấu phẩy: 15 ↔ "1,5". */
const pmToStr = (v: number) => (v / 10).toLocaleString('vi-VN', { maximumFractionDigits: 1, useGrouping: false });
const strToPm = (s: string) => {
  const n = Number(s.trim().replace(',', '.'));
  return s.trim() === '' || !Number.isFinite(n) ? null : Math.round(n * 10);
};

function useSaveInvalidate() {
  const qc = useQueryClient();
  return () => {
    void qc.invalidateQueries({ queryKey: ['books'] });
    void qc.invalidateQueries({ queryKey: ['settings-store'] });
  };
}

export function Tax() {
  const q = useQuery({ queryKey: ['books', 'tax'], queryFn: () => api<TaxResp>('GET', '/reports/books/tax') });
  const d = q.data;
  if (!d) return <Card><EmptyState>{q.isLoading ? 'Đang tải…' : errorMessage(q.error)}</EmptyState></Card>;
  const s = d.settings;
  const pc = s.threshold ? Math.min(100, Math.round((d.ytd_revenue * 100) / s.threshold)) : 0;
  return (
    <div className="grid grid-cols-12 gap-3.5">
      <Card title="Cài đặt thuế" why="bk-thue" className="col-span-6 max-[900px]:col-span-12">
        <TaxForm key={`${s.vat}-${s.pit}-${s.threshold}-${s.mode}-${s.ex_app}`} s={s} />
      </Card>
      <Card title="Doanh thu từ đầu năm so với mốc" className="col-span-6 max-[900px]:col-span-12">
        <Stats>
          <Stat label="Doanh thu từ đầu năm" value={formatVnd(d.ytd_revenue)} sub={`${pc}% mốc ${formatVnd(s.threshold)}`} tone={d.over_threshold ? 'dn' : undefined} />
          <Stat
            label="Dự báo cả năm"
            value={<span className={d.forecast_over ? 'text-warn' : 'text-accent'}>{formatVnd(d.forecast)}</span>}
            sub={`theo trung bình ${formatVnd(d.avg_per_day)}/ngày`}
          />
        </Stats>
        <div className="my-1 h-2.5 overflow-hidden rounded-full bg-surface-2">
          <div className={clsx('h-full', d.over_threshold ? 'bg-warn' : 'bg-accent')} style={{ width: `${pc}%` }} />
        </div>
        {d.forecast_over ? (
          <div className="rounded border border-warn bg-warn-soft px-3 py-2 text-sm font-semibold text-warn">
            Theo tốc độ hiện tại, doanh thu năm có thể vượt {formatVnd(s.threshold)}. Vượt mốc thì phải dùng hóa đơn điện tử từ máy tính tiền và đổi mẫu sổ (S2b, S2c). Nên báo kế toán sớm.
          </div>
        ) : null}
        <KV k="Thuế ước tính từ đầu năm (theo cài đặt hiện tại)" v={formatVnd(d.total_tax)} />
        <KV k="Doanh thu đơn app từ đầu năm" v={formatVnd(d.months.reduce((a, m) => a + m.app_revenue, 0))} />
        {d.data_from && d.data_from > `${d.year}-01-01` ? (
          <span className="text-sm text-muted">Máy mới có số liệu từ {vnDate(d.data_from)}, nên dự báo còn thô.</span>
        ) : null}
      </Card>
    </div>
  );
}

function TaxForm({ s }: { s: TaxResp['settings'] }) {
  const done = useSaveInvalidate();
  const [vat, setVat] = useState(pmToStr(s.vat));
  const [pit, setPit] = useState(pmToStr(s.pit));
  const [mode, setMode] = useState<'all' | 'over'>(s.mode);
  const [thr, setThr] = useState(String(s.threshold));
  const [exApp, setExApp] = useState(s.ex_app);
  const v1 = strToPm(vat);
  const v2 = strToPm(pit);
  const ok = v1 != null && v2 != null && v1 >= 0 && v2 >= 0 && v1 <= 200 && v2 <= 200;
  const m = useMutation({
    mutationFn: () =>
      api('PATCH', '/settings/store', {
        tax_vat: v1,
        tax_pit: v2,
        // Thuế ước tính (báo cáo nhanh) = GTGT + TNCN, giữ đồng bộ với Sổ sách.
        tax_rate: (v1 ?? 0) + (v2 ?? 0),
        tax_mode: mode,
        tax_threshold: parseMoney(thr) || 1_000_000_000,
        tax_ex_app: exApp,
      }),
    onSuccess: () => (toast('Đã lưu cài đặt thuế'), done()),
    onError: (e) => toast(errorMessage(e), 'danger'),
  });
  return (
    <>
      <span className="text-sm text-muted">Máy dùng các số này để tính dòng "Thuế ước tính" ở tab Kết quả. Nhập theo hướng dẫn của kế toán hoặc chi cục thuế.</span>
      <div className="grid grid-cols-3 gap-x-2.5 gap-y-3 max-[520px]:grid-cols-1">
        <Field label="Thuế GTGT (%)">
          <Input inputMode="decimal" value={vat} onChange={(e) => setVat(e.target.value.replace(/[^\d,.]/g, ''))} />
        </Field>
        <Field label="Thuế TNCN (%)">
          <Input inputMode="decimal" value={pit} onChange={(e) => setPit(e.target.value.replace(/[^\d,.]/g, ''))} />
        </Field>
        <span className="max-[520px]:hidden" />
        <div className="col-span-2 max-[520px]:col-span-1">
          <Field label="Tính thuế trên">
            <select className={sel} value={mode} onChange={(e) => setMode(e.target.value as 'all' | 'over')}>
              <option value="all">Toàn bộ doanh thu (an toàn, đang dùng)</option>
              <option value="over">Chỉ phần doanh thu năm vượt mốc miễn thuế</option>
            </select>
          </Field>
        </div>
        <Field label="Mốc miễn thuế (₫/năm)">
          <Input inputMode="numeric" value={moneyInput(thr)} onChange={(e) => setThr(e.target.value)} />
        </Field>
        <label className="col-span-2 flex min-h-[44px] cursor-pointer items-center gap-2.5 max-[520px]:col-span-1 rounded-btn border border-line px-3 py-2">
          <input type="checkbox" className="h-4 w-4 accent-[var(--accent)]" checked={exApp} onChange={(e) => setExApp(e.target.checked)} />
          <span>Không tính thuế cho đơn Grab, Shopee (sàn đã khấu trừ, nộp thay quán)</span>
        </label>
      </div>
      {!ok ? <span className="text-sm text-danger">Tỷ lệ thuế phải là số từ 0 đến 20.</span> : null}
      <div>
        <Button variant="primary" disabled={!ok || m.isPending} onClick={() => m.mutate()}>Lưu cài đặt thuế</Button>
      </div>
      <span className="text-sm text-muted">
        Mặc định tính thuế trên toàn bộ doanh thu để không bị thiếu tiền thuế. Khi kế toán xác nhận quán được miễn hoặc được trừ phần nào thì đổi ở đây. Mọi lần sửa đều ghi nhật ký. Tổng hiện tại: {pct0(s.rate)}.
      </span>
    </>
  );
}

interface OpeningResp {
  opening_cash: number | null;
  opening_bank: number | null;
  books_start: string | null;
}

export function Opening() {
  const q = useQuery({ queryKey: ['books', 'opening'], queryFn: () => api<OpeningResp>('GET', '/reports/books/opening') });
  const d = q.data;
  if (!d) return <Card><EmptyState>{q.isLoading ? 'Đang tải…' : errorMessage(q.error)}</EmptyState></Card>;
  return <OpeningForm key={`${d.opening_cash}-${d.opening_bank}-${d.books_start}`} d={d} />;
}

function OpeningForm({ d }: { d: OpeningResp }) {
  const done = useSaveInvalidate();
  const first = d.opening_cash == null && d.opening_bank == null && d.books_start == null;
  const [cash, setCash] = useState(d.opening_cash == null ? '' : String(d.opening_cash));
  const [bank, setBank] = useState(d.opening_bank == null ? '' : String(d.opening_bank));
  const [start, setStart] = useState(d.books_start ?? today());
  const [reason, setReason] = useState('');
  const m = useMutation({
    mutationFn: () => api('PATCH', '/settings/opening', { opening_cash: parseMoney(cash), opening_bank: parseMoney(bank), books_start: start, reason: reason.trim() || undefined }),
    onSuccess: () => (toast('Đã lưu số dư đầu'), setReason(''), done()),
    onError: (e) => toast(errorMessage(e), 'danger'),
  });
  const ok = !!start && (first || reason.trim().length > 0);
  return (
    <Card title="Số dư đầu quỹ" why="bk-sodu">
      <p className="m-0 text-sm text-muted">
        Số tiền có sẵn ngày bắt đầu dùng sổ{d.books_start ? ` (${vnDate(d.books_start)})` : ''}. Chỉ nhập một lần. Sửa về sau sẽ làm đổi toàn bộ Sổ quỹ, nên phải ghi lý do.
      </p>
      <div className={clsx('my-2 grid items-end gap-2.5 max-[760px]:grid-cols-1', d.books_start ? 'grid-cols-[repeat(3,minmax(0,1fr))_auto]' : 'grid-cols-[repeat(4,minmax(0,1fr))_auto]')}>
        {!d.books_start ? (
          <Field label="Ngày bắt đầu dùng sổ">
            <Input type="date" value={start} max={today()} onChange={(e) => setStart(e.target.value)} />
          </Field>
        ) : null}
        <Field label="Tiền mặt (két)">
          <Input inputMode="numeric" placeholder="VD 2.000.000" value={moneyInput(cash)} onChange={(e) => setCash(e.target.value)} />
        </Field>
        <Field label="Ngân hàng">
          <Input inputMode="numeric" placeholder="VD 30.000.000" value={moneyInput(bank)} onChange={(e) => setBank(e.target.value)} />
        </Field>
        <Field label={first ? 'Lý do (không bắt buộc lần đầu)' : 'Lý do sửa (bắt buộc)'}>
          <Input value={reason} maxLength={200} placeholder="VD: nhập nhầm số két" onChange={(e) => setReason(e.target.value)} />
        </Field>
        <Button variant="primary" className="min-h-[44px]" disabled={!ok || m.isPending} onClick={() => m.mutate()}>Lưu số dư đầu</Button>
      </div>
    </Card>
  );
}
