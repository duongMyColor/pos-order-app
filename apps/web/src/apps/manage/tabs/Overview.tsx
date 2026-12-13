/**
 * Quản lý › Tổng quan (ui/management-panel.md v0.2 › Tổng quan; fraud-detection.md "Kiểm tra sức khỏe quán";
 * shift-cashier.md "Chốt ngày"; design-system/13 CMP-M-02, 04, 09, 22, 23, 24, 26).
 */
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import clsx from 'clsx';
import { lazy, Suspense, useState, type ReactNode } from 'react';
import { businessDate, formatClock, formatDateTime, formatPermille, formatVnd } from '@pos/shared';
import { Button, EmptyState, InfoBox, Input, Pill, Seg, toast } from '../../../design-system/components';
import { api, errorMessage } from '../../../shared/api';
import { APPROVAL_TYPE_LABEL } from '../labels';
import { can, useManage } from '../session';
import { ForgotClockOutWarning } from './Attendance';
import { useLivePending } from './Approvals';
import { useCashLimit } from './Shifts';
import { Suggest, useSuggestTitle } from './Stock';
import { KpiCard, type ProductRow } from './ui';
import { Why } from '../sections/Why';

const Fraud = lazy(() => import('./Fraud'));

export type SecKey = 'tong-quan' | 'tien' | 'kho' | 'caidat';
type Go = (sec: SecKey) => void;
type Level = 'ok' | 'info' | 'warn' | 'bad';

// ------------------------------------------------------------------ dữ liệu
interface OwnerKpis {
  date: string;
  revenue: number;
  orders: number;
  channels: Record<string, { orders: number; revenue: number }>;
  funds: { cash: number; bank: number; app: number };
  hourly: Array<{ h: number; revenue: number; orders: number }>;
  top_items: Array<{ name: string; qty: number; revenue: number }>;
  preorders: Array<{ code: string; name: string | null; pickup_at: string; status: string; total: number; deposit: number }>;
  profit: {
    net_est: number;
    vs_yesterday: { revenue: number | null; profit: number | null };
    vs_last_week: { revenue: number | null; profit: number | null };
    estimated: string[];
    pl: {
      revenue: number;
      app_fee: number;
      other_income: number;
      net_revenue: number;
      cogs_meat: number;
      cogs_ingredients: number;
      cogs_waste: number;
      opex_vanhanh: number;
      fixed: number;
      tax: number;
      profit_after_tax: number;
    };
  };
  health: { items: Array<{ key: string; label: string; level: Level; value: string; money?: number }> };
}
interface Situation {
  no: string;
  group: 'A' | 'B' | 'C' | 'D' | 'E' | string;
  title: string;
  status: 'active' | 'prevention' | 'not_available';
  level: Level;
  count: number;
  summary: string;
  detect: string;
  prevent: string;
  money?: number;
}
interface Dash {
  revenue: number;
  orders: number;
  avg: number;
  cash: number;
  qr: number;
  qr_unmatched: number;
  voided?: number;
  revenue_yesterday?: number;
  channels?: Record<string, { orders: number; revenue: number }>;
  funds?: { cash: number; bank: number; app: number };
  top_items?: Array<{ name: string; qty: number; revenue: number }>;
  stock: ProductRow[];
  alerts: Array<{ id: string; type: string; staff: string | null; order_code: string | null; amount: number | null; reason: string; at: string }>;
}
interface DayClose {
  day: string;
  locked: boolean;
  items: Array<{ key: string; label: string; ok: boolean; detail: string | null }>;
  warnings: string[];
  ready: boolean;
}
interface Preorder {
  code: string;
  customer_name: string | null;
  phone?: string | null;
  pickup_at: string | null;
  status: string;
  deposit: number;
  lines: Array<{ qty: number; name?: string; item_name?: string; unit_name?: string }>;
}

const useCash = () =>
  useQuery({
    queryKey: ['shift-current'],
    queryFn: () => api<{ shift: { name: string } | null; cash: { expected: number; expenses: number } | null }>('GET', '/shifts/current'),
    refetchInterval: 30_000,
  });
const usePreorders = () =>
  useQuery({ queryKey: ['preorders-open'], queryFn: () => api<{ items: Preorder[] }>('GET', '/preorders'), refetchInterval: 60_000, enabled: can('pos.sell') !== 'no' });

const heldDeposit = (items: Preorder[] = []) => {
  const open = items.filter((o) => o.status === 'new' || o.status === 'ready');
  return { n: open.length, total: open.reduce((a, o) => a + (o.deposit ?? 0), 0), open };
};

// ------------------------------------------------------------------ khung thẻ
function Card({ title, span = 12, children, className }: { title?: ReactNode; span?: 6 | 12; children: ReactNode; className?: string }) {
  return (
    <section className={clsx('col-span-12 flex min-w-0 flex-col gap-3 rounded border border-line bg-surface p-4', span === 6 && 'min-[901px]:col-span-6', className)}>
      {title ? <h3 className="m-0 font-display text-md font-bold">{title}</h3> : null}
      {children}
    </section>
  );
}

function Delta({ v, label }: { v: number | null; label: string }) {
  if (v == null) return null;
  return (
    <span>
      <b className={v >= 0 ? 'text-accent' : 'text-danger'}>
        {v > 0 ? '▲' : v < 0 ? '▼' : ''} {formatPermille(Math.abs(v))}
      </b>{' '}
      {label}
    </span>
  );
}

export default function Overview({ go }: { go: Go }) {
  const isOwner = useManage((s) => s.session?.staff.base === 'owner');
  return (
    <div className="grid grid-cols-12 gap-3.5">
      {can('staff.clock') === 'yes' ? (
        <div className="col-span-12">
          <ForgotClockOutWarning />
        </div>
      ) : null}
      {isOwner ? <OwnerOverview go={go} /> : <ManagerOverview go={go} />}
    </div>
  );
}

