/**
 * Ca / Két (ui/management-panel.md › Tiền & Két mục 5–6, shift-cashier.md "Biên bản các ca", expense.md).
 * Mở ca: chỉ QL/Chủ (EP-40, cash.close). Chốt ca làm trên POS (tab "Ca của tôi").
 * Biên bản ca: Máy tính phải có · Đếm được (kèm NV đếm nếu khác) · Lệch · Nộp chủ / Chủ nhận ("Đã nhận" chỉ Chủ) · Lý do.
 * Sổ chi hôm nay: form ghi chi (cash.expense; chuyển khoản chỉ QL/Chủ, có người nhận) + bảng (xóa — cash.expDelete) + chi theo người ghi.
 */
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import clsx from 'clsx';
import { useState } from 'react';
import { businessDate, formatClock, formatDateTime, formatMoney, formatVnd, LIMITS, uuidv7 } from '@pos/shared';
import { Button, EmptyState, Field, InfoBox, Input, Modal, Pill, Seg, toast } from '../../../design-system/components';
import { api, errorMessage } from '../../../shared/api';
import { useHubEvent } from '../hub';
import { EXPENSE_CAT_LABEL, EXPENSE_CATS } from '../labels';
import { AuthPhoto, PhotoInput } from '../photoInline';
import { Panel } from '../sections/Panel';
import { withApproval } from '../../pos/Approve';
import { can, isManager, useManage } from '../session';

interface ShiftRow {
  id: string;
  name: string;
  business_date: string;
  cashier_id: string;
  opened_at: string;
  closed_at: string | null;
  staff_counted_cash?: number | null;
  expected_cash?: number | null;
  counted_cash?: number | null;
  diff?: number | null;
  hand_over?: number | null;
  keep_cash?: number | null;
  received?: boolean;
  received_at?: string | null;
  note?: string | null;
}

interface CashSummary {
  opening: number;
  cash_in: number;
  deposits: number;
  expenses: number;
  refunds: number;
  expected: number;
  open_tables: number;
  pending_expenses: number;
}

interface ExpenseRow {
  id: string;
  business_date: string;
  category: string;
  description: string;
  amount: number;
  source: 'cash' | 'bank';
  photo: string | null;
  recipient: string | null;
  staff_id: string;
  staff_name: string;
  status: 'done' | 'pending' | 'approved' | 'rejected';
  ref_type: string | null;
  shift_id: string | null;
  voided_at: string | null;
  void_reason: string | null;
  created_at: string;
  /** Máy gắn nhãn đỏ (EP-43): sát hạn mức / có thể chia nhỏ. */
  flags?: Array<'near_limit' | 'split'>;
}

const FLAG_LABEL = { near_limit: 'Sát hạn mức', split: 'Có thể chia nhỏ' } as const;

const useStaffNames = () =>
  useQuery({ queryKey: ['staff-login'], queryFn: () => api<{ items: Array<{ id: string; name: string; role_id: string; locked: boolean }> }>('GET', '/auth/staff') });

const WHY_CHOTCA: [string, string] = [
  'Cuối ca, so số tiền máy tính phải có trong két với số tiền đếm được thực tế.',
  'Đầu ca 1.000.000 + thu tiền mặt 2.320.000 + cọc 200.000 − chi từ két 100.000 = phải có 3.420.000₫. Đếm được 3.400.000₫ → thiếu 20.000₫, ghi lý do. Lệch quá mức cho phép thì máy báo chủ.',
];
const WHY_BIENBAN: [string, string] = [
  'Lịch sử từng ca: ai đứng quầy, két lệch bao nhiêu, lý do gì. Chủ chỉ cần xem bảng này.',
  'Linh thiếu 15.000–20.000₫ ba ca liền: mỗi lần ít, dưới mức cho phép, nhưng lặp lại → đếm két bất chợt giữa ca của Linh.',
];
const WHY_SOCHI: [string, string] = [
  'Mỗi lần lấy tiền két mua đồ phải ghi ở đây, để số “két phải có” trừ đúng.',
  'Lấy 80.000₫ mua 2 cây đá → ghi “2 cây đá, đại lý Ba · 80.000₫”, kẹp hóa đơn. Không ghi thì cuối ca két thiếu 80.000₫.',
];

/** Mức lệch két chấp nhận (Cài đặt › Hạn mức, stores.cash_diff_limit; mặc định LIMITS.CASH_DIFF_ALERT). */
export function useCashLimit(): number {
  const q = useQuery({ queryKey: ['catalog'], queryFn: () => api<{ store: { cash_diff_limit?: number } }>('GET', '/bootstrap'), staleTime: 60_000 });
  return q.data?.store?.cash_diff_limit ?? LIMITS.CASH_DIFF_ALERT;
}

