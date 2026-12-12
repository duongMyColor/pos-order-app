/**
 * Tổng quan (management-panel.md "Dashboard"): KPI, cảnh báo, tồn kho.
 * Chủ thấy thêm (management-panel.md "KPI bổ sung (chỉ Chủ)" + fraud-detection.md "Kiểm tra sức khỏe quán"):
 * 6 chỉ số sức khỏe, lãi ròng ước tính, giá vốn %, chi phí ngày, so sánh hôm qua / tuần trước, doanh thu theo kênh,
 * tiền mặt vs ngân hàng, món bán chạy, chờ duyệt, bàn đang mở, đơn hẹn hôm nay, ca/két, hao hụt.
 */
import { useQuery } from '@tanstack/react-query';
import clsx from 'clsx';
import { formatClock, formatMoneyShort, formatPermille, formatVnd } from '@pos/shared';
import { EmptyState, InfoBox, Pill } from '../../../design-system/components';
import { api } from '../../../shared/api';
import { can, useManage } from '../session';
import { ForgotClockOutWarning } from './Attendance';
import { KpiCard, StockCard, type ProductRow } from './ui';

interface Dash {
  date: string;
  orders: number;
  revenue: number;
  avg: number;
  discount: number;
  voided: number;
  loyalty_rate: number;
  cash: number;
  qr: number;
  qr_unmatched: number;
  stock: ProductRow[];
  alerts: Array<{ id: string; type: string; staff: string | null; approver: string | null; order_code: string | null; amount: number | null; reason: string; at: string }>;
}

const ALERT_LABEL: Record<string, string> = {
  'order.bill_void': 'Hủy hóa đơn',
  'auth.pin_locked': 'Khóa PIN (sai 5 lần)',
  'order.price_mismatch': 'Đơn offline lệch giá',
  'payment.qr_unmatched': 'QR chưa thấy tiền về',
  'loyalty.staff_phone': 'Tích điểm SĐT nhân viên',
  'shift.close': 'Lệch két > 20.000₫',
  'order.reprint': 'In lại hóa đơn',
};

export default function Dashboard() {
  const isOwner = useManage((s) => s.session?.staff.base === 'owner');
  const q = useQuery({ queryKey: ['dashboard'], queryFn: () => api<Dash>('GET', '/reports/dashboard'), refetchInterval: 30_000 });
  if (q.isLoading) return <EmptyState>Đang tải…</EmptyState>;
  if (q.error || !q.data) return <EmptyState>Không tải được Tổng quan</EmptyState>;
  const d = q.data;
  return (
    <div className="grid grid-cols-12 gap-3.5">
      {can('staff.clock') === 'yes' ? (
        <div className="col-span-12">
          <ForgotClockOutWarning />
        </div>
      ) : null}
      {isOwner ? <OwnerPanel /> : null}
      <KpiCard label="Doanh thu hôm nay" value={formatMoneyShort(d.revenue)} sub={formatVnd(d.revenue)} />
      <KpiCard label="Số đơn" value={d.orders} sub={d.voided ? `${d.voided} đơn đã hủy` : 'Không có đơn hủy'} tone={d.voided ? 'warn' : undefined} />
      <KpiCard label="Trung bình / đơn" value={formatMoneyShort(d.avg)} sub={`Giảm giá ${formatVnd(d.discount)}`} />
      <KpiCard label="Tích điểm" value={formatPermille(d.loyalty_rate)} sub="% đơn có SĐT (mục tiêu > 40%)" tone={d.loyalty_rate >= 400 ? 'ok' : 'warn'} />
      <KpiCard label="Tiền mặt" value={formatMoneyShort(d.cash)} sub={formatVnd(d.cash)} />
      <KpiCard label="Chuyển khoản QR" value={formatMoneyShort(d.qr)} sub={formatVnd(d.qr)} />
      <KpiCard label="QR chưa khớp ngân hàng" value={d.qr_unmatched} sub="Sau 30 phút chưa thấy tiền về" tone={d.qr_unmatched ? 'bad' : 'ok'} />
      <div className="col-span-12 flex flex-col gap-2">
        <div className="text-label font-semibold uppercase text-muted">Cảnh báo hôm nay</div>
        {!d.alerts.length ? <InfoBox tone="info">Không có cảnh báo.</InfoBox> : null}
        {d.alerts.map((a) => (
          <div key={a.id} className={a.type === 'order.reprint' ? 'rounded-btn border border-warn bg-warn-soft px-3 py-2 text-sm' : 'rounded-btn border border-danger bg-danger-soft px-3 py-2 text-sm'}>
            <b>{ALERT_LABEL[a.type] ?? a.type}</b> · {formatClock(Date.parse(a.at))}
            {a.order_code ? ` · HĐ #${a.order_code}` : ''}
            {a.amount != null ? ` · ${formatVnd(a.amount)}` : ''} · {a.staff ?? ''}
            {a.approver ? ` (duyệt: ${a.approver})` : ''}
            {a.reason ? <div className="text-muted">{a.reason}</div> : null}
          </div>
        ))}
      </div>
      <div className="col-span-12 text-label font-semibold uppercase text-muted">Tồn kho thành phẩm</div>
      {d.stock.map((p) => (
        <StockCard key={p.id} p={p} />
      ))}
    </div>
  );
}

