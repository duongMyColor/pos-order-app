/**
 * Khách hàng (ui/management-panel.md "Khách hàng", features/customer-loyalty.md "Báo cáo khách hàng").
 * Danh sách thành viên, tìm theo SĐT / tên, lịch sử mua, điểm hiện tại, Top VIP. SĐT luôn che (SEC-14).
 */
import { useQuery } from '@tanstack/react-query';
import clsx from 'clsx';
import { useEffect, useState } from 'react';
import { formatDateTime, formatPermille, formatVnd } from '@pos/shared';
import { Button, EmptyState, Input, Modal, Pill, Seg, Tabs } from '../../../design-system/components';
import { api } from '../../../shared/api';
import { Panel } from '../sections/Panel';
import { StatCard, Tbl, Td, Th } from '../sections/config/table';
import { Section } from './form';
import { KpiCard } from './ui';

interface Cust {
  id: string;
  phone: string;
  name: string | null;
  birthday: string | null;
  available_points: number;
  total_points: number;
  used_points: number;
  visits: number;
  spent: number;
  last_visit: string | null;
  created_at: string;
}
interface Report {
  from: string;
  to: string;
  days: number;
  orders: number;
  orders_with_phone: number;
  loyalty_rate: number;
  buyers: number;
  returning: number;
  return_rate: number;
  new_members: number;
  points_redeemed: number;
  redeem_count: number;
  redeem_value: number;
  top_vip: Cust[];
  inactive_30d: Cust[];
  birthdays_this_month: Cust[];
}

/** Thẻ "Khách hàng & tích điểm" (ui/management-panel.md › Cài đặt mục 5). */
export default function Customers() {
  const [tab, setTab] = useState<'list' | 'report'>('list');
  const [open, setOpen] = useState<Cust | null>(null);
  return (
    <Panel
      title="Khách hàng & tích điểm"
      action={<Seg value={tab} onChange={setTab} options={[{ value: 'list', label: 'Thành viên' }, { value: 'report', label: 'Báo cáo & VIP' }]} />}
    >
      <Stats />
      {tab === 'list' ? <List onOpen={setOpen} /> : <ReportView onOpen={setOpen} />}
      {open ? <History cust={open} onClose={() => setOpen(null)} /> : null}
    </Panel>
  );
}

/** 4 thẻ số như prototype: Thành viên · TB lần mua · Điểm đã tích · Điểm đã dùng. */
function Stats() {
  const q = useQuery({ queryKey: ['customers-stats'], queryFn: () => api<{ members: number; avg_visits: number; points_earned: number; points_used: number }>('GET', '/customers/stats') });
  const d = q.data;
  const num = (v: number | undefined) => (v == null ? '…' : v.toLocaleString('vi-VN'));
  return (
    <div className="grid grid-cols-[repeat(auto-fill,minmax(130px,1fr))] gap-2.5">
      <StatCard value={num(d?.members)} label="Thành viên" />
      <StatCard value={d ? d.avg_visits.toLocaleString('vi-VN', { maximumFractionDigits: 1 }) : '…'} label="TB lần mua" />
      <StatCard value={num(d?.points_earned)} label="Điểm đã tích" />
      <StatCard value={num(d?.points_used)} label="Điểm đã dùng" />
    </div>
  );
}

function CustRow({ c, onOpen, rank }: { c: Cust; onOpen: (c: Cust) => void; rank?: number }) {
  return (
    <button type="button" onClick={() => onOpen(c)} className="flex w-full items-center gap-3 px-3 py-2.5 text-left hover:bg-surface-2">
      {rank ? <span className="w-6 text-center font-display font-bold text-muted">{rank}</span> : null}
      <div className="min-w-0 flex-1">
        <div className="font-semibold">
          {c.name || 'Khách'} <span className="font-normal text-muted">· {c.phone}</span>
        </div>
        <div className="text-sm text-muted">
          {c.visits} lần · {formatVnd(c.spent)}
          {c.last_visit ? ` · mua gần nhất ${formatDateTime(Date.parse(c.last_visit))}` : ''}
        </div>
      </div>
      <div className="text-right">
        <div className="font-display font-bold text-accent">{c.available_points}</div>
        <div className="text-xs text-muted">điểm</div>
      </div>
    </button>
  );
}

const ago = (iso: string | null) => {
  if (!iso) return '—';
  const d = Math.floor((Date.now() - Date.parse(iso)) / 86_400_000);
  return d <= 0 ? 'Hôm nay' : `${d} ngày`;
};