// ================================================================== Chủ
/** Nhóm của thẻ phát hiện (management-panel.md › Tổng quan mục 2: Tiền / Thịt / Người). */
type Cat = 'tien' | 'thit' | 'nguoi';
const CAT_TAG: Record<Cat, string> = { tien: '💵 Tiền', thit: '🍖 Thịt', nguoi: '👤 Người' };
const GROUP_CAT: Record<string, { cat: Cat; sec: SecKey }> = {
  A: { cat: 'tien', sec: 'tien' },
  B: { cat: 'thit', sec: 'kho' },
  C: { cat: 'thit', sec: 'kho' },
  D: { cat: 'tien', sec: 'tien' },
  E: { cat: 'nguoi', sec: 'caidat' },
  F: { cat: 'tien', sec: 'tien' },
  G: { cat: 'nguoi', sec: 'caidat' },
  H: { cat: 'nguoi', sec: 'caidat' },
};
const HEALTH_CAT: Record<string, { cat: Cat; sec: SecKey }> = {
  ket: { cat: 'tien', sec: 'tien' },
  kho: { cat: 'thit', sec: 'kho' },
  song: { cat: 'thit', sec: 'kho' },
  huy: { cat: 'nguoi', sec: 'tien' },
  chi: { cat: 'tien', sec: 'tien' },
};

interface Finding {
  /** Khóa ổn định theo số liệu: cùng chuyện xảy ra lại với số liệu mới thì id đổi → thẻ hiện lại. */
  id: string;
  level: 'bad' | 'warn';
  cat: Cat;
  money: number;
  who?: string;
  title: string;
  why: string;
  todo: string;
  sec: SecKey | null;
  /** Thẻ tự hết khi việc được làm xong (không có nút Đã xử lý). */
  auto?: boolean;
}
interface OwnerFinding {
  id: string;
  level: 'bad' | 'warn';
  group: string;
  money: number;
  who: string;
  title: string;
  why: string;
  todo: string;
}
interface Resolution {
  id: string;
  day: string;
  finding_id: string;
  title: string;
  result: 'ok' | 'bad';
  note: string;
  who: string | null;
  money: number;
  by: string;
  at: string;
  reopened_at: string | null;
}

