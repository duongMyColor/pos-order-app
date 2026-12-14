/**
 * Thịt sống (features/raw-meat.md, ui/management-panel.md v0.5 "Kho › Dòng thịt hôm nay › Thịt sống"):
 * dạng ma trận như Bảng lương — dải 4 số tóm tắt · Bảng thịt sống theo ngày (ngày × Mua vào / Vào lò /
 * Chết-hỏng / Phải còn / Đếm được / Lệch; bấm ô Mua vào xem & hủy phiếu; đếm tủ ở ô hôm nay) ·
 * Công nợ trại (Chủ — trại × ngày, [Đối chiếu & trả] mở hộp thoại).
 * API: EP-34 /raw-meat/* (quyền stock.raw; đối chiếu trại chỉ Chủ).
 */
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import clsx from 'clsx';
import { Fragment, useMemo, useState, type ReactNode } from 'react';
import { formatClock, formatVnd, uuidv7 } from '@pos/shared';
import { Button, EmptyState, Field, InfoBox, Input, Modal, Pill, Seg, toast } from '../../../design-system/components';
import { api, errorMessage } from '../../../shared/api';
import { Panel } from '../sections/Panel';
import { DayTh, daysBetween, dm, Foot, PeriodPicker, periodRange, Table, Td, Th, type MatrixPeriod } from '../sections/stock/table';
import { useManage } from '../session';
import { PhotoButton, PhotoField } from './PhotoField';
import { KpiCard } from './ui';

interface RawType {
  id: string;
  name: string;
  per_con: number;
}
export interface RawOverview {
  day: string;
  types: RawType[];
  today: Array<{ raw_id: string; name: string; bought: number; used: number; loss: number; opening: number; expected: number; counted: number | null; diff: number | null }>;
  suppliers: string[];
  debts: Array<{ supplier: string; amount: number; count: number }>;
  debt_total: number;
}
interface Buy {
  id: string;
  day: string;
  raw_id: string;
  raw_name: string;
  con: number;
  amount: number;
  supplier: string;
  payment: 'debt' | 'cash' | 'bank';
  paid: boolean;
  photo: string;
  staff_name: string | null;
  flag: { invoice_con: number; invoice_amount: number; pos_con: number; pos_amount: number } | null;
  farm_checked: boolean;
  void: boolean;
  void_reason: string | null;
  voided_name: string | null;
  created_at: string;
}
interface HistoryRow {
  day: string;
  raw_id: string;
  name: string;
  bought: number;
  used: number;
  loss: number;
  opening: number;
  expected: number;
  counted: number | null;
  diff: number | null;
  counted_by: string | null;
  counted_at: string | null;
  same_hands: boolean;
}
interface HistoryResp {
  items: HistoryRow[];
  alerts: Array<{ day: string; raw_id: string; staff_name: string | null }>;
}

const PAY_LABEL: Record<Buy['payment'], string> = { debt: 'Ghi nợ', cash: 'Tiền két', bank: 'Chuyển khoản' };
const digits = (v: string) => v.replace(/\D/g, '');
/** "Vịt sống" → "Vịt" cho ô tóm tắt. */
const short = (name: string) => name.replace(/\s*sống$/i, '');
/** Phiếu còn hủy được: chưa hủy, chưa đối chiếu trại, chưa trả nợ. */
const canVoid = (b: Buy) => !b.void && !b.farm_checked && !(b.payment === 'debt' && b.paid);

/** Tổng quan thịt sống hôm nay (dùng chung với "Dòng thịt hôm nay"). */
export const useRawOverview = (enabled = true) =>
  useQuery({ queryKey: ['raw'], queryFn: () => api<RawOverview>('GET', '/raw-meat'), refetchInterval: 60_000, enabled });

/** Modal nhập thịt sống / ghi chết-hỏng, mở từ bất kỳ thẻ nào. */
export function RawModal({ kind, d, onClose }: { kind: 'buy' | 'loss'; d: RawOverview; onClose: () => void }) {
  const qc = useQueryClient();
  const done = () => (onClose(), void qc.invalidateQueries({ queryKey: ['raw'] }));
  return kind === 'buy' ? <BuyForm types={d.types} suppliers={d.suppliers} onClose={onClose} onDone={done} /> : <LossForm types={d.types} onClose={onClose} onDone={done} />;
}

export default function RawMeat() {
  const owner = useManage((s) => s.session?.staff.base === 'owner');
  const q = useRawOverview();
  const [modal, setModal] = useState<'buy' | 'loss' | null>(null);
  const [period, setPeriod] = useState<MatrixPeriod>({ kind: 'days', n: 7 });
  if (q.isLoading) return <EmptyState>Đang tải…</EmptyState>;
  if (!q.data) return <EmptyState>{q.error ? errorMessage(q.error) : 'Không tải được thịt sống'}</EmptyState>;
  const d = q.data;
  const { from, to } = periodRange(period, d.day);
  return (
    <>
      <RawMatrix d={d} from={from} to={to} period={period} onPeriod={setPeriod} onModal={setModal} />
      {owner ? <FarmDebt from={from} to={to} today={d.day} /> : null}
      {modal ? <RawModal kind={modal} d={d} onClose={() => setModal(null)} /> : null}
    </>
  );
}