// ================================================================ KPI chỉ Chủ (GET /reports/owner-kpis)
type Level = 'ok' | 'info' | 'warn' | 'bad';
interface OwnerKpis {
  date: string;
  revenue: number;
  orders: number;
  channels: Record<string, { orders: number; revenue: number }>;
  delivery_sources: Array<{ source: string; orders: number; revenue: number }>;
  funds: { cash: number; bank: number; app: number };
  hourly: Array<{ h: number; revenue: number; orders: number }>;
  top_items: Array<{ name: string; qty: number; revenue: number }>;
  approvals: { pending: number; owner: number };
  open_tables: Array<{ id: string; table: string; total: number; minutes: number }>;
  preorders: Array<{ code: string; name: string | null; pickup_at: string; status: string; total: number; deposit: number }>;
  shifts: Array<{ id: string; name: string; day: string; cashier: string | null; open: boolean; diff: number | null; hand_over: number | null; received: boolean; alert: 'cash_diff' | 'not_received' | null }>;
  shrink: { closed: boolean; pct: number | null; rows: Array<{ product: string; variance_g: number; pct: number; discard_g: number }> };
  profit: {
    net_est: number;
    gross: number;
    cogs_pct: number | null;
    day_cost: number;
    vs_yesterday: { revenue: number | null; profit: number | null; prev_revenue: number };
    vs_last_week: { revenue: number | null; profit: number | null; prev_revenue: number };
    estimated: string[];
  };
  health: { items: Array<{ key: string; label: string; level: Level; value: string }>; overall: Level; alerts: Array<{ level: 'bad' | 'warn'; title: string; count: number }> };
}
const CHANNEL: Record<string, string> = { counter: 'Tại quầy', dine_in: 'Ăn tại chỗ', table: 'Bàn', delivery: 'Giao hàng', preorder: 'Đặt trước' };
const LV: Record<Level, string> = { ok: 'border-accent bg-accent-soft', info: 'border-line bg-surface-2', warn: 'border-warn bg-warn-soft', bad: 'border-danger bg-danger-soft' };
const LV_TEXT: Record<Level, string> = { ok: 'OK', info: '—', warn: 'Cần xem', bad: 'Có vấn đề' };
const PRE_STATUS: Record<string, string> = { new: 'Chờ', ready: 'Đã chặt', completed: 'Đã lấy', void: 'Đã hủy', paid: 'Đã trả' };

function Delta({ v, label }: { v: number | null; label: string }) {
  if (v == null) return <span className="text-muted">{label}: —</span>;
  return (
    <span className={v >= 0 ? 'text-accent' : 'text-danger'}>
      {label}: {v > 0 ? '▲' : v < 0 ? '▼' : ''} {formatPermille(Math.abs(v))}
    </span>
  );
}