function OwnerOverview({ go }: { go: Go }) {
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ['owner-kpis'], queryFn: () => api<OwnerKpis>('GET', '/reports/owner-kpis'), refetchInterval: 60_000 });
  const fraud = useQuery({
    queryKey: ['fraud', 'today'],
    queryFn: () => api<{ situations: Situation[]; owner_findings?: OwnerFinding[] }>('GET', '/reports/fraud?period=today'),
    refetchInterval: 120_000,
    enabled: can('report.fraud') === 'yes',
  });
  const res = useQuery({
    queryKey: ['owner-findings-done'],
    queryFn: () => api<{ items: Resolution[] }>('GET', '/owner-findings/resolutions'),
    enabled: can('report.fraud') === 'yes',
  });
  const dayClose = useQuery({ queryKey: ['day-close'], queryFn: () => api<DayClose>('GET', '/reports/books/day-close'), refetchInterval: 60_000 });
  const cash = useCash();
  const pre = usePreorders();
  const d = q.data;
  if (q.isLoading) return <div className="col-span-12"><EmptyState>Đang tải…</EmptyState></div>;
  if (!d) return <div className="col-span-12"><InfoBox tone="warn">Không tải được Tổng quan</InfoBox></div>;

  const all: Finding[] = [
    ...d.health.items
      .filter((h) => h.key !== 'duyet' && (h.level === 'bad' || h.level === 'warn'))
      .map((h) => ({
        id: `h-${h.key}:${h.value}`,
        level: h.level as 'bad' | 'warn',
        cat: HEALTH_CAT[h.key]?.cat ?? 'tien',
        money: h.money ?? 0,
        title: `${h.label}: ${h.value}`,
        why: 'Chỉ số trong bảng kiểm tra sức khỏe quán hôm nay vượt mức bình thường.',
        todo: 'Mở chỗ gốc, xem từng dòng và hỏi người liên quan.',
        sec: HEALTH_CAT[h.key]?.sec ?? 'tien',
      })),
    ...(fraud.data?.situations ?? [])
      .filter((s) => s.status === 'active' && (s.level === 'bad' || s.level === 'warn'))
      .map((s) => {
        const g = GROUP_CAT[s.group] ?? { cat: 'tien' as Cat, sec: 'tien' as SecKey };
        return { id: `s-${s.no}:${s.count}`, level: s.level as 'bad' | 'warn', cat: g.cat, money: s.money ?? 0, title: `${s.title}: ${s.summary}`, why: s.detect, todo: s.prevent, sec: g.sec };
      }),
    ...(fraud.data?.owner_findings ?? []).map((f) => ({ ...f, cat: GROUP_CAT[f.group]?.cat ?? 'tien', sec: 'tien' as SecKey })),
  ];
  // Thẻ tự hết khi việc được làm xong (prototype fcNotices: ap / nok / not).
  const ownerWait = d.health.items.find((h) => h.key === 'duyet');
  if (ownerWait && ownerWait.level !== 'ok' && /chờ chủ/.test(ownerWait.value)) {
    all.push({ id: 'ap', level: 'warn', cat: 'tien', money: 0, title: `${ownerWait.value.replace('yêu cầu chờ chủ', 'yêu cầu đang chờ chủ duyệt')}`, why: 'Nhân viên không tự làm được, đang chờ bạn.', todo: 'Xem hóa đơn rồi Duyệt hoặc Từ chối.', sec: 'tien', auto: true });
  }
  const late = new Date().getHours() >= 22;
  const dc = dayClose.data;
  if (late && dc && !dc.locked) {
    if (dc.items.some((i) => i.key === 'stock' && !i.ok))
      all.push({ id: 'nok', level: 'warn', cat: 'thit', money: 0, title: 'Đã khuya mà quản lý chưa chốt kho hôm nay', why: 'Chưa chốt kho thì máy chưa biết thịt còn bao nhiêu, chưa soi được hao hụt.', todo: 'Nhắc quản lý cân và chốt kho trước khi về.', sec: 'kho', auto: true });
    if (dc.items.some((i) => i.key === 'raw' && !i.ok))
      all.push({ id: 'not', level: 'warn', cat: 'thit', money: 0, title: 'Quản lý chưa đếm tủ thịt sống hôm nay', why: 'Chưa đếm thì không biết có con nào mất không.', todo: 'Nhắc quản lý đếm tủ trước khi về.', sec: 'kho', auto: true });
  }
  const done = (res.data?.items ?? []).filter((r) => !r.reopened_at);
  const doneIds = new Set(done.map((r) => r.finding_id));
  const open = all.filter((f) => !doneIds.has(f.id));
  const bad = open.filter((f) => f.level === 'bad');
  const warn = open.filter((f) => f.level === 'warn');
  const money = bad.reduce((a, f) => a + (f.money || 0), 0);
  const liveIds = new Set(all.map((f) => f.id));
  const onResolved = () => {
    void qc.invalidateQueries({ queryKey: ['owner-findings-done'] });
    void qc.invalidateQueries({ queryKey: ['audit'] });
  };
  const pl = d.profit.pl;
  const held = heldDeposit(pre.data?.items);

  return (
    <>
      <section className={clsx('col-span-12 flex flex-col gap-1.5 rounded border border-l-[6px] border-line bg-surface p-4', bad.length ? 'border-l-danger' : warn.length ? 'border-l-warn' : 'border-l-accent')}>
        <h3 className="m-0 font-display text-md font-bold">Hôm nay quán có ổn không?</h3>
        <div className="font-display text-xl font-bold max-[640px]:text-[17px]">
          {bad.length || warn.length ? (
            <>
              {bad.length ? <span className="text-danger">{bad.length} khẩn cấp</span> : <span>Không có gì khẩn cấp</span>} · <span className="text-warn">{warn.length} nên xem</span>
            </>
          ) : (
            <span className="text-accent">Mọi thứ bình thường, chưa thấy gì đáng ngờ</span>
          )}
        </div>
        <span className="text-xs text-muted">
          {bad.length && money ? (
            <>
              Số tiền liên quan khoảng <b className="text-fg">{formatVnd(money)}</b>.{' '}
            </>
          ) : null}
          Máy tự soi nhật ký, két, kho, sổ chi mỗi khi bạn mở trang.
        </span>
        <Why
          what="Máy tự soi nhật ký, két, kho, sổ chi và chia thông báo thành 2 mức: Khẩn cấp (hỏi ngay) và Nên xem. Hỏi xong bấm Đã xử lý, chọn kết quả và ghi chú; thông báo chuyển xuống Đã xử lý."
          example="Khẩn cấp: “Hóa đơn bị hủy sau khi đã thu tiền, người xin tự duyệt”. Bạn hỏi người đó, xem camera. Khách trả lại thật → bấm Đã xử lý, chọn Không sao, ghi “khách trả lại thật, đã xem camera”."
        />
      </section>
      <FindingGroup title={`🔴 Khẩn cấp (${bad.length})`} note="Có thể đã mất tiền hoặc hàng. Hỏi người liên quan ngay." items={bad} go={go} onResolved={onResolved} />
      <FindingGroup title={`🟡 Nên xem (${warn.length})`} note="Bất thường hoặc việc chưa làm. Xem khi rảnh, để ý nếu lặp lại." items={warn} go={go} onResolved={onResolved} />
      {done.length ? <DoneList items={done} live={liveIds} onChanged={onResolved} /> : null}
      <DayCloseCard />
      <OwnerChecklist go={go} />
      <KpiCard
        label="Lãi hôm nay (ước tính)"
        value={formatVnd(d.profit.net_est)}
        tone={d.profit.net_est < 0 ? 'bad' : 'ok'}
        sub={
          <span className="flex flex-col">
            <Delta v={d.profit.vs_yesterday.profit} label="so với hôm qua" />
            <Delta v={d.profit.vs_last_week.profit} label="cùng thứ tuần trước" />
          </span>
        }
      />
      <KpiCard label="Doanh thu" value={formatVnd(d.revenue)} sub={<span>{d.orders} đơn · <Delta v={d.profit.vs_yesterday.revenue} label="hôm qua" /></span>} />
      <KpiCard label="Két phải có" value={cash.data?.cash ? formatVnd(cash.data.cash.expected) : '—'} sub={cash.data?.shift ? 'Đầu ca + thu mặt + cọc − chi từ két' : 'Chưa mở ca'} />
      <KpiCard label="Tiền cọc đang giữ" value={<span className="text-warn">{formatVnd(held.total)}</span>} sub={`${held.n} đơn đặt trước chưa lấy`} />
      <Card title="Lãi lỗ hôm nay" span={6}>
        <div className="flex flex-col gap-1.5">
          <PlRow label="Doanh thu bán hàng" v={pl.revenue} strong />
          <PlRow label="Phí GrabFood / ShopeeFood" v={-pl.app_fee} sub />
          {pl.other_income ? <PlRow label="Thu khác" v={pl.other_income} sub /> : null}
          <PlRow label="Doanh thu thực nhận" v={pl.net_revenue} strong />
          <PlRow label="Giá vốn thịt quay đã bán" v={-pl.cogs_meat} sub />
          <PlRow label="Giá vốn cơm, rau, nước chấm, đồ uống" v={-pl.cogs_ingredients} sub />
          <PlRow label="Hàng bỏ, hao hụt, NV ăn" v={-pl.cogs_waste} sub />
          <PlRow label="Chi vận hành (than, gas, đá…)" v={-pl.opex_vanhanh} sub />
          <PlRow label="Lãi gộp sau chi vận hành" v={pl.net_revenue - pl.cogs_meat - pl.cogs_ingredients - pl.cogs_waste - pl.opex_vanhanh} strong />
          <PlRow label="Chi phí cố định (thuê nhà, lương, điện nước, khấu hao) chia theo ngày" v={-pl.fixed} sub />
          {pl.tax ? <PlRow label="Thuế ước tính" v={-pl.tax} sub /> : null}
          <div className="mt-0.5 flex justify-between gap-2 border-t-2 border-fg pt-2 font-display text-lg font-bold">
            <span>Lãi ròng</span>
            <span className={pl.profit_after_tax >= 0 ? 'text-accent' : 'text-danger'}>{formatVnd(pl.profit_after_tax)}</span>
          </div>
        </div>
        <span className="text-xs text-muted">
          Biên lãi {pl.revenue ? Math.round((pl.profit_after_tax / pl.revenue) * 100) : 0}%.{' '}
          {d.profit.estimated.length ? 'Chi phí cố định đang tạm chia theo số tiền tháng ở Cài đặt. ' : ''}Chỉ chủ xem được mục này.
        </span>
      </Card>
      <HourlyCard hourly={d.hourly} />
      <SalesCards channels={d.channels} funds={d.funds} top={d.top_items} />
      {can('report.fraud') === 'yes' ? (
        <details className="col-span-12 rounded border border-line bg-surface">
          <summary className="cursor-pointer list-none px-4 py-3 font-display text-md font-bold">▸ Chi tiết 24 tình huống gian lận</summary>
          <div className="border-t border-line p-4">
            <Suspense fallback={<EmptyState>Đang tải…</EmptyState>}>
              <Fraud />
            </Suspense>
          </div>
        </details>
      ) : null}
    </>
  );
}