// ================================================================ Bảng thịt sống theo ngày

interface Cell {
  bought: number;
  used: number;
  loss: number;
  expected: number;
  counted: number | null;
  diff: number | null;
  counted_by: string | null;
  counted_at: string | null;
  /** Ngày không có phát sinh: "Phải còn" chỉ mang từ hôm trước. */
  idle: boolean;
}

/** Ô từng ngày của 1 loại; ngày không phát sinh mang "Phải còn" từ ngày trước (như rawHistory phía server). */
function buildCells(t: RawType, days: string[], rows: HistoryRow[], d: RawOverview): Map<string, Cell> {
  const mine = rows.filter((r) => r.raw_id === t.id);
  const byDay = new Map(mine.map((r) => [r.day, r]));
  const todayRow = d.today.find((x) => x.raw_id === t.id);
  // Mốc đầu kỳ: "Đầu ngày" của dòng sớm nhất trong kỳ (history trả mới → cũ); kỳ không phát sinh → tồn hôm nay.
  const first = [...mine].sort((a, b) => a.day.localeCompare(b.day))[0];
  let carry = first ? first.opening : todayRow?.opening ?? 0;
  const out = new Map<string, Cell>();
  for (const day of days) {
    const r = day === d.day && todayRow ? { ...todayRow, counted_by: byDay.get(day)?.counted_by ?? null, counted_at: byDay.get(day)?.counted_at ?? null } : byDay.get(day);
    if (r) {
      out.set(day, { bought: r.bought, used: r.used, loss: r.loss, expected: r.expected, counted: r.counted, diff: r.diff, counted_by: r.counted_by, counted_at: r.counted_at, idle: false });
      carry = r.counted ?? r.expected;
    } else {
      out.set(day, { bought: 0, used: 0, loss: 0, expected: carry, counted: null, diff: null, counted_by: null, counted_at: null, idle: true });
    }
  }
  return out;
}