function List({ onOpen }: { onOpen: (c: Cust) => void }) {
  const [text, setText] = useState('');
  const [query, setQuery] = useState('');
  const [offset, setOffset] = useState(0);
  useEffect(() => {
    const h = setTimeout(() => (setQuery(text.trim()), setOffset(0)), 300);
    return () => clearTimeout(h);
  }, [text]);
  const q = useQuery({
    queryKey: ['customers-search', query, offset],
    queryFn: () => api<{ items: Cust[]; next_offset: number | null }>('GET', `/customers/search?q=${encodeURIComponent(query)}&offset=${offset}`),
  });
  return (
    <div className="flex flex-col gap-2">
      <Input type="search" placeholder="Tìm SĐT hoặc tên (không dấu được)" value={text} onChange={(e) => setText(e.target.value)} />
      {q.isLoading ? <EmptyState>Đang tải…</EmptyState> : null}
      {q.data && !q.data.items.length ? <EmptyState>Không tìm thấy khách</EmptyState> : null}
      {q.data?.items.length ? (
        <Tbl minWidth={600}>
          <thead>
            <tr>
              <Th>Khách</Th>
              <Th>SĐT</Th>
              <Th r>Điểm khả dụng</Th>
              <Th r>Lần mua</Th>
              <Th>Lần cuối</Th>
            </tr>
          </thead>
          <tbody>
            {q.data.items.map((c) => (
              <tr key={c.id} className="cursor-pointer hover:bg-surface-2" onClick={() => onOpen(c)}>
                <Td><b>{c.name || 'Khách'}</b></Td>
                <Td className="text-muted">{c.phone}</Td>
                <Td r>{c.available_points}</Td>
                <Td r>{c.visits}</Td>
                <Td className="text-muted">{ago(c.last_visit)}</Td>
              </tr>
            ))}
          </tbody>
        </Tbl>
      ) : null}
      {offset || q.data?.next_offset != null ? (
        <div className="flex justify-between">
          <Button size="sm" disabled={!offset} onClick={() => setOffset(Math.max(0, offset - 50))}>← Trước</Button>
          <Button size="sm" disabled={q.data?.next_offset == null} onClick={() => q.data?.next_offset != null && setOffset(q.data.next_offset)}>Sau →</Button>
        </div>
      ) : null}
    </div>
  );
}

function ReportView({ onOpen }: { onOpen: (c: Cust) => void }) {
  const [days, setDays] = useState<'7' | '30' | '90'>('30');
  const q = useQuery({ queryKey: ['customers-report', days], queryFn: () => api<Report>('GET', `/customers/report?days=${days}`) });
  const r = q.data;
  return (
    <div className="flex flex-col gap-4">
      <Seg value={days} onChange={setDays} options={[{ value: '7', label: '7 ngày' }, { value: '30', label: '30 ngày' }, { value: '90', label: '90 ngày' }]} />
      {q.isLoading ? <EmptyState>Đang tải…</EmptyState> : null}
      {r ? (
        <>
          <div className="grid grid-cols-12 gap-3.5">
            <KpiCard label="Tỷ lệ tích điểm" value={formatPermille(r.loyalty_rate)} sub={`${r.orders_with_phone}/${r.orders} đơn có SĐT · mục tiêu > 40%`} tone={r.loyalty_rate > 400 ? 'ok' : 'warn'} />
            <KpiCard label="Khách quay lại" value={formatPermille(r.return_rate)} sub={`${r.returning}/${r.buyers} khách mua ≥ 2 lần · mục tiêu > 25%`} tone={r.return_rate > 250 ? 'ok' : 'warn'} />
            <KpiCard label="Thành viên mới" value={r.new_members} sub={`${r.days} ngày`} />
            <KpiCard label="Điểm đã đổi" value={formatVnd(r.redeem_value)} sub={`${r.points_redeemed} điểm · ${r.redeem_count} lần`} />
          </div>
          <Section title="Top 10 khách VIP (chi nhiều nhất)">
            {!r.top_vip.length ? <EmptyState>Chưa có khách</EmptyState> : null}
            <div className="flex flex-col divide-y divide-line rounded border border-line bg-surface">
              {r.top_vip.map((c, i) => <CustRow key={c.id} c={c} rank={i + 1} onOpen={onOpen} />)}
            </div>
          </Section>
          {r.birthdays_this_month.length ? (
            <Section title={`Sinh nhật tháng này (${r.birthdays_this_month.length})`}>
              <div className="flex flex-col divide-y divide-line rounded border border-line bg-surface">
                {r.birthdays_this_month.map((c) => <CustRow key={c.id} c={c} onOpen={onOpen} />)}
              </div>
            </Section>
          ) : null}
          <Section title="30 ngày không mua — nên nhắc">
            {!r.inactive_30d.length ? <EmptyState>Không có</EmptyState> : null}
            <div className="flex flex-col divide-y divide-line rounded border border-line bg-surface">
              {r.inactive_30d.map((c) => <CustRow key={c.id} c={c} onOpen={onOpen} />)}
            </div>
          </Section>
        </>
      ) : null}
    </div>
  );
}