function PlRow({ label, v, strong, sub }: { label: string; v: number; strong?: boolean; sub?: boolean }) {
  return (
    <div className={clsx('flex justify-between gap-2', sub && 'pl-2.5 text-sm text-muted')}>
      <span>{sub ? `− ${label}` : label}</span>
      {strong ? <b>{formatVnd(v)}</b> : <span>{v < 0 ? `−${formatVnd(-v)}` : formatVnd(v)}</span>}
    </div>
  );
}

/** Thẻ Khẩn cấp / Nên xem (CMP-M-22) + form "Đã xử lý": Kết quả (Không sao / Có sai phạm) + ghi chú → lưu server (EP-55e). */
function FindingGroup({ title, note, items, go, onResolved }: { title: string; note: string; items: Finding[]; go: Go; onResolved: () => void }) {
  const [form, setForm] = useState<string | null>(null);
  return (
    <Card>
      <h3 className="m-0 font-display text-md font-bold">{title}</h3>
      <span className="-mt-2 text-xs text-muted">{note}</span>
      {!items.length ? <div className="text-muted">Không có.</div> : null}
      {items.length ? (
        <div className="grid grid-cols-[repeat(auto-fill,minmax(340px,1fr))] gap-2.5 max-[640px]:grid-cols-1">
          {items.map((f) => (
            <div key={f.id} className={clsx('flex flex-col gap-2 rounded border border-l-[5px] border-line bg-surface p-3', f.level === 'bad' ? 'border-l-danger' : 'border-l-warn')}>
              <div className="flex flex-wrap items-center gap-1.5 text-xs">
                <b className={f.level === 'bad' ? 'text-danger' : 'text-warn'}>{f.level === 'bad' ? 'Khẩn cấp' : 'Nên xem'}</b>
                <span className="rounded-full bg-surface-2 px-2 py-px">{CAT_TAG[f.cat]}</span>
                {f.money ? <b className="ml-auto">≈ {formatVnd(f.money)}</b> : null}
              </div>
              <div className="text-md font-semibold leading-snug">{f.title}</div>
              <div className="grid grid-cols-[110px_1fr] gap-2 text-sm max-[640px]:grid-cols-1 max-[640px]:gap-0.5">
                <span className="text-xs text-muted">Vì sao</span>
                <span>{f.why}</span>
              </div>
              <div className="grid grid-cols-[110px_1fr] gap-2 text-sm max-[640px]:grid-cols-1 max-[640px]:gap-0.5">
                <span className="text-xs text-muted">Nên làm</span>
                <span>{f.todo}</span>
              </div>
              <div className="flex flex-wrap items-center gap-1.5">
                {f.sec ? <Button size="sm" onClick={() => go(f.sec!)}>Xem chỗ gốc →</Button> : null}
                {f.auto ? (
                  <span className="text-xs text-muted">Tự hết khi việc này được làm xong.</span>
                ) : form !== f.id ? (
                  <Button size="sm" variant="primary" onClick={() => setForm(f.id)}>Đã xử lý</Button>
                ) : null}
              </div>
              {form === f.id ? <ResolveForm f={f} onCancel={() => setForm(null)} onDone={() => { setForm(null); onResolved(); }} /> : null}
            </div>
          ))}
        </div>
      ) : null}
    </Card>
  );
}

function ResolveForm({ f, onCancel, onDone }: { f: Finding; onCancel: () => void; onDone: () => void }) {
  const [result, setResult] = useState<'ok' | 'bad'>('ok');
  const [note, setNote] = useState('');
  const m = useMutation({
    mutationFn: () => api('POST', '/owner-findings/resolve', { finding_id: f.id, title: f.title, result, note: note.trim(), who: f.who || undefined, money: Math.max(0, Math.round(f.money || 0)) }),
    onSuccess: () => {
      toast(result === 'bad' ? 'Đã ghi sai phạm vào nhật ký' : 'Đã xử lý, thông báo đã ẩn');
      onDone();
    },
    onError: (e) => toast(errorMessage(e), 'danger'),
  });
  const save = () => {
    if (note.trim().length < 3) return toast('Ghi ngắn kết quả xử lý trước khi lưu', 'danger');
    m.mutate();
  };
  return (
    <div className="flex flex-col gap-1.5 border-t border-dashed border-line pt-2">
      <span className="text-xs text-muted">Kết quả</span>
      <Seg
        className="max-w-[320px]"
        value={result}
        onChange={setResult}
        options={[
          { value: 'ok', label: 'Không sao' },
          { value: 'bad', label: 'Có sai phạm' },
        ]}
      />
      <Input
        aria-label="Ghi chú xử lý"
        value={note}
        maxLength={300}
        onChange={(e) => setNote(e.target.value)}
        placeholder={result === 'bad' ? 'Đã xử lý thế nào? VD: nhắc nhở, trừ lương, thu lại quyền duyệt' : 'Lý do không sao? VD: khách trả lại thật, đã xem camera'}
      />
      <div className="flex flex-wrap gap-1.5">
        <Button size="sm" variant="primary" disabled={m.isPending} onClick={save}>Lưu</Button>
        <Button size="sm" onClick={onCancel}>Hủy</Button>
      </div>
    </div>
  );
}