function RawMatrix({ d, from, to, period, onPeriod, onModal }: { d: RawOverview; from: string; to: string; period: MatrixPeriod; onPeriod: (p: MatrixPeriod) => void; onModal: (k: 'buy' | 'loss') => void }) {
  const qc = useQueryClient();
  const hist = useQuery({ queryKey: ['raw', 'history', from, to], queryFn: () => api<HistoryResp>('GET', `/raw-meat/history?from=${from}&to=${to}`) });
  const buys = useQuery({ queryKey: ['raw', 'buys', from, to], queryFn: () => api<{ items: Buy[] }>('GET', `/raw-meat/purchases?from=${from}&to=${to}`) });
  const [vals, setVals] = useState<Record<string, string>>({});
  const [open, setOpen] = useState<{ day: string; raw: RawType } | null>(null);
  const days = useMemo(() => daysBetween(from, to), [from, to]);
  const hasToday = days.includes(d.day);

  const count = useMutation({
    mutationFn: () => {
      const rows = d.today.filter((r) => (vals[r.raw_id] ?? '') !== '').map((r) => ({ raw_id: r.raw_id, counted: Number(vals[r.raw_id]) }));
      return api<{ rows: Array<{ raw_id: string; diff: number }>; short: boolean }>('POST', '/raw-meat/counts', { rows }, { idempotencyKey: uuidv7() });
    },
    onSuccess: (r) => {
      toast(r.short ? 'Thiếu con — máy đã báo chủ, kiểm tra lại số nhập lò' : 'Đã lưu số đếm tủ', r.short ? 'danger' : 'default');
      setVals({});
      void qc.invalidateQueries({ queryKey: ['raw'] });
    },
    onError: (e) => toast(errorMessage(e), 'danger'),
  });

  const rows = hist.data?.items ?? [];
  const buyItems = buys.data?.items ?? [];
  const okBuys = buyItems.filter((b) => !b.void);
  const cells = new Map(d.types.map((t) => [t.id, buildCells(t, days, rows, d)]));
  const shortDays = new Set<string>();
  for (const m of cells.values()) for (const [day, c] of m) if (c.diff !== null && c.diff < 0) shortDays.add(day);
  const filled = d.today.some((r) => (vals[r.raw_id] ?? '') !== '');
  const alertsByDay = new Map<string, string[]>();
  for (const a of hist.data?.alerts ?? []) alertsByDay.set(a.day, [...(alertsByDay.get(a.day) ?? []), `${d.types.find((t) => t.id === a.raw_id)?.name ?? a.raw_id}: ${a.staff_name ?? ''}`]);
  const buysOf = (day: string, raw: string) => buyItems.filter((b) => b.day === day && b.raw_id === raw);

  return (
    <>
      <div className="grid grid-cols-12 gap-3">
        <KpiCard
          label="Trong tủ lúc này"
          value={d.today.map((t) => `${short(t.name)} ${t.counted ?? t.expected}`).join(' · ') || '—'}
          sub={d.today.every((t) => t.counted !== null) ? 'Đã đếm tủ hôm nay' : 'Số máy tính — tối đếm tủ để xác nhận'}
        />
        <KpiCard label="Mua trong kỳ" value={`${okBuys.reduce((n, b) => n + b.con, 0)} con`} sub={`${formatVnd(okBuys.reduce((n, b) => n + b.amount, 0))} · ${okBuys.length} phiếu`} />
        <KpiCard label="Đang nợ trại" value={formatVnd(d.debt_total)} tone={d.debt_total > 0 ? 'warn' : 'ok'} sub={d.debts.length ? d.debts.map((x) => `${x.supplier} ${x.count} phiếu`).join(' · ') : 'Không nợ'} />
        <KpiCard
          label="Ngày thiếu con"
          value={shortDays.size ? `${shortDays.size} ngày` : 'Không có'}
          tone={shortDays.size ? 'bad' : 'ok'}
          sub={shortDays.size ? [...shortDays].sort().map(dm).join(', ') : 'Đếm tủ khớp với sổ'}
        />
      </div>
      <Panel
        title="Bảng thịt sống theo ngày"
        why={[
          'Đối chiếu vịt, gà sống mua vào với số đã đưa vào lò, để biết con nào “biến mất”.',
          'Sáng mua 10 con vịt, cả ngày nhập lò 9 con → tủ phải còn 1 con. Tối đếm tủ không còn con nào → ô Lệch đỏ −1.',
        ]}
        note="Mua vào − Vào lò − Chết/hỏng = Phải còn trong tủ. Cuối ngày đếm tủ: thiếu con là có con bị bán ngoài máy hoặc khai nhập lò thiếu. Bấm số ở dòng Mua vào để xem phiếu."
        action={
          <div className="flex flex-wrap items-center gap-2">
            <PeriodPicker value={period} onChange={onPeriod} today={d.day} />
            <Button variant="primary" onClick={() => onModal('buy')}>+ Nhập thịt sống</Button>
            <Button onClick={() => onModal('loss')}>Ghi chết / hỏng</Button>
          </div>
        }
      >
        {!d.types.length ? (
          <EmptyState>Chưa có loại thịt sống (cần thành phẩm gia cầm có số gram/con).</EmptyState>
        ) : !hist.data ? (
          <EmptyState>{hist.error ? errorMessage(hist.error) : 'Đang tải…'}</EmptyState>
        ) : (
          <>
            <Table min={180 + days.length * 64 + 70}>
              <thead>
                <tr>
                  <Th sticky className="min-w-[150px]">Thịt sống</Th>
                  {days.map((day) => (
                    <DayTh
                      key={day}
                      day={day}
                      today={d.day}
                      extra={alertsByDay.has(day) ? <span title={`1 người làm cả 2 đầu (mua + nhập lò): ${alertsByDay.get(day)!.join(', ')}`} className="mt-0.5 rounded-full bg-danger px-1.5 text-[10px] font-bold normal-case text-white">2 đầu</span> : null}
                    />
                  ))}
                  <Th r>Cộng</Th>
                </tr>
              </thead>
              <tbody>
                {d.types.map((t) => {
                  const m = cells.get(t.id)!;
                  const list = days.map((day) => m.get(day)!);
                  const sum = (k: 'bought' | 'used' | 'loss') => list.reduce((n, c) => n + c[k], 0);
                  const sumDiff = list.reduce((n, c) => n + (c.diff ?? 0), 0);
                  const line = (label: ReactNode, render: (c: Cell, day: string) => ReactNode, total: ReactNode, opts: { strong?: boolean; tint?: (c: Cell) => string | false } = {}) => (
                    <tr>
                      <Td sticky className={clsx('whitespace-nowrap pl-4 text-sm', opts.strong ? 'font-semibold' : 'text-muted')}>{label}</Td>
                      {days.map((day) => {
                        const c = m.get(day)!;
                        return (
                          <Td key={day} r className={clsx('!px-1 text-center tabular-nums', day === d.day && 'bg-surface-2', opts.tint?.(c))}>
                            {render(c, day)}
                          </Td>
                        );
                      })}
                      <Td r className="font-semibold tabular-nums">{total}</Td>
                    </tr>
                  );
                  return (
                    <Fragment key={t.id}>
                      <tr>
                        <Td sticky className="!bg-surface-2 font-bold">{t.name}</Td>
                        <Td colSpan={days.length + 1} className="!bg-surface-2" />
                      </tr>
                      {line(
                        'Mua vào',
                        (c, day) => {
                          if (!c.bought) return <span className="text-muted">·</span>;
                          const bs = buysOf(day, t.id).filter((b) => !b.void);
                          const flag = bs.some((b) => b.flag);
                          const cash = bs.some((b) => b.payment === 'cash');
                          return (
                            <button
                              type="button"
                              className="font-semibold text-info underline decoration-dotted underline-offset-2 hover:decoration-solid"
                              title="Xem phiếu mua ngày này"
                              onClick={() => setOpen({ day, raw: t })}
                            >
                              {c.bought}
                              {cash ? <sup className="text-warn">•</sup> : null}
                              {flag ? <sup className="text-danger">⚠</sup> : null}
                            </button>
                          );
                        },
                        sum('bought'),
                        { strong: true },
                      )}
                      {line('Vào lò', (c) => (c.used ? c.used : <span className="text-muted">·</span>), sum('used'))}
                      {line('Chết / hỏng', (c) => (c.loss ? <span className="text-warn">{c.loss}</span> : ''), sum('loss') || '')}
                      {line('Phải còn', (c) => <span className={clsx(c.idle && 'text-muted')}>{c.expected}</span>, '', { strong: true })}
                      {line(
                        'Đếm được',
                        (c, day) => {
                          if (day === d.day && hasToday) {
                            return (
                              <Input
                                num
                                inputMode="numeric"
                                className="mx-auto !min-h-[32px] !w-[56px] text-center"
                                aria-label={`Đếm tủ hôm nay ${t.name}`}
                                placeholder={c.counted !== null ? String(c.counted) : 'đếm'}
                                value={vals[t.id] ?? ''}
                                onChange={(e) => setVals({ ...vals, [t.id]: digits(e.target.value) })}
                              />
                            );
                          }
                          return c.counted === null ? '' : <span title={c.counted_by ? `${c.counted_by}${c.counted_at ? ` · ${formatClock(Date.parse(c.counted_at))}` : ''}` : undefined}>{c.counted}</span>;
                        },
                        '',
                      )}
                      {line(
                        'Lệch',
                        (c, day) => {
                          const v = day === d.day && (vals[t.id] ?? '') !== '' ? Number(vals[t.id]) - c.expected : c.diff;
                          if (v === null) return '';
                          return <span className={clsx('font-bold', v < 0 ? 'text-danger' : v > 0 ? 'text-warn' : 'text-accent')}>{v > 0 ? `+${v}` : v === 0 ? '✓' : v}</span>;
                        },
                        sumDiff ? <span className={sumDiff < 0 ? 'text-danger' : 'text-warn'}>{sumDiff > 0 ? `+${sumDiff}` : sumDiff}</span> : '',
                        { strong: true, tint: (c) => c.diff !== null && c.diff < 0 && '!bg-danger-soft' },
                      )}
                    </Fragment>
                  );
                })}
              </tbody>
            </Table>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted">
                <span><b className="text-warn">•</b> có phiếu trả tiền két</span>
                <span><b className="text-danger">⚠</b> lệch hóa đơn trại</span>
                <span><b className="text-accent">✓</b> đếm khớp</span>
                <span className="rounded bg-danger-soft px-1 text-danger">ô đỏ</span> thiếu con
                <span><b className="text-danger">2 đầu</b> 1 người vừa mua vừa nhập lò</span>
              </div>
              {hasToday ? (
                <Button variant="primary" disabled={!filled || count.isPending} onClick={() => count.mutate()}>
                  Lưu số đếm tủ
                </Button>
              ) : null}
            </div>
            <Foot>Dòng “Vào lò” tự cộng mỗi lần bấm Nhập lò (theo số con), không ai sửa tay được. Quản lý ghi phiếu mua, NV quay bấm Nhập lò — hai người khác nhau thì tối đếm tủ mới có ý nghĩa.</Foot>
          </>
        )}
      </Panel>
      {open ? <DayBuys day={open.day} raw={open.raw} items={buysOf(open.day, open.raw.id)} onClose={() => setOpen(null)} /> : null}
    </>
  );
}