const th = 'border-b border-line px-1.5 py-2 font-semibold';
const td = 'border-b border-line px-1.5 py-2';

function useCurrentShift() {
  const qc = useQueryClient();
  useHubEvent(['approval.resolved', 'approval.requested', 'order.paid', 'order.updated'], () => {
    void qc.invalidateQueries({ queryKey: ['shift-current'] });
    void qc.invalidateQueries({ queryKey: ['expenses'] });
  });
  return useQuery({ queryKey: ['shift-current'], queryFn: () => api<{ shift: ShiftRow | null; cash: CashSummary | null }>('GET', '/shifts/current'), refetchInterval: 30_000 });
}

/**
 * Thẻ ca hiện tại cho người điều hành ca: ca đang mở (két phải có) hoặc form Mở ca.
 * Chủ không cần thẻ này khi ca đang mở (prototype: Chủ chỉ xem Biên bản các ca, có dòng "két lúc này phải có").
 */
export function ShiftControl() {
  const isOwner = useManage((s) => s.session?.staff.base === 'owner');
  const cur = useCurrentShift();
  const staff = useStaffNames();
  const names = Object.fromEntries((staff.data?.items ?? []).map((x) => [x.id, x.name]));
  if (!cur.isSuccess) return null;
  const shift = cur.data.shift;
  if (!shift) {
    if (can('cash.close') !== 'yes') return <InfoBox tone="warn">Chưa có ca nào đang mở.</InfoBox>;
    return (
      <Panel title="Mở ca" why={WHY_CHOTCA}>
        <OpenShift />
      </Panel>
    );
  }
  if (isOwner) return null;
  return <CloseShift shift={shift} cash={cur.data.cash} cashierName={names[shift.cashier_id]} />;
}

const money = (v: string) => (v ? Number(v.replace(/\D/g, '')) : 0);

/**
 * "Chốt ca · đối soát két" ngay trong Tiền & Két cho QL (theo prototype): két phải có, tiền đếm thực tế, ghi chú,
 * để lại trong két (tiền đầu ca sau), nộp chủ → [Xác nhận chốt ca] (EP-41, như tab "Ca của tôi" trên POS).
 */