/** "✓ Đã xử lý (N)": kết quả chủ đã ghi. Thông báo còn hiện (cùng số liệu) thì [Mở lại] được. */
function DoneList({ items, live, onChanged }: { items: Resolution[]; live: Set<string>; onChanged: () => void }) {
  const [show, setShow] = useState(false);
  const reopen = useMutation({
    mutationFn: (id: string) => api('POST', `/owner-findings/resolutions/${id}/reopen`),
    onSuccess: onChanged,
    onError: (e) => toast(errorMessage(e), 'danger'),
  });
  return (
    <Card>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex min-w-0 flex-col gap-0.5">
          <h3 className="m-0 font-display text-md font-bold">✓ Đã xử lý ({items.length})</h3>
          <span className="text-xs text-muted">Chủ đã hỏi và ghi kết quả. Cùng chuyện xảy ra lại với số liệu mới thì sẽ hiện lại ở trên.</span>
        </div>
        <Button size="sm" onClick={() => setShow((v) => !v)}>{show ? 'Thu gọn' : 'Xem'}</Button>
      </div>
      {show ? (
        <div className="flex flex-col gap-1.5">
          {items.slice(0, 30).map((r) => (
            <div key={r.id} className="grid grid-cols-[120px_1fr_auto] items-center gap-2.5 border-t border-line pt-1.5 max-[640px]:grid-cols-1">
              <span className={clsx('text-[12.5px] font-bold', r.result === 'bad' ? 'text-danger' : 'text-accent')}>{r.result === 'bad' ? '✕ Có sai phạm' : '✓ Không sao'}</span>
              <div className="flex min-w-0 flex-col">
                <b>{r.title}</b>
                <span className="text-xs text-muted">
                  {r.day.slice(8, 10)}/{r.day.slice(5, 7)} {formatClock(Date.parse(r.at))}
                  {r.who ? ` · liên quan: ${r.who}` : ''} · {r.note}
                </span>
              </div>
              {live.has(r.finding_id) ? (
                <Button size="sm" disabled={reopen.isPending} onClick={() => reopen.mutate(r.id)}>Mở lại</Button>
              ) : <span />}
            </div>
          ))}
        </div>
      ) : null}
    </Card>
  );
}

// ------------------------------------------------------------------ Chốt ngày (CMP-M-26)
function DayCloseCard() {
  const qc = useQueryClient();
  const allowed = useManage((s) => s.session?.staff.base === 'owner') || can('cash.close') === 'yes';
  const q = useQuery({ queryKey: ['day-close'], queryFn: () => api<DayClose>('GET', '/reports/books/day-close'), refetchInterval: 60_000, enabled: allowed });
  const lock = useMutation({
    mutationFn: (day: string) => api('POST', '/books/lock', { kind: 'day', day }, { idempotencyKey: `day-${day}` }),
    onSuccess: () => {
      toast('Đã chốt ngày');
      void qc.invalidateQueries({ queryKey: ['day-close'] });
    },
    onError: (e) => toast(errorMessage(e), 'danger'),
  });
  if (!allowed || !q.data) return null;
  const d = q.data;
  const missing = d.items.filter((i) => !i.ok).length;
  return (
    <Card className={clsx(d.ready && 'border-l-4 border-l-accent')}>
      <h3 className="m-0 font-display text-md font-bold">🗓 Chốt ngày</h3>
      <Why
        what="Lưu và khóa sổ của cả ngày (doanh thu, tiền mặt, QR, chi, lãi, hao hụt, thịt thiếu) vào Sổ sách. Máy chỉ cho chốt khi đã chốt ca, chốt kho, đếm tủ."
        example="22:15 quản lý chốt kho xong, đếm tủ xong, chủ đã nhận tiền nộp → bấm Chốt ngày. Sáng mai chủ mở Sổ sách thấy dòng hôm qua."
      />
      <span className="-mt-1 text-sm text-muted">
        Cuối ngày, sau khi chốt ca và chốt kho, bấm Chốt ngày để lưu và <b>khóa sổ</b> của ngày vào mục Sổ sách. Ngày sau máy bắt đầu sổ mới.
      </span>
      <div className="flex flex-wrap gap-1.5">
        {d.items.map((i) => (
          <span key={i.key} title={i.detail ?? ''} className={clsx('rounded-full px-2.5 py-0.5 text-sm', i.ok ? 'bg-accent-soft text-accent' : 'bg-danger-soft text-danger')}>
            {i.ok ? '✓' : '✕'} {i.label}
          </span>
        ))}
      </div>
      {d.warnings.map((w) => (
        <InfoBox key={w} tone="warn">{w}</InfoBox>
      ))}
      <div>
        {d.locked ? (
          <Pill tone="ready">Đã chốt ngày {d.day.slice(8, 10)}/{d.day.slice(5, 7)}</Pill>
        ) : (
          <Button variant={d.ready ? 'primary' : undefined} disabled={!d.ready || lock.isPending} onClick={() => lock.mutate(d.day)}>
            {d.ready ? 'Chốt ngày' : `Còn thiếu ${missing} việc`}
          </Button>
        )}
      </div>
    </Card>
  );
}

// ------------------------------------------------------------------ Việc kiểm tra của chủ (CMP-M-23)
const DAILY: Array<{ id: string; text: string; sec?: SecKey }> = [
  { id: 'd-health', text: 'Xem bảng “Hôm nay quán có ổn không?”' },
  { id: 'd-shifts', text: 'Biên bản các ca: ca nào lệch két', sec: 'tien' },
  { id: 'd-audit', text: 'Nhật ký: hủy hóa đơn, hủy món, xóa đơn', sec: 'tien' },
  { id: 'd-exp', text: 'Sổ chi: từng khoản có hợp lý', sec: 'tien' },
];
const WEEKLY: Array<{ id: string; text: string; sec?: SecKey }> = [
  { id: 'w-shrink', text: 'Hao hụt 7 ngày: ô đỏ, hoặc 0% liên tục', sec: 'kho' },
  { id: 'w-raw', text: 'Thịt sống: đối chiếu các ngày', sec: 'kho' },
  { id: 'w-ing', text: 'Đơn giá nguyên liệu có tăng vô lý', sec: 'kho' },
  { id: 'w-loyal', text: 'Khách tích điểm mua dày bất thường', sec: 'caidat' },
  { id: 'w-spot', text: 'Cân thử 1 phần thịt hoặc đếm két bất chợt' },
];
const weekKey = (day: string) => {
  const d = new Date(`${day}T00:00:00Z`);
  const mon = new Date(d.getTime() - ((d.getUTCDay() + 6) % 7) * 86_400_000);
  return mon.toISOString().slice(0, 10);
};
const CHK_KEY = 'qq-owner-checks';
function readChecks(): { day: string; week: string; done: Record<string, string> } {
  const today = businessDate(Date.now());
  const fresh = { day: today, week: weekKey(today), done: {} as Record<string, string> };
  try {
    const s = JSON.parse(localStorage.getItem(CHK_KEY) ?? 'null') as typeof fresh | null;
    if (!s) return fresh;
    const done: Record<string, string> = {};
    for (const [k, v] of Object.entries(s.done ?? {})) {
      if (k.startsWith('d-') && s.day === today) done[k] = v;
      if (k.startsWith('w-') && s.week === fresh.week) done[k] = v;
    }
    return { ...fresh, done };
  } catch {
    return fresh;
  }
}