/** Các phiếu mua 1 ngày của 1 loại — mở khi bấm ô "Mua vào". */
function DayBuys({ day, raw, items, onClose }: { day: string; raw: RawType; items: Buy[]; onClose: () => void }) {
  const qc = useQueryClient();
  const [voiding, setVoiding] = useState<Buy | null>(null);
  const ok = items.filter((b) => !b.void);
  return (
    <>
      <Modal wide title={`${raw.name} · ${dm(day)}`} onClose={onClose}>
        {!items.length ? (
          <EmptyState>Không có phiếu</EmptyState>
        ) : (
          <div className="flex flex-col divide-y divide-line">
            {items.map((b) => (
              <div key={b.id} className={clsx('flex flex-col gap-1 py-2.5', b.void && 'text-muted')}>
                <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                  <span className="w-12 tabular-nums text-muted">{formatClock(Date.parse(b.created_at))}</span>
                  <b className={clsx('min-w-[140px] flex-1', b.void && 'line-through')}>{b.supplier}</b>
                  <span className={clsx('font-bold tabular-nums', b.void && 'line-through')}>{b.con} con</span>
                  <span className={clsx('w-28 text-right tabular-nums', b.void && 'line-through')}>{formatVnd(b.amount)}</span>
                  <PhotoButton photoKey={b.photo} title="Ảnh phiếu giao" />
                  {canVoid(b) ? (
                    <Button size="sm" variant="danger" onClick={() => setVoiding(b)}>Hủy phiếu</Button>
                  ) : null}
                </div>
                <div className="flex flex-wrap items-center gap-1.5 pl-[60px] text-sm text-muted">
                  <span>{b.staff_name}</span>·
                  {b.void ? (
                    <Pill tone="stock">Đã hủy{b.voided_name ? ` · ${b.voided_name}` : ''}</Pill>
                  ) : b.payment === 'debt' ? (
                    <Pill tone={b.paid ? 'ready' : 'low'}>{b.paid ? 'Ghi nợ · đã trả' : 'Ghi nợ · chưa trả'}</Pill>
                  ) : (
                    <Pill tone="ready">{PAY_LABEL[b.payment]}</Pill>
                  )}
                  {b.farm_checked ? <Pill tone="new">Đã đối chiếu trại</Pill> : null}
                  {b.flag ? <Pill tone="danger">Lệch HĐ trại: trại {b.flag.invoice_con} con / máy {b.flag.pos_con} con</Pill> : null}
                </div>
                {b.void && b.void_reason ? <div className="pl-[60px] text-sm">Lý do hủy: {b.void_reason}</div> : null}
              </div>
            ))}
            <div className="flex justify-between pt-2.5 font-bold">
              <span>Cộng</span>
              <span>
                {ok.reduce((n, b) => n + b.con, 0)} con · {formatVnd(ok.reduce((n, b) => n + b.amount, 0))}
              </span>
            </div>
          </div>
        )}
      </Modal>
      {voiding ? (
        <VoidModal
          title={`Hủy phiếu ${voiding.raw_name} ${voiding.con} con`}
          note={voiding.payment !== 'debt' ? 'Khoản chi máy đã ghi Sổ chi sẽ tự gỡ.' : undefined}
          onClose={() => setVoiding(null)}
          submit={(reason) => api('POST', `/raw-meat/purchases/${voiding.id}/void`, { reason })}
          onDone={() => {
            setVoiding(null);
            void qc.invalidateQueries({ queryKey: ['raw'] });
          }}
        />
      ) : null}
    </>
  );
}