function CloseShift({ shift, cash, cashierName }: { shift: ShiftRow; cash: CashSummary | null; cashierName?: string }) {
  const qc = useQueryClient();
  const [counted, setCounted] = useState('');
  const [note, setNote] = useState('');
  const [keep, setKeep] = useState('');
  const canClose = can('cash.close') === 'yes';
  const countedV = money(counted);
  const diff = cash && counted ? countedV - cash.expected : null;
  const L = useCashLimit();
  const blockers = cash
    ? [
        cash.open_tables > 0 ? { t: `Còn ${cash.open_tables} bàn chưa thanh toán`, s: 'Phải thu tiền hết các bàn mới chốt ca được' } : null,
        cash.pending_expenses > 0 ? { t: `Còn ${cash.pending_expenses} phiếu chi chờ duyệt`, s: 'Duyệt hoặc từ chối phiếu chi trước khi chốt ca' } : null,
      ].filter((x): x is { t: string; s: string } => !!x)
    : [];
  const close = useMutation({
    mutationFn: () =>
      withApproval(`Chốt ca ${shift.name}`, (token) =>
        api('POST', `/shifts/${shift.id}/close`, { counted_cash: countedV, keep_cash: money(keep), note: note.trim() || undefined }, { idempotencyKey: uuidv7(), approverToken: token }),
      ),
    onSuccess: (r) => {
      if (r === null) return;
      toast('Đã chốt ca');
      void qc.invalidateQueries({ queryKey: ['shift-current'] });
      void qc.invalidateQueries({ queryKey: ['shifts'] });
    },
    onError: (e) => toast(errorMessage(e), 'danger'),
  });
  const row = 'flex justify-between gap-3 py-0.5';
  return (
    <Panel title={`Chốt ca · đối soát két · ${shift.name}${cashierName ? ` (${cashierName})` : ''}`} why={WHY_CHOTCA}>
      <span className="text-[12.5px] text-muted">
        {shift.staff_counted_cash != null ? (
          <>NV order đã gửi số đếm két: <b className="text-fg">{formatVnd(shift.staff_counted_cash)}</b>. Đếm lại rồi gõ số.</>
        ) : (
          'NV order chưa gửi số đếm két. Có thể đếm cùng nhau rồi gõ số.'
        )}
      </span>
      {blockers.map((b) => (
        <div key={b.t} className="flex items-center gap-3 rounded border border-warn bg-warn-soft px-3.5 py-2.5">
          <span className="min-w-[62px] text-[11px] font-bold uppercase tracking-wide text-warn">Cần xem</span>
          <div className="flex min-w-0 flex-1 flex-col gap-0.5">
            <b>{b.t}</b>
            <span className="text-[12.5px] text-muted">{b.s}</span>
          </div>
        </div>
      ))}
      {cash ? (
        <div className="flex flex-col">
          <div className={row}><span>Tiền đầu ca</span><span>{formatVnd(cash.opening)}</span></div>
          <div className={row}><span>+ Thu tiền mặt trong ca</span><span>{formatVnd(cash.cash_in)}</span></div>
          <div className={row}><span>+ Tiền cọc nhận (tiền mặt)</span><span>{formatVnd(cash.deposits)}</span></div>
          <div className={row}><span>− Chi từ két trong ca</span><span>−{formatVnd(cash.expenses)}</span></div>
          {cash.refunds ? <div className={row}><span>− Hoàn tiền mặt</span><span>−{formatVnd(cash.refunds)}</span></div> : null}
          <div className="mt-1 flex justify-between gap-3 border-t-2 border-fg pt-2 font-display text-lg font-bold">
            <span>Két phải có</span>
            <span>{formatVnd(cash.expected)}</span>
          </div>
        </div>
      ) : null}
      {canClose ? (
        <>
          <div className="grid grid-cols-2 gap-2 max-[520px]:grid-cols-1">
            <Field label="Tiền đếm thực tế">
              <Input inputMode="numeric" placeholder={cash ? `VD: ${cash.expected}` : ''} value={counted ? formatMoney(countedV) : ''} onChange={(e) => setCounted(e.target.value)} />
            </Field>
            <Field label={diff ? 'Lý do lệch (bắt buộc)' : 'Ghi chú'}>
              <Input placeholder="Lý do lệch" value={note} maxLength={200} onChange={(e) => setNote(e.target.value)} />
            </Field>
          </div>
          {diff == null ? (
            <span className="text-[12.5px] text-muted">Nhập số tiền đếm được để đối soát với máy</span>
          ) : (
            <span className={clsx('text-sm font-semibold', diff === 0 ? 'text-accent' : Math.abs(diff) <= L ? 'text-warn' : 'text-danger')}>
              {diff === 0 ? 'Khớp' : diff > 0 ? `Thừa ${formatVnd(diff)}` : `Thiếu ${formatVnd(-diff)}`}
              {Math.abs(diff) > L ? ` — lệch quá ${formatVnd(L)}, máy sẽ báo chủ` : ''}
            </span>
          )}
          <div className="grid grid-cols-2 items-end gap-2 max-[520px]:grid-cols-1">
            <Field label="Để lại trong két làm tiền đầu ca sau">
              <Input inputMode="numeric" value={keep ? formatMoney(money(keep)) : ''} onChange={(e) => setKeep(e.target.value)} />
            </Field>
            <div className="flex flex-col gap-0.5 pb-1">
              <span className="text-label font-semibold uppercase text-muted">Nộp chủ</span>
              {counted && keep ? (
                <b>{formatVnd(countedV - money(keep))}</b>
              ) : (
                <span className="text-[12.5px] text-muted">= tiền đếm được − tiền để lại. Chủ bấm <b>Đã nhận</b> ở Biên bản các ca.</span>
              )}
            </div>
          </div>
          <Button variant="primary" block disabled={close.isPending || !counted || !keep || blockers.length > 0 || (!!diff && !note.trim())} onClick={() => close.mutate()}>
            Xác nhận chốt ca
          </Button>
        </>
      ) : (
        <span className="text-xs text-muted">Chốt ca: dùng tab "Ca của tôi" trên máy POS.</span>
      )}
    </Panel>
  );
}

type Sev = 'danger' | 'warn' | 'ok';
const SEV_LABEL: Record<Sev, string> = { danger: 'Gấp', warn: 'Cần xem', ok: 'Ổn' };