function OwnerChecklist({ go }: { go: Go }) {
  const [st, setSt] = useState(readChecks);
  const toggle = (id: string) => {
    const done = { ...st.done };
    if (done[id]) delete done[id];
    else done[id] = formatClock(Date.now());
    const next = { ...st, done };
    localStorage.setItem(CHK_KEY, JSON.stringify(next));
    setSt(next);
  };
  const col = (label: string, list: typeof DAILY) => (
    <div className="flex flex-col">
      <span className="text-label font-semibold uppercase text-muted">
        {label} · {list.filter((x) => st.done[x.id]).length}/{list.length}
      </span>
      {list.map((x) => {
        const on = !!st.done[x.id];
        return (
          <div key={x.id} className="mt-1.5 flex items-center gap-1.5">
            <button
              type="button"
              aria-pressed={on}
              onClick={() => toggle(x.id)}
              className="flex min-h-[44px] flex-1 items-center gap-2.5 rounded border border-line bg-surface px-3 py-2 text-left"
            >
              <span className={clsx('grid h-[22px] w-[22px] flex-none place-items-center rounded-sm border-2 font-extrabold text-accent-fg', on ? 'border-accent bg-accent' : 'border-line')}>{on ? '✓' : ''}</span>
              <span className={clsx('flex-1', on && 'text-muted line-through')}>{x.text}</span>
              {on ? <em className="text-xs not-italic text-muted">{st.done[x.id]}</em> : null}
            </button>
            {x.sec ? <Button size="sm" onClick={() => go(x.sec!)}>Mở</Button> : null}
          </div>
        );
      })}
    </div>
  );
  return (
    <Card>
      <h3 className="m-0 font-display text-md font-bold">Việc kiểm tra của chủ</h3>
      <span className="-mt-2 text-xs text-muted">Tick khi làm xong. Máy ghi lại giờ, tuần sau tự làm mới.</span>
      <div className="grid grid-cols-2 gap-4 max-[760px]:grid-cols-1">
        {col('Hằng ngày', DAILY)}
        {col('Tuần này', WEEKLY)}
      </div>
    </Card>
  );
}

// ------------------------------------------------------------------ biểu đồ & bán hàng
function HourlyCard({ hourly }: { hourly: OwnerKpis['hourly'] }) {
  const hours = hourly.filter((x) => x.h >= 6 && x.h <= 20);
  const mx = Math.max(1, ...hours.map((x) => x.revenue));
  const peak = hours.reduce((a, x) => (x.revenue > a.revenue ? x : a), hours[0] ?? { h: 0, revenue: 0, orders: 0 });
  return (
    <Card title="Doanh thu theo giờ" span={6}>
      <div className="flex h-24 items-end gap-0.5 pt-2">
        {hours.map((x) => (
          <div key={x.h} className="flex h-full min-w-0 flex-1 flex-col items-center justify-end gap-0.5" title={`${x.h}h: ${formatVnd(x.revenue)} · ${x.orders} đơn`}>
            <div className="max-h-[calc(100%-16px)] w-full rounded-t-[3px] bg-accent" style={{ height: `${x.revenue ? Math.max(4, (x.revenue / mx) * 100) : 0}%`, minHeight: 2 }} />
            <span className="text-[9px] leading-none text-muted">{x.h}h</span>
          </div>
        ))}
      </div>
      <span className="text-xs text-muted">{peak.revenue ? `Cao điểm lúc ${peak.h}h · ${formatVnd(peak.revenue)}. Dùng để xếp người và giờ quay lò.` : 'Chưa có doanh thu hôm nay.'}</span>
    </Card>
  );
}

const TYPE_ROWS: Array<[string, string, string[]]> = [
  ['quick', 'Bán nhanh', ['counter', 'dine_in']],
  ['table', 'Mở bàn', ['table']],
  ['preorder', 'Đặt trước', ['preorder']],
  ['delivery', 'Giao hàng', ['delivery']],
];

function Bar({ label, v, max }: { label: string; v: number; max: number }) {
  return (
    <div className="grid grid-cols-[110px_minmax(0,1fr)_96px] items-center gap-2.5 max-[520px]:grid-cols-[80px_minmax(0,1fr)_84px]">
      <span className="truncate">{label}</span>
      <div className="h-2.5 rounded-r bg-surface-2">
        <div className="h-full min-w-[2px] rounded-r bg-accent" style={{ width: `${(v / max) * 100}%` }} />
      </div>
      <span className="text-right font-semibold">{formatVnd(v)}</span>
    </div>
  );
}

function SalesCards({ channels, funds, top }: { channels: Record<string, { revenue: number }>; funds: { cash: number; bank: number; app: number }; top: Array<{ name: string; revenue: number }> }) {
  const rows = TYPE_ROWS.map(([k, n, chs]) => ({ k, n, v: chs.reduce((a, c) => a + (channels[c]?.revenue ?? 0), 0) }));
  const mxT = Math.max(1, ...rows.map((r) => r.v));
  const mxI = Math.max(1, ...top.map((t) => t.revenue));
  const total = funds.cash + funds.bank + funds.app;
  const pc = (v: number) => (total ? Math.round((v / total) * 100) : 0);
  return (
    <>
      <Card title="Loại đơn & thanh toán" span={6}>
        <div className="flex flex-col gap-2.5">
          {rows.map((r) => (
            <Bar key={r.k} label={r.n} v={r.v} max={mxT} />
          ))}
        </div>
        <div className="flex flex-wrap gap-3 border-t border-line pt-2.5 text-sm">
          <span>Mặt <b>{formatVnd(funds.cash)}</b> ({pc(funds.cash)}%)</span>
          <span>QR <b>{formatVnd(funds.bank)}</b> ({pc(funds.bank)}%)</span>
          <span>App giao hàng <b>{formatVnd(funds.app)}</b> ({pc(funds.app)}%)</span>
        </div>
      </Card>
      <Card title="Món bán chạy" span={6}>
        {!top.length ? <span className="text-sm text-muted">Chưa có</span> : null}
        <div className="flex flex-col gap-2.5">
          {top.map((t) => (
            <Bar key={t.name} label={t.name} v={t.revenue} max={mxI} />
          ))}
        </div>
      </Card>
    </>
  );
}