// ================================================================ Công nợ trại (Chủ)

/** Ma trận trại × ngày của các phiếu chưa đối chiếu; [Đối chiếu & trả] mở hộp thoại (raw-meat.md). */
function FarmDebt({ from, to, today }: { from: string; to: string; today: string }) {
  const q = useQuery({ queryKey: ['raw', 'farm'], queryFn: () => api<{ items: Buy[] }>('GET', '/raw-meat/purchases?unchecked=1') });
  const [open, setOpen] = useState<string | null>(null);
  const days = useMemo(() => daysBetween(from, to), [from, to]);
  const groups = useMemo(() => {
    const m = new Map<string, Buy[]>();
    for (const b of (q.data?.items ?? []).slice().sort((a, b) => a.created_at.localeCompare(b.created_at))) m.set(b.supplier, [...(m.get(b.supplier) ?? []), b]);
    return [...m.entries()];
  }, [q.data]);
  const hasOlder = groups.some(([, items]) => items.some((b) => b.day < from));
  const openItems = open ? groups.find(([s]) => s === open)?.[1] ?? [] : [];
  return (
    <Panel
      title="Công nợ trại"
      why={[
        'Khi trả tiền cho trại, so tổng số con và số tiền quản lý đã ghi với hóa đơn của trại. Chủ không cần có mặt lúc nhận hàng mà vẫn biết số mua vào có đúng không.',
        'Tuần này quản lý ghi Trại vịt Hưng 22 con. Hóa đơn trại tính 23 con → có 1 con nhận về mà không ghi vào máy. Xem ảnh phiếu giao, hỏi quản lý trước khi trả.',
      ]}
      note="Số con các phiếu chưa đối chiếu với hóa đơn trại, theo ngày. Bấm Đối chiếu & trả, gõ số con + số tiền trên hóa đơn trại: khớp thì trả, lệch thì máy báo đỏ."
    >
      {!q.data ? (
        <EmptyState>{q.error ? errorMessage(q.error) : 'Đang tải…'}</EmptyState>
      ) : !groups.length ? (
        <EmptyState>Không còn phiếu chưa đối chiếu</EmptyState>
      ) : (
        <Table min={220 + days.length * 56 + (hasOlder ? 70 : 0) + 280}>
          <thead>
            <tr>
              <Th sticky className="min-w-[170px]">Trại</Th>
              {hasOlder ? <Th r>Trước {dm(from)}</Th> : null}
              {days.map((day) => (
                <DayTh key={day} day={day} today={today} />
              ))}
              <Th r>Chưa đối chiếu</Th>
              <Th r>Đang nợ</Th>
              <Th />
            </tr>
          </thead>
          <tbody>
            {groups.map(([supplier, items]) => {
              const cell = (list: Buy[]) => {
                if (!list.length) return <span className="text-muted">·</span>;
                const n = list.reduce((x, b) => x + b.con, 0);
                return (
                  <span className={clsx('font-semibold', list.some((b) => b.flag) && 'text-danger')} title={list.map((b) => `${b.raw_name} ${b.con} con · ${formatVnd(b.amount)} · ${PAY_LABEL[b.payment]}`).join('\n')}>
                    {n}
                    {list.some((b) => b.flag) ? <sup>⚠</sup> : null}
                  </span>
                );
              };
              const debt = items.filter((b) => b.payment === 'debt' && !b.paid).reduce((n, b) => n + b.amount, 0);
              const flagged = items.some((b) => b.flag);
              return (
                <tr key={supplier} className={clsx(flagged && 'bg-danger-soft')}>
                  <Td sticky className={clsx('font-semibold', flagged && '!bg-danger-soft')}>
                    {supplier}
                    {flagged ? <div className="text-xs font-normal text-danger">Có phiếu lệch hóa đơn trại</div> : null}
                  </Td>
                  {hasOlder ? <Td r className="tabular-nums">{cell(items.filter((b) => b.day < from))}</Td> : null}
                  {days.map((day) => (
                    <Td key={day} r className={clsx('!px-1 text-center tabular-nums', day === today && 'bg-surface-2')}>
                      {cell(items.filter((b) => b.day === day))}
                    </Td>
                  ))}
                  <Td r className="whitespace-nowrap tabular-nums">
                    {items.reduce((n, b) => n + b.con, 0)} con · {items.length} phiếu
                  </Td>
                  <Td r className={clsx('whitespace-nowrap font-bold tabular-nums', debt > 0 && 'text-danger')}>{debt ? formatVnd(debt) : '—'}</Td>
                  <Td r>
                    <Button size="sm" variant="primary" onClick={() => setOpen(supplier)}>Đối chiếu &amp; trả</Button>
                  </Td>
                </tr>
              );
            })}
          </tbody>
        </Table>
      )}
      {open ? (
        <Modal wide title={`Đối chiếu & trả · ${open}`} onClose={() => setOpen(null)}>
          {openItems.length ? <FarmBlock key={open} supplier={open} items={openItems} /> : <InfoBox tone="info">Đã đối chiếu xong các phiếu của {open}.</InfoBox>}
        </Modal>
      ) : null}
    </Panel>
  );
}