function OwnerPanel() {
  const q = useQuery({ queryKey: ['owner-kpis'], queryFn: () => api<OwnerKpis>('GET', '/reports/owner-kpis'), refetchInterval: 60_000 });
  const d = q.data;
  if (!d) return q.isLoading ? null : <div className="col-span-12"><InfoBox tone="warn">Không tải được KPI của Chủ</InfoBox></div>;
  const maxH = Math.max(1, ...d.hourly.map((x) => x.revenue));
  const hours = d.hourly.filter((x) => x.h >= 6 && x.h <= 22);
  const chMax = Math.max(1, ...Object.values(d.channels).map((x) => x.revenue));
  const fundTotal = Math.max(1, d.funds.cash + d.funds.bank + d.funds.app);
  return (
    <>
      <div className="col-span-12 flex flex-col gap-2">
        <div className="text-label font-semibold uppercase text-muted">Hôm nay quán có ổn không?</div>
        <div className="grid grid-cols-[repeat(auto-fill,minmax(160px,1fr))] gap-2">
          {d.health.items.map((h) => (
            <div key={h.key} className={clsx('rounded border p-3', LV[h.level])}>
              <div className="flex items-center justify-between">
                <b>{h.label}</b>
                <span className="text-xs font-semibold">{LV_TEXT[h.level]}</span>
              </div>
              <div className="text-sm">{h.value}</div>
            </div>
          ))}
        </div>
        {d.health.alerts.map((a) => (
          <div key={a.title} className={clsx('rounded-btn border px-3 py-2 text-sm', a.level === 'bad' ? 'border-danger bg-danger-soft' : 'border-warn bg-warn-soft')}>
            {a.level === 'bad' ? '🔴' : '🟡'} <b>{a.title}</b> · {a.count} — xem tab Gian lận
          </div>
        ))}
      </div>
      <KpiCard
        label="Lãi ròng ước tính"
        value={formatMoneyShort(d.profit.net_est)}
        sub={<><Delta v={d.profit.vs_yesterday.profit} label="vs hôm qua" /> · <Delta v={d.profit.vs_last_week.profit} label="tuần trước" /></>}
        tone={d.profit.net_est < 0 ? 'bad' : 'ok'}
      />
      <KpiCard label="Giá vốn %" value={d.profit.cogs_pct == null ? '—' : formatPermille(d.profit.cogs_pct)} sub={`Lãi gộp ${formatMoneyShort(d.profit.gross)}`} />
      <KpiCard label="Chi phí ngày" value={formatMoneyShort(d.profit.day_cost)} sub={d.profit.estimated.length ? 'Gồm chi phí cố định tạm phân bổ' : 'Giá vốn + chi phí + phí app'} />
      <KpiCard
        label="Doanh thu so sánh"
        value={formatMoneyShort(d.revenue)}
        sub={<><Delta v={d.profit.vs_yesterday.revenue} label="vs hôm qua" /> · <Delta v={d.profit.vs_last_week.revenue} label="tuần trước" /></>}
      />
      <div className="col-span-12 rounded border border-line bg-surface p-3 lg:col-span-8">
        <div className="mb-2 text-label font-semibold uppercase text-muted">Doanh thu theo giờ</div>
        <div className="flex h-32 items-end gap-1">
          {hours.map((x) => (
            <div key={x.h} className="flex flex-1 flex-col items-center justify-end gap-1" title={`${x.h}h: ${formatVnd(x.revenue)} · ${x.orders} đơn`}>
              <div className="w-full rounded-t bg-accent" style={{ height: `${x.revenue ? Math.max(2, (x.revenue / maxH) * 100) : 0}px` }} />
              <span className="text-[10px] text-muted">{x.h}</span>
            </div>
          ))}
        </div>
      </div>
      <div className="col-span-12 flex flex-col gap-2 rounded border border-line bg-surface p-3 lg:col-span-4">
        <div className="text-label font-semibold uppercase text-muted">Tiền mặt vs Ngân hàng</div>
        <div className="flex h-3 overflow-hidden rounded-full bg-surface-2">
          <div className="bg-accent" style={{ width: `${(d.funds.cash / fundTotal) * 100}%` }} />
          <div className="bg-info" style={{ width: `${(d.funds.bank / fundTotal) * 100}%` }} />
          <div className="bg-warn" style={{ width: `${(d.funds.app / fundTotal) * 100}%` }} />
        </div>
        <div className="text-sm"><span className="text-accent">■</span> Tiền mặt {formatVnd(d.funds.cash)}</div>
        <div className="text-sm"><span className="text-info">■</span> Ngân hàng (QR) {formatVnd(d.funds.bank)}</div>
        <div className="text-sm"><span className="text-warn">■</span> App {formatVnd(d.funds.app)}</div>
      </div>
      <div className="col-span-12 flex flex-col gap-2 rounded border border-line bg-surface p-3 md:col-span-6">
        <div className="text-label font-semibold uppercase text-muted">Doanh thu theo kênh</div>
        {!Object.keys(d.channels).length ? <div className="text-sm text-muted">Chưa có đơn</div> : null}
        {Object.entries(d.channels).map(([k, v]) => (
          <div key={k} className="flex flex-col gap-1">
            <div className="flex justify-between text-sm"><span>{CHANNEL[k] ?? k} · {v.orders} đơn</span><b>{formatVnd(v.revenue)}</b></div>
            <div className="h-2 overflow-hidden rounded-full bg-surface-2"><div className="h-full origin-left bg-accent" style={{ transform: `scaleX(${v.revenue / chMax})` }} /></div>
          </div>
        ))}
        {d.delivery_sources.length ? <div className="text-xs text-muted">{d.delivery_sources.map((x) => `${x.source}: ${x.orders} đơn · ${formatMoneyShort(x.revenue)}`).join(' · ')}</div> : null}
      </div>
      <div className="col-span-12 flex flex-col gap-1 rounded border border-line bg-surface p-3 md:col-span-6">
        <div className="text-label font-semibold uppercase text-muted">Món bán chạy</div>
        {!d.top_items.length ? <div className="text-sm text-muted">Chưa có</div> : null}
        {d.top_items.map((x, i) => (
          <div key={x.name} className="flex justify-between text-sm"><span>{i + 1}. {x.name} × {x.qty}</span><b>{formatMoneyShort(x.revenue)}</b></div>
        ))}
      </div>
      <KpiCard label="Chờ duyệt" value={d.approvals.pending} sub={d.approvals.owner ? `${d.approvals.owner} yêu cầu chờ Chủ` : 'Không có yêu cầu chờ Chủ'} tone={d.approvals.owner ? 'warn' : 'ok'} />
      <KpiCard
        label="Bàn đang mở"
        value={d.open_tables.length}
        sub={d.open_tables.length ? d.open_tables.map((t) => `${t.table} (${t.minutes}′)`).join(', ') : 'Không có'}
        tone={d.open_tables.some((t) => t.minutes > 90) ? 'warn' : undefined}
      />
      <KpiCard
        label="Hao hụt kho"
        value={d.shrink.pct == null ? (d.shrink.closed ? '0%' : 'Chưa chốt') : formatPermille(d.shrink.pct)}
        sub={d.shrink.rows.map((r) => `${r.product} ${formatPermille(r.pct)}`).join(' · ') || 'Lệch kho hiện sau khi chốt kho'}
        tone={d.shrink.pct == null ? undefined : d.shrink.pct > 100 ? 'bad' : d.shrink.pct > 50 ? 'warn' : 'ok'}
      />
      <KpiCard label="Đơn hẹn hôm nay" value={d.preorders.length} sub={d.preorders.filter((p) => p.status !== 'completed' && p.status !== 'void').length + ' đơn chưa lấy'} />
      {d.preorders.length ? (
        <div className="col-span-12 flex flex-col divide-y divide-line rounded border border-line bg-surface md:col-span-6">
          {d.preorders.map((p) => (
            <div key={p.code} className="flex items-center gap-2 px-3 py-2 text-sm">
              <b>{formatClock(Date.parse(p.pickup_at))}</b>
              <span className="flex-1">#{p.code} · {p.name ?? ''} · {formatVnd(p.total)}{p.deposit ? ` (cọc ${formatMoneyShort(p.deposit)})` : ''}</span>
              <Pill tone={p.status === 'completed' ? 'served' : p.status === 'void' ? 'danger' : p.status === 'ready' ? 'ready' : 'new'}>{PRE_STATUS[p.status] ?? p.status}</Pill>
            </div>
          ))}
        </div>
      ) : null}
      {d.shifts.length ? (
        <div className="col-span-12 flex flex-col divide-y divide-line rounded border border-line bg-surface md:col-span-6">
          <div className="px-3 py-2 text-label font-semibold uppercase text-muted">Ca / két</div>
          {d.shifts.map((s) => (
            <div key={s.id} className="flex items-center gap-2 px-3 py-2 text-sm">
              <span className="flex-1">{s.name} · {s.cashier ?? ''}{s.day !== d.date ? ` · ${s.day.slice(8, 10)}/${s.day.slice(5, 7)}` : ''}</span>
              {s.open ? <Pill tone="new">Đang mở</Pill> : null}
              {s.diff != null && !s.open ? <span className={s.diff < 0 ? 'text-danger' : s.diff > 0 ? 'text-warn' : 'text-accent'}>Lệch {formatVnd(s.diff)}</span> : null}
              {s.alert === 'not_received' ? <Pill tone="low">Chờ Chủ nhận {formatMoneyShort(s.hand_over ?? 0)}</Pill> : null}
              {s.alert === 'cash_diff' ? <Pill tone="danger">Lệch &gt; 20k</Pill> : null}
            </div>
          ))}
        </div>
      ) : null}
      <div className="col-span-12 border-t border-line" />
    </>
  );
}