// ================================================================== Quản lý
const SEV: Record<'danger' | 'warn' | 'info', string> = { danger: 'Gấp', warn: 'Cần xem', info: 'Lưu ý' };
interface Todo {
  sev: 'danger' | 'warn' | 'info';
  title: string;
  sub?: string;
  sec: SecKey;
}
const ALERT_LABEL: Record<string, string> = {
  'order.bill_void': 'Hủy hóa đơn',
  'auth.pin_locked': 'Khóa PIN (sai 5 lần)',
  'order.price_mismatch': 'Đơn offline lệch giá',
  'payment.qr_unmatched': 'QR chưa thấy tiền về',
  'loyalty.staff_phone': 'Tích điểm SĐT nhân viên',
  'shift.close': 'Lệch két quá mức cho phép',
  'order.reprint': 'In lại hóa đơn',
};

function ManagerOverview({ go }: { go: Go }) {
  const q = useQuery({ queryKey: ['dashboard'], queryFn: () => api<Dash>('GET', '/reports/dashboard'), refetchInterval: 30_000 });
  const pending = useLivePending();
  const cash = useCash();
  const pre = usePreorders();
  const suggestTitle = useSuggestTitle();
  const L = useCashLimit();
  const ing = useQuery({
    queryKey: ['ingredients-low'],
    queryFn: () => api<{ items: Array<{ id: string; name: string; unit: string; stock: number; low: number; off: boolean; need_buy: boolean }> }>('GET', '/ingredients'),
    refetchInterval: 120_000,
  });
  const shifts = useQuery({ queryKey: ['shifts'], queryFn: () => api<{ items: Array<{ id: string; name: string; cashier_id: string; closed_at: string | null; diff?: number | null; note?: string | null }> }>('GET', '/shifts') });
  const staff = useQuery({ queryKey: ['staff-login'], queryFn: () => api<{ items: Array<{ id: string; name: string }> }>('GET', '/auth/staff') });
  const tables = useQuery({
    queryKey: ['tables'],
    queryFn: () => api<{ items: Array<{ id: string; name: string; order: { minutes: number; warn: boolean } | null }> }>('GET', '/tables'),
    refetchInterval: 60_000,
    enabled: can('pos.sell') !== 'no',
  });
  const dayClose = useQuery({ queryKey: ['day-close'], queryFn: () => api<DayClose>('GET', '/reports/books/day-close'), refetchInterval: 60_000, enabled: can('cash.close') === 'yes' });
  if (q.isLoading) return <div className="col-span-12"><EmptyState>Đang tải…</EmptyState></div>;
  if (!q.data) return <div className="col-span-12"><InfoBox tone="warn">Không tải được Tổng quan</InfoBox></div>;
  const d = q.data;
  const held = heldDeposit(pre.data?.items);
  const soon = held.open.filter((o) => o.pickup_at && Date.parse(o.pickup_at) - Date.now() < 4 * 3600_000);
  const names = Object.fromEntries((staff.data?.items ?? []).map((x) => [x.id, x.name]));
  // Tỷ lệ hủy hóa đơn hôm nay (Gấp khi > 3%, như prototype).
  const voidRate = d.orders + (d.voided ?? 0) > 0 ? ((d.voided ?? 0) * 100) / (d.orders + (d.voided ?? 0)) : 0;
  const lastShift = (shifts.data?.items ?? []).find((x) => x.closed_at && x.diff != null);
  const ymd = (ms: number) => businessDate(ms);
  const whenLabel = (ms: number) => (ymd(ms) === ymd(Date.now()) ? formatClock(ms) : ymd(ms) === ymd(Date.now() - 86_400_000) ? `Hôm qua ${formatClock(ms)}` : formatDateTime(ms));
  const longTables = (tables.data?.items ?? []).filter((t) => t.order?.warn);
  const dc = dayClose.data;
  const todos: Todo[] = [
    ...(pending.length
      ? [{ sev: 'danger' as const, title: `${pending.length} yêu cầu chờ duyệt`, sub: [...new Set(pending.map((a) => APPROVAL_TYPE_LABEL[a.type] ?? a.type))].join(' · '), sec: 'tien' as SecKey }]
      : []),
    ...(voidRate > 3 ? [{ sev: 'danger' as const, title: `Tỷ lệ hủy ${voidRate.toFixed(1).replace('.', ',')}%, vượt ngưỡng 3%`, sub: 'Xem ai hủy nhiều trong nhật ký', sec: 'tien' as SecKey }] : []),
    ...(d.qr_unmatched ? [{ sev: 'danger' as const, title: `${d.qr_unmatched} khoản QR chưa khớp ngân hàng`, sub: 'Sau 30 phút chưa thấy tiền về', sec: 'tien' as SecKey }] : []),
    ...d.alerts.map((a) => ({
      sev: (a.type === 'order.reprint' ? 'warn' : 'danger') as Todo['sev'],
      title: `${ALERT_LABEL[a.type] ?? a.type}${a.order_code ? ` · HĐ #${a.order_code}` : ''}${a.amount != null ? ` · ${formatVnd(a.amount)}` : ''}`,
      sub: `${formatClock(Date.parse(a.at))} · ${a.staff ?? ''}${a.reason ? ` · ${a.reason}` : ''}`,
      sec: 'tien' as SecKey,
    })),
    ...longTables.map((t) => ({ sev: 'warn' as const, title: `${t.name} mở ${t.order!.minutes} phút`, sub: 'Bàn mở quá 90 phút: nhắc khách gọi thêm hoặc thanh toán', sec: 'tong-quan' as SecKey })),
    ...d.stock
      .filter((p) => p.off || p.qty <= p.low)
      .map((p) => ({ sev: (p.off || p.qty <= 0 ? 'warn' : 'info') as Todo['sev'], title: p.off || p.qty <= 0 ? `${p.name} đã hết` : `${p.name} sắp hết`, sub: 'Báo bếp quay thêm hoặc nhập lò', sec: 'kho' as SecKey })),
    ...(ing.data?.items ?? [])
      .filter((i) => i.need_buy)
      .map((i) => ({
        sev: 'warn' as const,
        title: `${i.name} còn ${(i.stock / 1000).toLocaleString('vi-VN', { maximumFractionDigits: 2 })} ${i.unit}`,
        sub: `Dưới mức tối thiểu ${(i.low / 1000).toLocaleString('vi-VN', { maximumFractionDigits: 2 })} ${i.unit}`,
        sec: 'kho' as SecKey,
      })),
    ...(lastShift && lastShift.diff
      ? [{
          sev: (Math.abs(lastShift.diff) > L ? 'danger' : 'info') as Todo['sev'],
          title: `${lastShift.name} (${names[lastShift.cashier_id] ?? 'NV'}) ${lastShift.diff < 0 ? 'thiếu' : 'thừa'} ${formatVnd(Math.abs(lastShift.diff))} khi chốt két`,
          sub: `${whenLabel(Date.parse(lastShift.closed_at!))}${lastShift.note ? ` · ${lastShift.note}` : ''} · mức chấp nhận ${formatVnd(L)}`,
          sec: 'tien' as SecKey,
        }]
      : []),
    ...(dc && !dc.locked && dc.items.some((i) => i.key === 'stock' && !i.ok) ? [{ sev: 'info' as const, title: 'Chưa chốt kho hôm nay', sub: 'Khi đóng cửa: cân phần còn lại, ghi số bỏ', sec: 'kho' as SecKey }] : []),
    ...(dc && !dc.locked && dc.items.some((i) => i.key === 'raw' && !i.ok) ? [{ sev: 'info' as const, title: 'Chưa đếm tủ thịt sống hôm nay', sub: 'Cuối ngày đếm số con còn trong tủ, so với máy', sec: 'kho' as SecKey }] : []),
    ...soon.map((o) => ({
      sev: 'info' as const,
      title: `Đơn hẹn ${o.pickup_at ? whenLabel(Date.parse(o.pickup_at)) : '—'}: ${o.customer_name ?? ''}`,
      sub: `${o.lines.map((l) => `${l.qty}× ${l.unit_name ?? ''} ${l.item_name ?? l.name ?? ''}`.replace(/\s+/g, ' ').trim()).join(', ')} · ${o.deposit ? `đã cọc ${formatVnd(o.deposit)}` : 'chưa cọc'}`,
      sec: 'tong-quan' as SecKey,
    })),
  ];
  const order = { danger: 0, warn: 1, info: 2 };
  todos.sort((a, b) => order[a.sev] - order[b.sev]);
  const revDelta = d.revenue_yesterday ? Math.round(((d.revenue - d.revenue_yesterday) * 1000) / d.revenue_yesterday) : null;
  return (
    <>
      <div className="col-span-12 flex flex-col gap-2">
        {!todos.length ? <InfoBox tone="info">Không có việc cần làm ngay.</InfoBox> : null}
        {todos.map((t, i) => (
          <div
            key={i}
            className={clsx(
              'flex items-center gap-3 rounded border px-3.5 py-2.5 max-[600px]:flex-wrap',
              t.sev === 'danger' && 'border-danger bg-danger-soft',
              t.sev === 'warn' && 'border-warn bg-warn-soft',
              t.sev === 'info' && 'border-info bg-info-soft',
            )}
          >
            <span className={clsx('min-w-[62px] text-[11px] font-bold uppercase tracking-wide', t.sev === 'danger' ? 'text-danger' : t.sev === 'warn' ? 'text-warn' : 'text-info')}>{SEV[t.sev]}</span>
            <div className="flex min-w-0 flex-1 flex-col gap-0.5">
              <b>{t.title}</b>
              {t.sub ? <span className="text-sm text-muted">{t.sub}</span> : null}
            </div>
            {t.sec !== 'tong-quan' ? <Button size="sm" onClick={() => go(t.sec)}>Xử lý</Button> : null}
          </div>
        ))}
      </div>
      <DayCloseCard />
      <KpiCard label="Doanh thu" value={formatVnd(d.revenue)} sub={revDelta != null ? <Delta v={revDelta} label="so với hôm qua" /> : `Tiền mặt ${formatVnd(d.cash)} · QR ${formatVnd(d.qr)}`} />
      <KpiCard label="Số đơn" value={d.orders} sub={`Trung bình ${formatVnd(d.avg)}/đơn`} />
      <KpiCard label="Két phải có" value={cash.data?.cash ? formatVnd(cash.data.cash.expected) : '—'} sub={cash.data?.cash ? `Chi từ két hôm nay ${formatVnd(cash.data.cash.expenses)}` : 'Chưa mở ca'} />
      <KpiCard label="Tiền cọc đang giữ" value={<span className="text-warn">{formatVnd(held.total)}</span>} sub={`${held.n} đơn đặt trước`} />
      <Card title="Đơn đặt trước" span={6}>
        {!held.open.length ? (
          <EmptyState>Không có đơn đặt trước.</EmptyState>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-left">
              <thead>
                <tr className="text-label uppercase text-muted">
                  <th className="border-b border-line px-1.5 py-2 font-semibold">Giờ lấy</th>
                  <th className="border-b border-line px-1.5 py-2 font-semibold">Khách</th>
                  <th className="border-b border-line px-1.5 py-2 font-semibold">Món</th>
                  <th className="border-b border-line px-1.5 py-2 text-right font-semibold">Cọc</th>
                </tr>
              </thead>
              <tbody>
                {held.open.map((o) => (
                  <tr key={o.code}>
                    <td className="whitespace-nowrap border-b border-line px-1.5 py-2 font-bold">{o.pickup_at ? formatClock(Date.parse(o.pickup_at)) : '—'}</td>
                    <td className="border-b border-line px-1.5 py-2">
                      {o.customer_name ?? '—'}
                      {o.phone ? <div className="text-xs text-muted">{o.phone}</div> : null}
                    </td>
                    <td className="border-b border-line px-1.5 py-2">{o.lines.map((l) => `${l.qty}× ${l.unit_name ?? ''} ${l.item_name ?? l.name ?? ''}`.replace(/\s+/g, ' ')).join(', ')}</td>
                    <td className="whitespace-nowrap border-b border-line px-1.5 py-2 text-right">{o.deposit ? formatVnd(o.deposit) : <span className="text-muted">Chưa</span>}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>
      <Card title={suggestTitle} span={6}>
        <Suggest />
      </Card>
      {d.channels && d.funds && d.top_items ? <SalesCards channels={d.channels} funds={d.funds} top={d.top_items} /> : null}
    </>
  );
}