export function VoidModal({ title, note, onClose, submit, onDone }: { title: string; note?: string; onClose: () => void; submit: (reason: string) => Promise<unknown>; onDone: () => void }) {
  const [reason, setReason] = useState('');
  const m = useMutation({
    mutationFn: () => submit(reason.trim()),
    onSuccess: () => {
      toast('Đã hủy phiếu');
      onDone();
    },
    onError: (e) => toast(errorMessage(e), 'danger'),
  });
  return (
    <Modal
      title={title}
      onClose={onClose}
      footer={
        <Button variant="danger" size="lg" block disabled={!reason.trim() || m.isPending} onClick={() => m.mutate()}>
          Xác nhận hủy
        </Button>
      }
    >
      <div className="flex flex-col gap-3">
        <Field label="Lý do hủy (bắt buộc)">
          <Input autoFocus value={reason} maxLength={200} onChange={(e) => setReason(e.target.value)} placeholder="VD: Gõ sai số con" />
        </Field>
        {note ? <InfoBox tone="warn">{note}</InfoBox> : null}
        <div className="text-sm text-muted">Không sửa trực tiếp: hủy phiếu rồi tạo phiếu mới.</div>
      </div>
    </Modal>
  );
}

export function BuyForm({ types, suppliers, onClose, onDone }: { types: RawType[]; suppliers: string[]; onClose: () => void; onDone: () => void }) {
  const [rawId, setRawId] = useState(types[0]?.id ?? '');
  const [con, setCon] = useState('');
  const [amount, setAmount] = useState('');
  const [supplier, setSupplier] = useState(suppliers[0] ?? '');
  const [payment, setPayment] = useState<Buy['payment']>('debt');
  const [photo, setPhoto] = useState<string | null>(null);
  const m = useMutation({
    mutationFn: () => {
      const id = uuidv7();
      return api<{ same_hands: boolean; message: string }>('POST', '/raw-meat/purchases', { id, raw_id: rawId, con: Number(con), amount: Number(amount), supplier: supplier.trim(), payment, photo }, { idempotencyKey: id });
    },
    onSuccess: (r) => {
      toast(r.message, r.same_hands ? 'danger' : 'default');
      onDone();
    },
    onError: (e) => toast(errorMessage(e), 'danger'),
  });
  const valid = !!rawId && Number(con) > 0 && Number(amount) > 0 && supplier.trim().length > 0 && !!photo;
  return (
    <Modal
      title="Nhập thịt sống"
      onClose={onClose}
      footer={
        <Button variant="primary" size="lg" block disabled={!valid || m.isPending} onClick={() => m.mutate()}>
          Lưu phiếu mua
        </Button>
      }
    >
      <div className="flex flex-col gap-3">
        {!types.length ? <InfoBox tone="warn">Chưa có loại thịt sống (cần thành phẩm gia cầm có số gram/con).</InfoBox> : null}
        <Field label="Loại">
          <Seg value={rawId} onChange={setRawId} options={types.map((t) => ({ value: t.id, label: t.name }))} />
        </Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Số con">
            <Input num inputMode="numeric" value={con} onChange={(e) => setCon(digits(e.target.value))} />
          </Field>
          <Field label="Tiền (₫)" hint={Number(amount) > 0 ? formatVnd(Number(amount)) : undefined}>
            <Input num inputMode="numeric" value={amount} onChange={(e) => setAmount(digits(e.target.value))} />
          </Field>
        </div>
        <Field label="Nơi mua (nhà cung cấp)">
          <Input list="raw-suppliers" value={supplier} maxLength={100} onChange={(e) => setSupplier(e.target.value)} />
        </Field>
        <datalist id="raw-suppliers">
          {suppliers.map((x) => (
            <option key={x} value={x} />
          ))}
        </datalist>
        <Field label="Trả bằng">
          <Seg value={payment} onChange={setPayment} options={[{ value: 'debt', label: 'Ghi nợ, chủ trả' }, { value: 'bank', label: 'Chuyển khoản' }, { value: 'cash', label: 'Tiền két' }]} />
        </Field>
        {payment === 'cash' ? <InfoBox tone="warn">Trả tiền két → máy tự ghi Sổ chi. Không ghi thêm ở Sổ chi (bị trừ 2 lần).</InfoBox> : null}
        <Field label="Ảnh phiếu giao (bắt buộc, có chữ ký người giao)">
          <PhotoField value={photo} onChange={setPhoto} label="Chụp phiếu giao" />
        </Field>
      </div>
    </Modal>
  );
}