interface HistoryResp {
  customer: Cust;
  orders: Array<{ id: string; code: string; at: string; type: string; status: string; subtotal: number; discount: number; discount_label: string | null; points_used: number; points_discount: number; points_earned: number; total: number; items: string[] }>;
  points: Array<{ id: string; type: string; points: number; balance_after: number; order_code: string | null; at: string }>;
}
const POINT_LABEL: Record<string, string> = { earn: 'Tích', redeem: 'Đổi', expire: 'Hết hạn', bonus: 'Thưởng' };

function History({ cust, onClose }: { cust: Cust; onClose: () => void }) {
  const [tab, setTab] = useState<'orders' | 'points'>('orders');
  const q = useQuery({ queryKey: ['customer-history', cust.id], queryFn: () => api<HistoryResp>('GET', `/customers/${cust.id}/history`) });
  const c = q.data?.customer ?? cust;
  return (
    <Modal wide title={`${c.name || 'Khách'} · ${c.phone}`} onClose={onClose}>
      <div className="flex flex-col gap-3">
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
          <div>Điểm hiện có<br /><b className="text-accent">{c.available_points}</b></div>
          <div>Số lần mua<br /><b>{c.visits}</b></div>
          <div>Tổng chi<br /><b>{formatVnd(c.spent)}</b></div>
          <div>Sinh nhật<br /><b>{c.birthday ?? '—'}</b></div>
        </div>
        <Tabs value={tab} onChange={setTab} tabs={[{ value: 'orders', label: 'Lịch sử mua' }, { value: 'points', label: 'Lịch sử điểm' }]} />
        {q.isLoading ? <EmptyState>Đang tải…</EmptyState> : null}
        {tab === 'orders' && q.data ? (
          q.data.orders.length ? (
            <div className="flex flex-col divide-y divide-line">
              {q.data.orders.map((o) => (
                <div key={o.id} className={clsx('py-2', o.status === 'void' && 'text-muted line-through')}>
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-semibold">
                      #{o.code} <span className="font-normal text-muted">· {formatDateTime(Date.parse(o.at))}</span>
                      {o.status === 'void' ? <Pill tone="danger" className="ml-2">Đã hủy</Pill> : null}
                    </span>
                    <b>{formatVnd(o.total)}</b>
                  </div>
                  <div className="text-sm text-muted">{o.items.join(', ')}</div>
                  <div className="text-sm text-muted">
                    {o.discount ? `${o.discount_label ?? 'KM'} −${formatVnd(o.discount)} · ` : ''}
                    {o.points_used ? `Đổi ${o.points_used} điểm −${formatVnd(o.points_discount)} · ` : ''}
                    {o.points_earned ? `+${o.points_earned} điểm` : ''}
                  </div>
                </div>
              ))}
            </div>
          ) : (
            <EmptyState>Chưa có đơn</EmptyState>
          )
        ) : null}
        {tab === 'points' && q.data ? (
          q.data.points.length ? (
            <div className="flex flex-col divide-y divide-line">
              {q.data.points.map((p) => (
                <div key={p.id} className="flex items-center gap-3 py-2">
                  <span className="w-36 text-sm text-muted">{formatDateTime(Date.parse(p.at))}</span>
                  <span className="flex-1">
                    {POINT_LABEL[p.type] ?? p.type}
                    {p.order_code ? <span className="text-muted"> · #{p.order_code}</span> : null}
                  </span>
                  <b className={p.points >= 0 ? 'text-accent' : 'text-danger'}>{p.points >= 0 ? `+${p.points}` : p.points}</b>
                  <span className="w-16 text-right text-muted">= {p.balance_after}</span>
                </div>
              ))}
            </div>
          ) : (
            <EmptyState>Chưa có biến động điểm</EmptyState>
          )
        ) : null}
      </div>
    </Modal>
  );
}