/** Biên bản các ca (shift-cashier.md "Biên bản các ca"; prototype ownerShiftHTML). */
export function ShiftLog() {
  const qc = useQueryClient();
  const isOwner = useManage((s) => s.session?.staff.base === 'owner');
  const cur = useCurrentShift();
  const list = useQuery({ queryKey: ['shifts'], queryFn: () => api<{ items: ShiftRow[] }>('GET', '/shifts') });
  const staff = useStaffNames();
  const names = Object.fromEntries((staff.data?.items ?? []).map((x) => [x.id, x.name]));
  const received = useMutation({
    mutationFn: (id: string) => api('POST', `/shifts/${id}/received`),
    onSuccess: () => {
      toast('Đã xác nhận nhận tiền');
      void qc.invalidateQueries({ queryKey: ['shifts'] });
    },
    onError: (e) => toast(errorMessage(e), 'danger'),
  });
  const L = useCashLimit();
  const items = list.data?.items ?? [];
  const closed = items.filter((x) => x.closed_at && x.diff != null);
  // Mức lệch (shift-cashier.md "Mức lệch"): > L → báo chủ; 1 người thiếu nhiều ca liền → dấu hiệu.
  const bad = closed.filter((x) => Math.abs(x.diff!) > L).length;
  const shortBy: Record<string, number> = {};
  for (const x of closed) if (x.diff! < 0 && Math.abs(x.diff!) <= L) shortBy[x.cashier_id] = (shortBy[x.cashier_id] ?? 0) + 1;
  const repeat = Object.entries(shortBy).filter(([, n]) => n >= 2);
  const unrecv = items.filter((x) => x.closed_at && !x.received && (x.hand_over ?? 0) > 0);
  const alerts: Array<{ sev: Sev; title: string; sub?: string }> = [
    ...(bad ? [{ sev: 'danger' as Sev, title: `${bad} ca lệch quá ${formatVnd(L)}`, sub: 'Hỏi quản lý lý do, xem Sổ chi và nhật ký hủy của ca đó' }] : []),
    ...repeat.map(([id, n]) => ({ sev: 'warn' as Sev, title: `${names[id] ?? 'NV'} thiếu ${n} ca gần đây`, sub: 'Mỗi lần ít, dưới mức cho phép, nhưng lặp lại: theo dõi thêm, đếm két bất chợt' })),
    ...(unrecv.length
      ? [{ sev: 'warn' as Sev, title: `${unrecv.length} lần nộp tiền chưa xác nhận: ${formatVnd(unrecv.reduce((a, x) => a + (x.hand_over ?? 0), 0))}`, sub: 'Đếm tiền quản lý đưa, đúng thì Chủ bấm Đã nhận ở cột Nộp chủ' }]
      : []),
  ];
  if (!alerts.length) alerts.push({ sev: 'ok', title: 'Không có ca nào đáng lo' });
  const open = cur.data?.shift ? cur.data.cash : null;
  return (
    <Panel
      title="Biên bản các ca"
      why={WHY_BIENBAN}
      note={isOwner ? 'Chủ chỉ cần xem bảng này. Việc đếm két và bấm chốt ca là của quản lý và NV order tại quán.' : undefined}
    >
      {isOwner ? (
      <div className="flex flex-col gap-2">
        {alerts.map((a, i) => (
          <div
            key={i}
            className={clsx(
              'flex items-center gap-3 rounded border px-3.5 py-2.5',
              a.sev === 'danger' ? 'border-danger bg-danger-soft' : a.sev === 'warn' ? 'border-warn bg-warn-soft' : 'border-line bg-surface',
            )}
          >
            <span className={clsx('min-w-[62px] text-[11px] font-bold uppercase tracking-wide', a.sev === 'danger' ? 'text-danger' : a.sev === 'warn' ? 'text-warn' : 'text-accent')}>{SEV_LABEL[a.sev]}</span>
            <div className="flex min-w-0 flex-1 flex-col gap-0.5">
              <b>{a.title}</b>
              {a.sub ? <span className="text-[12.5px] text-muted">{a.sub}</span> : null}
            </div>
          </div>
        ))}
      </div>
      ) : null}
      {list.isLoading ? <EmptyState>Đang tải…</EmptyState> : null}
      {list.data ? (
        <div className="overflow-x-auto">
          <table className={clsx('w-full border-collapse text-left', isOwner ? 'min-w-[760px]' : 'min-w-[520px]')}>
            <thead>
              <tr className="text-label uppercase text-muted">
                <th className={th}>Ca</th>
                <th className={th}>NV order</th>
                <th className={clsx(th, 'text-right')}>{isOwner ? 'Máy tính phải có' : 'Phải có'}</th>
                <th className={clsx(th, 'text-right')}>Đếm được</th>
                <th className={clsx(th, 'text-right')}>Lệch</th>
                <th className={clsx(th, 'text-right')}>Nộp chủ</th>
                {isOwner ? <th className={th}>Lý do ghi lại</th> : null}
              </tr>
            </thead>
            <tbody>
              {!items.length ? (
                <tr>
                  <td colSpan={7} className={clsx(td, 'text-muted')}>Chưa có ca nào.</td>
                </tr>
              ) : null}
              {items.map((x) => {
                // So sánh NV đếm vs QL đếm → phát hiện gian lận (shift-cashier.md "Cột NV đếm").
                const nvDiff = x.staff_counted_cash != null && x.counted_cash != null ? x.staff_counted_cash - x.counted_cash : null;
                return (
                  <tr key={x.id}>
                    <td className={td}>
                      {x.name}
                      <div className="text-xs text-muted">{formatDateTime(Date.parse(x.opened_at))}</div>
                    </td>
                    <td className={clsx(td, 'font-semibold')}>{names[x.cashier_id] ?? '—'}</td>
                    <td className={clsx(td, 'text-right')}>{x.expected_cash != null ? formatVnd(x.expected_cash) : '—'}</td>
                    <td className={clsx(td, 'text-right')}>
                      {x.counted_cash != null ? formatVnd(x.counted_cash) : '—'}
                      {x.staff_counted_cash != null && (x.counted_cash == null || nvDiff) ? (
                        <div className={clsx('text-xs', nvDiff ? 'font-semibold text-warn' : 'text-muted')}>NV đếm {formatVnd(x.staff_counted_cash)}</div>
                      ) : null}
                    </td>
                    <td className={clsx(td, 'text-right font-bold', x.diff == null ? 'text-muted' : x.diff === 0 ? 'text-accent' : Math.abs(x.diff) <= L ? 'text-warn' : 'text-danger')}>
                      {x.diff == null ? (x.closed_at ? '—' : 'Đang mở') : x.diff === 0 ? 'Khớp' : `${x.diff > 0 ? '+' : '−'}${formatVnd(Math.abs(x.diff))}`}
                    </td>
                    <td className={clsx(td, 'text-right')}>
                      {x.hand_over != null ? <div>{formatVnd(x.hand_over)}</div> : '—'}
                      {!x.closed_at ? null : x.received ? (
                        <Pill tone="ready">Đã nhận{x.received_at ? ` ${formatClock(Date.parse(x.received_at))}` : ''}</Pill>
                      ) : isOwner ? (
                        <Button size="sm" variant="primary" className="mt-1" disabled={received.isPending} onClick={() => received.mutate(x.id)}>
                          Đã nhận
                        </Button>
                      ) : (
                        <Pill tone="low">Chưa xác nhận</Pill>
                      )}
                    </td>
                    {isOwner ? <td className={clsx(td, 'min-w-[160px] text-muted')}>{x.note ?? ''}</td> : null}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      ) : null}
      {!isOwner ? <span className="text-[12.5px] text-muted">Lệch quá {formatVnd(L)} sẽ báo chủ cửa hàng.</span> : null}
      {isOwner ? (
      <div className="flex flex-wrap gap-3.5 border-t border-line pt-2 text-sm">
        <span className="text-accent">Khớp: ổn</span>
        <span className="text-warn">Lệch ít (đến {formatVnd(L)}): xem lý do, để ý nếu lặp lại ở cùng một người</span>
        <span className="text-danger">Lệch nhiều: hỏi ngay</span>
      </div>
      ) : null}
      {open && isOwner ? (
        <span className="text-sm text-muted">
          Ca đang mở: két lúc này phải có <b className="text-fg">{formatVnd(open.expected)}</b>. Muốn kiểm tra bất chợt thì nhờ quản lý đếm két ngay và so với số này.
        </span>
      ) : null}
    </Panel>
  );
}

// ---------------------------------------------------------------- Sổ chi hôm nay (expense.md)

const STATUS_PILL: Partial<Record<ExpenseRow['status'], { label: string; tone: 'low' | 'danger' | 'new' }>> = {
  pending: { label: 'Chờ duyệt', tone: 'low' },
  rejected: { label: 'Từ chối', tone: 'danger' },
};

export function ExpenseBook() {
  const qc = useQueryClient();
  const isOwner = useManage((s) => s.session?.staff.base === 'owner');
  const perLimit = useManage((s) => s.session?.permissions['cash.expLimit']);
  const day = businessDate(Date.now());
  const q = useQuery({ queryKey: ['expenses', day], queryFn: () => api<{ items: ExpenseRow[] }>('GET', `/expenses?date=${day}`) });
  const [del, setDel] = useState<ExpenseRow | null>(null);
  const [photo, setPhoto] = useState<string | null>(null);
  const canDelete = can('cash.expDelete') === 'yes';
  const canAdd = can('cash.expense') !== 'no';
  const items = q.data?.items ?? [];
  const live = items.filter((x) => !x.voided_at && (x.status === 'done' || x.status === 'approved'));
  const total = live.reduce((s, x) => s + x.amount, 0);
  const cashTotal = live.filter((x) => x.source === 'cash').reduce((s, x) => s + x.amount, 0);
  // Chi theo người ghi hôm nay (prototype expByHTML): tiền lấy từ két, số khoản, chuyển khoản.
  const by = new Map<string, { cash: number; bank: number; n: number; flag: number }>();
  for (const x of live) {
    const v = by.get(x.staff_name) ?? { cash: 0, bank: 0, n: 0, flag: 0 };
    v.n++;
    if (x.flags?.length) v.flag++;
    if (x.source === 'cash') v.cash += x.amount;
    else v.bank += x.amount;
    by.set(x.staff_name, v);
  }
  const refresh = () => {
    void qc.invalidateQueries({ queryKey: ['expenses'] });
    void qc.invalidateQueries({ queryKey: ['shift-current'] });
    void qc.invalidateQueries({ queryKey: ['approvals'] });
  };
  return (
    <Panel
      title="Sổ chi hôm nay"
      why={WHY_SOCHI}
      action={
        <span className="text-[12.5px] text-muted">
          Tổng chi <b className="text-fg">{formatVnd(total)}</b> · Chi từ két {formatVnd(cashTotal)}
        </span>
      }
    >
      {canAdd ? <ExpenseForm onDone={refresh} /> : null}
      {canAdd && !isOwner && typeof perLimit === 'number' ? (
        <span className="text-[12.5px] text-muted">Bạn được ghi tối đa {formatVnd(perLimit)} mỗi lần. Khoản lớn hơn được gửi chủ cửa hàng duyệt.</span>
      ) : null}
      <div className="overflow-x-auto">
        <table className="w-full min-w-[720px] border-collapse text-left">
          <thead>
            <tr className="text-label uppercase text-muted">
              <th className={th}>Giờ</th>
              <th className={th}>Loại</th>
              <th className={th}>Nội dung</th>
              <th className={clsx(th, 'text-right')}>Số tiền</th>
              <th className={th}>Trả bằng</th>
              <th className={th}>Người ghi</th>
              {canDelete ? <th className={th} /> : null}
            </tr>
          </thead>
          <tbody>
            {q.isLoading ? (
              <tr><td colSpan={7} className={clsx(td, 'text-muted')}>Đang tải…</td></tr>
            ) : !items.length ? (
              <tr><td colSpan={7} className={clsx(td, 'text-muted')}>Chưa có khoản chi nào.</td></tr>
            ) : null}
            {items.map((x) => {
              const voided = !!x.voided_at;
              const st = STATUS_PILL[x.status];
              return (
                <tr key={x.id} className={clsx(voided && 'text-muted')}>
                  <td className={clsx(td, 'whitespace-nowrap')}>{formatClock(Date.parse(x.created_at))}</td>
                  <td className={clsx(td, 'whitespace-nowrap')}>{EXPENSE_CAT_LABEL[x.category] ?? x.category}</td>
                  <td className={clsx(td, 'min-w-[180px]')}>
                    <span className={clsx(voided && 'line-through')}>{x.description}</span>
                    {voided || st || x.ref_type || x.flags?.length ? (
                      <div className="mt-0.5 flex flex-wrap gap-1">
                        {voided ? <Pill tone="served">Đã xóa{x.void_reason ? `: ${x.void_reason}` : ''}</Pill> : st ? <Pill tone={st.tone}>{st.label}</Pill> : null}
                        {x.status === 'rejected' && !voided && x.void_reason ? <span className="text-xs text-muted">{x.void_reason}</span> : null}
                        {x.ref_type ? <Pill tone="stock">Máy tự ghi</Pill> : null}
                        {!voided ? x.flags?.map((f) => <Pill key={f} tone="danger">{FLAG_LABEL[f]}</Pill>) : null}
                      </div>
                    ) : null}
                  </td>
                  <td className={clsx(td, 'whitespace-nowrap text-right')}>
                    <b className={clsx(voided && 'line-through')}>{formatVnd(x.amount)}</b>
                    {x.photo ? (
                      <div>
                        <button type="button" className="text-xs font-semibold text-info hover:underline" onClick={() => setPhoto(x.photo)}>
                          Xem ảnh
                        </button>
                      </div>
                    ) : null}
                  </td>
                  <td className={clsx(td, 'whitespace-nowrap text-muted')}>{x.source === 'bank' ? `Chuyển khoản${x.recipient ? ` → ${x.recipient}` : ''}` : 'Tiền két'}</td>
                  <td className={clsx(td, 'whitespace-nowrap font-semibold')}>{x.staff_name || '—'}</td>
                  {canDelete ? (
                    <td className={clsx(td, 'text-right')}>
                      {!voided && !x.ref_type ? (
                        <button type="button" aria-label="Xóa khoản chi" onClick={() => setDel(x)} className="inline-flex h-7 w-7 items-center justify-center rounded-btn border border-line bg-surface text-sm hover:bg-danger-soft hover:text-danger">
                          ✕
                        </button>
                      ) : null}
                    </td>
                  ) : null}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      {by.size ? (
        <>
          <span className="text-label font-semibold uppercase text-muted">Chi theo người ghi hôm nay</span>
          <div className="grid grid-cols-[repeat(auto-fill,minmax(140px,1fr))] gap-2.5">
            {[...by.entries()]
              .sort((a, b) => b[1].flag - a[1].flag || b[1].cash - a[1].cash)
              .map(([n, v]) => (
                <div key={n} className={clsx('rounded-btn border bg-surface p-3 text-center', v.flag ? 'border-danger' : 'border-line')}>
                  <div className={clsx('font-display text-[22px] font-bold', v.flag && 'text-danger')}>{formatVnd(v.cash)}</div>
                  <div className="mt-0.5 text-xs text-muted">
                    <b className="text-fg">{n}</b> · {v.n} khoản · lấy từ két
                    {v.bank ? (
                      <>
                        <br />
                        Chuyển khoản {formatVnd(v.bank)}
                      </>
                    ) : null}
                    <br />
                    {v.flag ? <b className="text-danger">{v.flag} khoản cần xem</b> : 'Không có cảnh báo'}
                  </div>
                </div>
              ))}
          </div>
          <span className="text-xs text-muted">
            Nhãn đỏ <b>Sát hạn mức</b>: khoản tiền két từ 95% hạn mức của người ghi. <b>Có thể chia nhỏ</b>: cùng người ghi nhiều khoản cùng loại trong 60 phút, cộng lại vượt hạn mức, nên không ai phải duyệt.
          </span>
        </>
      ) : null}
      <span className="text-xs text-muted">Xóa một khoản chi cũng được ghi vào nhật ký kiểm soát.</span>
      {del ? (
        <DeleteExpense
          x={del}
          onClose={() => setDel(null)}
          onDone={() => {
            setDel(null);
            refresh();
          }}
        />
      ) : null}
      {photo ? (
        <Modal title="Ảnh hóa đơn" onClose={() => setPhoto(null)}>
          <AuthPhoto k={photo} className="mx-auto max-h-[70vh] w-auto rounded object-contain" />
        </Modal>
      ) : null}
    </Panel>
  );
}

const selectCls = 'min-h-[42px] w-full rounded-btn border border-line bg-surface px-3 text-md';

/** Form ghi chi một dòng (prototype `.exp-form`). Chi chuyển khoản: QL/Chủ, bắt buộc người nhận (expense.md "Chi chuyển khoản"). */
function ExpenseForm({ onDone }: { onDone: () => void }) {
  const isOwner = useManage((s) => s.session?.staff.base === 'owner');
  const canBank = isManager();
  const [category, setCategory] = useState<string>('than');
  const [desc, setDesc] = useState('');
  const [amount, setAmount] = useState('');
  const [source, setSource] = useState<'cash' | 'bank'>('cash');
  const [recipient, setRecipient] = useState('');
  const [photo, setPhoto] = useState<string | null>(null);
  const [formKey, setFormKey] = useState(0);
  const v = Number(amount.replace(/\D/g, '')) || 0;
  const m = useMutation({
    mutationFn: () => {
      const id = uuidv7();
      return api<{ status: 'done' | 'pending'; message: string }>(
        'POST',
        '/expenses',
        { id, category, description: desc.trim(), amount: v, source, recipient: source === 'bank' ? recipient.trim() : null, photo },
        { idempotencyKey: id },
      );
    },
    onSuccess: (r) => {
      toast(r.status === 'pending' ? 'Vượt hạn mức — đã gửi yêu cầu duyệt' : 'Đã ghi chi');
      setDesc('');
      setAmount('');
      setRecipient('');
      setPhoto(null);
      setFormKey((k) => k + 1);
      onDone();
    },
    onError: (e) => toast(errorMessage(e), 'danger'),
  });
  const ok = !!desc.trim() && v > 0 && (source === 'cash' || !!recipient.trim());
  return (
    <div className="flex flex-col gap-2">
      <div className="grid grid-cols-2 items-end gap-2 lg:grid-cols-[1.3fr_2fr_1fr_1fr_1.6fr]">
        <Field label="Loại chi">
          <select value={category} onChange={(e) => setCategory(e.target.value)} className={selectCls}>
            {EXPENSE_CATS.map(([k, l]) => (
              <option key={k} value={k}>{l}</option>
            ))}
          </select>
        </Field>
        <Field label="Nội dung">
          <Input value={desc} maxLength={200} placeholder="VD: 2 bao than" onChange={(e) => setDesc(e.target.value)} />
        </Field>
        <Field label="Số tiền">
          <Input inputMode="numeric" placeholder="0" value={amount ? formatMoney(v) : ''} onChange={(e) => setAmount(e.target.value)} />
        </Field>
        <Field label="Trả bằng">
          <select value={source} onChange={(e) => setSource(e.target.value as 'cash' | 'bank')} className={selectCls}>
            <option value="cash">Tiền két</option>
            {canBank ? <option value="bank">Chuyển khoản</option> : null}
          </select>
        </Field>
        <div className="flex flex-col gap-1.5">
          <span className="text-label font-semibold uppercase text-muted">Ảnh hóa đơn{isOwner ? '' : ' (khuyến khích)'}</span>
          <PhotoInput key={formKey} value={photo} onChange={setPhoto} label="Chọn ảnh" />
        </div>
      </div>
      {source === 'bank' ? (
        <div className="max-w-[360px]">
          <Field label="Người nhận (bắt buộc)">
            <Input value={recipient} maxLength={100} onChange={(e) => setRecipient(e.target.value)} />
          </Field>
        </div>
      ) : null}
      <Button variant="primary" className="w-full lg:w-[210px]" disabled={m.isPending || !ok} onClick={() => m.mutate()}>
        + Ghi chi
      </Button>
    </div>
  );
}

function DeleteExpense({ x, onClose, onDone }: { x: ExpenseRow; onClose: () => void; onDone: () => void }) {
  const [reason, setReason] = useState('');
  const m = useMutation({
    mutationFn: () => api('POST', `/expenses/${x.id}/delete`, { reason: reason.trim() }),
    onSuccess: () => {
      toast('Đã xóa phiếu chi');
      onDone();
    },
    onError: (e) => toast(errorMessage(e), 'danger'),
  });
  return (
    <Modal
      title="Xóa phiếu chi"
      onClose={onClose}
      footer={
        <Button variant="danger" size="lg" block disabled={!reason.trim() || m.isPending} onClick={() => m.mutate()}>
          Xóa phiếu chi
        </Button>
      }
    >
      <div className="flex flex-col gap-3">
        <div>
          {EXPENSE_CAT_LABEL[x.category] ?? x.category} · {x.description} · <b>{formatVnd(x.amount)}</b>
          <div className="text-sm text-muted">{x.staff_name} · {formatDateTime(Date.parse(x.created_at))}</div>
        </div>
        <Field label="Lý do xóa (bắt buộc)">
          <Input autoFocus value={reason} maxLength={200} onChange={(e) => setReason(e.target.value)} />
        </Field>
        <div className="text-sm text-muted">Xóa phiếu sẽ ghi nhật ký: ai xóa, khoản nào, số tiền.</div>
      </div>
    </Modal>
  );
}

/** Mở ca (shift-cashier.md "Mở ca" / "Mở ca mới"): tên ca, NV order, tiền đầu ca. */
function OpenShift() {
  const qc = useQueryClient();
  const staff = useStaffNames();
  const last = useQuery({ queryKey: ['shifts'], queryFn: () => api<{ items: ShiftRow[] }>('GET', '/shifts') });
  const [name, setName] = useState('Ca sáng');
  const [cashier, setCashier] = useState('');
  const [opening, setOpening] = useState<string | null>(null);
  const people = staff.data?.items.filter((x) => !x.locked) ?? [];
  const cashierId = cashier || people.find((x) => x.role_id === 'staff')?.id || people[0]?.id || '';
  // "Tiền đầu ca: điền sẵn số vừa để lại" — lấy từ ca vừa chốt.
  const prevKeep = last.data?.items.find((x) => x.closed_at)?.keep_cash ?? null;
  const raw = opening ?? (prevKeep != null ? String(prevKeep) : '');
  const hasOpening = /\d/.test(raw);
  const openingV = Number(raw.replace(/\D/g, '')) || 0;
  const m = useMutation({
    mutationFn: () => {
      const id = uuidv7();
      return api('POST', '/shifts/open', { id, name, cashier_id: cashierId, opening_cash: openingV }, { idempotencyKey: id });
    },
    onSuccess: () => {
      toast('Đã mở ca');
      void qc.invalidateQueries({ queryKey: ['shift-current'] });
      void qc.invalidateQueries({ queryKey: ['shifts'] });
    },
    onError: (e) => toast(errorMessage(e), 'danger'),
  });
  return (
    <div className="flex max-w-[480px] flex-col gap-3 rounded border border-line bg-surface p-4">
      <div className="font-display text-lg font-bold">Mở ca</div>
      <InfoBox tone="info">Chưa mở ca → POS không thu tiền được.</InfoBox>
      <Field label="Tên ca">
        <Seg value={name} onChange={setName} options={[{ value: 'Ca sáng', label: 'Ca sáng' }, { value: 'Ca chiều', label: 'Ca chiều' }, { value: 'Ca tối', label: 'Ca tối' }]} />
      </Field>
      <Field label="NV order đứng quầy">
        <select value={cashierId} onChange={(e) => setCashier(e.target.value)} className="min-h-[42px] rounded-btn border border-line bg-surface px-3">
          {people.map((x) => (
            <option key={x.id} value={x.id}>{x.name}</option>
          ))}
        </select>
      </Field>
      <Field label="Tiền đầu ca">
        <Input num inputMode="numeric" value={hasOpening ? formatMoney(openingV) : ''} onChange={(e) => setOpening(e.target.value)} />
      </Field>
      <Button variant="primary" size="lg" disabled={m.isPending || !cashierId || !hasOpening} onClick={() => m.mutate()}>
        Mở ca
      </Button>
    </div>
  );
}