export function LossForm({ types, onClose, onDone }: { types: RawType[]; onClose: () => void; onDone: () => void }) {
  const [rawId, setRawId] = useState(types[0]?.id ?? '');
  const [con, setCon] = useState('');
  const [reason, setReason] = useState('');
  const [photo, setPhoto] = useState<string | null>(null);
  const m = useMutation({
    mutationFn: () => {
      const id = uuidv7();
      return api('POST', '/raw-meat/losses', { id, raw_id: rawId, con: Number(con), reason: reason.trim(), photo }, { idempotencyKey: id });
    },
    onSuccess: () => {
      toast('Đã ghi chết/hỏng, ảnh đã gửi chủ');
      onDone();
    },
    onError: (e) => toast(errorMessage(e), 'danger'),
  });
  const valid = !!rawId && Number(con) > 0 && reason.trim().length > 0 && !!photo;
  return (
    <Modal
      title="Ghi chết / hỏng"
      onClose={onClose}
      footer={
        <Button variant="primary" size="lg" block disabled={!valid || m.isPending} onClick={() => m.mutate()}>
          Lưu
        </Button>
      }
    >
      <div className="flex flex-col gap-3">
        <Field label="Loại">
          <Seg value={rawId} onChange={setRawId} options={types.map((t) => ({ value: t.id, label: t.name }))} />
        </Field>
        <Field label="Số con">
          <Input num inputMode="numeric" value={con} onChange={(e) => setCon(digits(e.target.value))} />
        </Field>
        <Field label="Lý do (bắt buộc)">
          <Input value={reason} maxLength={200} onChange={(e) => setReason(e.target.value)} placeholder="VD: Chết khi vận chuyển" />
        </Field>
        <Field label="Ảnh gửi chủ (bắt buộc)">
          <PhotoField value={photo} onChange={setPhoto} />
        </Field>
      </div>
    </Modal>
  );
}


function FarmBlock({ supplier, items }: { supplier: string; items: Buy[] }) {
  const qc = useQueryClient();
  const [unselected, setUnselected] = useState<Set<string>>(new Set());
  const [invCon, setInvCon] = useState('');
  const [invAmount, setInvAmount] = useState('');
  const [method, setMethod] = useState<'bank' | 'cash'>('bank');
  const [res, setRes] = useState<{ matched: boolean; message: string; diff_con?: number; diff_amount?: number } | null>(null);
  const picked = items.filter((b) => !unselected.has(b.id));
  const sumCon = picked.reduce((n, b) => n + b.con, 0);
  const sumAmount = picked.reduce((n, b) => n + b.amount, 0);
  const byType = Object.entries(picked.reduce<Record<string, number>>((a, b) => ((a[b.raw_name] = (a[b.raw_name] ?? 0) + b.con), a), {}));
  const days = [...new Set(items.map((b) => dm(b.day)))];
  const m = useMutation({
    mutationFn: () => {
      const key = uuidv7();
      return api<{ matched: boolean; message: string; diff_con?: number; diff_amount?: number }>(
        'POST',
        '/raw-meat/farm-reconcile',
        { supplier, buy_ids: picked.map((b) => b.id), invoice_con: Number(invCon), invoice_amount: Number(invAmount), method },
        { idempotencyKey: key },
      );
    },
    onSuccess: (r) => {
      setRes(r);
      toast(r.message, r.matched ? 'default' : 'danger');
      if (r.matched) {
        setInvCon('');
        setInvAmount('');
        setUnselected(new Set());
      }
      void qc.invalidateQueries({ queryKey: ['raw'] });
    },
    onError: (e) => toast(errorMessage(e), 'danger'),
  });
  return (
    <div className="flex flex-col gap-2 rounded border border-line p-3">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <b>{supplier}</b>
        <span className="text-xs text-muted">{items.length} phiếu · {days.join(', ')}</span>
      </div>
      <Table min={640}>
        <thead>
          <tr>
            <Th className="w-8" />
            <Th>Ngày</Th>
            <Th>Loại</Th>
            <Th r>Số con</Th>
            <Th r>Tiền</Th>
            <Th>Người ghi</Th>
            <Th>Phiếu giao</Th>
          </tr>
        </thead>
        <tbody>
          {items.map((b) => (
            <tr key={b.id} className={clsx(b.flag && 'bg-danger-soft', unselected.has(b.id) && 'text-muted')}>
              <Td>
                <input
                  type="checkbox"
                  aria-label="Tính phiếu này"
                  className="h-4 w-4 accent-[var(--accent)]"
                  checked={!unselected.has(b.id)}
                  onChange={(e) => {
                    const n = new Set(unselected);
                    if (e.target.checked) n.delete(b.id);
                    else n.add(b.id);
                    setUnselected(n);
                    setRes(null);
                  }}
                />
              </Td>
              <Td className="whitespace-nowrap">{dm(b.day)} {formatClock(Date.parse(b.created_at))}</Td>
              <Td>{b.raw_name}</Td>
              <Td r>{b.con}</Td>
              <Td r className="whitespace-nowrap">{formatVnd(b.amount)}</Td>
              <Td>
                {b.staff_name}
                {b.payment !== 'debt' ? <span className="text-xs text-muted"> · {PAY_LABEL[b.payment]}</span> : null}
              </Td>
              <Td><PhotoButton photoKey={b.photo} title="Ảnh phiếu giao" /></Td>
            </tr>
          ))}
          <tr className="font-bold">
            <Td colSpan={3}>Máy ghi</Td>
            <Td r className="whitespace-nowrap">{sumCon} con</Td>
            <Td r className="whitespace-nowrap">{formatVnd(sumAmount)}</Td>
            <Td colSpan={2} className="text-xs font-normal text-muted">{byType.map(([n, c]) => `${n} ${c}`).join(' · ')}</Td>
          </tr>
        </tbody>
      </Table>
      <div className="grid grid-cols-[1fr_1fr_auto] items-end gap-2 max-[640px]:grid-cols-1">
        <Field label="Hóa đơn trại: số con">
          <Input inputMode="numeric" placeholder={String(sumCon)} value={invCon} onChange={(e) => (setInvCon(digits(e.target.value)), setRes(null))} />
        </Field>
        <Field label="Hóa đơn trại: số tiền" hint={Number(invAmount) > 0 ? formatVnd(Number(invAmount)) : undefined}>
          <Input inputMode="numeric" placeholder={String(sumAmount)} value={invAmount} onChange={(e) => (setInvAmount(digits(e.target.value)), setRes(null))} />
        </Field>
        <div className="flex flex-wrap items-center gap-2">
          <Seg className="flex-none" value={method} onChange={setMethod} options={[{ value: 'bank', label: 'Chuyển khoản' }, { value: 'cash', label: 'Tiền két' }]} />
          <Button variant="primary" disabled={!picked.length || invCon === '' || invAmount === '' || m.isPending} onClick={() => m.mutate()}>
            Đối chiếu &amp; trả
          </Button>
        </div>
      </div>
      {res && !res.matched ? (
        <InfoBox tone="danger">
          Lệch với hóa đơn trại{res.diff_con ? ` · số con ${res.diff_con > 0 ? '+' : ''}${res.diff_con}` : ''}
          {res.diff_amount ? ` · tiền ${res.diff_amount > 0 ? '+' : ''}${formatVnd(res.diff_amount)}` : ''} — chưa cho trả. Xem ảnh phiếu giao, hỏi quản lý.
        </InfoBox>
      ) : null}
      {res?.matched ? <InfoBox tone="info">{res.message}</InfoBox> : null}
    </div>
  );
}
