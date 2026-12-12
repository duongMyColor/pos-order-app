/**
 * Ca / Két (ui/management-panel.md "Ca / Két", shift-cashier.md "Biên bản các ca", expense.md).
 * Mở ca: chỉ QL/Chủ (EP-40, cash.close). Chốt ca làm trên POS (tab "Ca của tôi").
 * Biên bản ca: NV đếm vs QL đếm, Nộp chủ / Chủ nhận ("Đã nhận" chỉ Chủ).
 * Phiếu chi trong ngày (trạng thái, xóa — cash.expDelete) + Chi chuyển khoản (QL/Chủ, có người nhận).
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
}

const useStaffNames = () =>
  useQuery({ queryKey: ['staff-login'], queryFn: () => api<{ items: Array<{ id: string; name: string; role_id: string; locked: boolean }> }>('GET', '/auth/staff') });

export default function Shifts() {
  const qc = useQueryClient();
  const isOwner = useManage((s) => s.session?.staff.base === 'owner');
  const cur = useQuery({ queryKey: ['shift-current'], queryFn: () => api<{ shift: ShiftRow | null; cash: CashSummary | null }>('GET', '/shifts/current'), refetchInterval: 30_000 });
  const list = useQuery({ queryKey: ['shifts'], queryFn: () => api<{ items: ShiftRow[] }>('GET', '/shifts') });
  const staff = useStaffNames();
  const names = Object.fromEntries((staff.data?.items ?? []).map((x) => [x.id, x.name]));
  useHubEvent(['approval.resolved', 'approval.requested', 'order.paid', 'order.updated'], () => {
    void qc.invalidateQueries({ queryKey: ['shift-current'] });
    void qc.invalidateQueries({ queryKey: ['expenses'] });
  });
  const received = useMutation({
    mutationFn: (id: string) => api('POST', `/shifts/${id}/received`),
    onSuccess: () => {
      toast('Đã xác nhận nhận tiền');
      void qc.invalidateQueries({ queryKey: ['shifts'] });
    },
    onError: (e) => toast(errorMessage(e), 'danger'),
  });
  const cash = cur.data?.cash;
  const blockers = cash ? [cash.open_tables > 0 ? `còn ${cash.open_tables} bàn chưa thanh toán` : null, cash.pending_expenses > 0 ? `còn ${cash.pending_expenses} phiếu chi chờ duyệt` : null].filter(Boolean) : [];
  return (
    <div className="flex flex-col gap-4">
      {cur.data?.shift ? (
        <div className="flex flex-col gap-2 rounded border border-line bg-surface p-4">
          <div className="font-display text-lg font-bold">{cur.data.shift.name} đang mở</div>
          <div className="text-muted">
            Từ {formatDateTime(Date.parse(cur.data.shift.opened_at))}
            {names[cur.data.shift.cashier_id] ? ` · NV order: ${names[cur.data.shift.cashier_id]}` : ''}
          </div>
          {cash ? (
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-6">
              <div>Đầu ca<br /><b>{formatVnd(cash.opening)}</b></div>
              <div>+ Thu mặt<br /><b>{formatVnd(cash.cash_in)}</b></div>
              <div>+ Cọc mặt<br /><b>{formatVnd(cash.deposits)}</b></div>
              <div>− Chi từ két<br /><b>{formatVnd(cash.expenses)}</b></div>
              <div>− Hoàn mặt<br /><b>{formatVnd(cash.refunds)}</b></div>
              <div>= Két phải có<br /><b className="text-accent">{formatVnd(cash.expected)}</b></div>
            </div>
          ) : null}
          {cur.data.shift.staff_counted_cash != null ? <div className="text-sm">NV đã gửi số đếm: <b>{formatVnd(cur.data.shift.staff_counted_cash)}</b></div> : null}
          {blockers.length ? <InfoBox tone="warn">Chưa chốt ca được: {blockers.join(', ')}.</InfoBox> : null}
          <div className="text-sm text-muted">Chốt ca: dùng tab "Ca của tôi" trên máy POS.</div>
        </div>
      ) : cur.isSuccess ? (
        can('cash.close') === 'yes' ? (
          <OpenShift />
        ) : (
          <InfoBox tone="warn">Chưa có ca nào đang mở.</InfoBox>
        )
      ) : null}

      <Expenses />

      <div className="text-label font-semibold uppercase text-muted">Biên bản các ca</div>
      {!list.data?.items.length ? <EmptyState>Chưa có ca</EmptyState> : null}
      {list.data?.items.length ? (
        <div className="overflow-x-auto rounded border border-line bg-surface">
          <table className="w-full min-w-[860px] border-collapse text-left">
            <thead>
              <tr className="text-label uppercase text-muted">
                {['Ca', 'NV order', 'Phải có', 'NV đếm', 'QL đếm', 'Lệch', 'Nộp chủ', 'Chủ nhận', 'Lý do'].map((h) => (
                  <th key={h} className="border-b border-line px-3 py-2 font-semibold">{h}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {list.data.items.map((s) => {
                // So sánh NV đếm vs QL đếm → phát hiện gian lận (shift-cashier.md "Cột NV đếm").
                const nvDiff = s.staff_counted_cash != null && s.counted_cash != null ? s.staff_counted_cash - s.counted_cash : null;
                return (
                  <tr key={s.id} className="border-b border-line last:border-b-0">
                    <td className="px-3 py-2">
                      <b>{s.name}</b>
                      <div className="text-xs text-muted">{formatDateTime(Date.parse(s.opened_at))}</div>
                    </td>
                    <td className="px-3 py-2">{names[s.cashier_id] ?? '—'}</td>
                    <td className="px-3 py-2 text-right">{s.expected_cash != null ? formatVnd(s.expected_cash) : '—'}</td>
                    <td className={clsx('px-3 py-2 text-right', nvDiff ? 'font-semibold text-warn' : '')}>
                      {s.staff_counted_cash != null ? formatVnd(s.staff_counted_cash) : '—'}
                      {nvDiff ? <div className="text-xs">≠ QL {nvDiff > 0 ? '+' : ''}{formatVnd(nvDiff)}</div> : null}
                    </td>
                    <td className="px-3 py-2 text-right">{s.counted_cash != null ? formatVnd(s.counted_cash) : '—'}</td>
                    <td className={clsx('px-3 py-2 text-right font-semibold', s.diff == null ? '' : s.diff === 0 ? 'text-accent' : Math.abs(s.diff) <= LIMITS.CASH_DIFF_ALERT ? 'text-warn' : 'text-danger')}>
                      {s.diff == null ? (s.closed_at ? '—' : 'Đang mở') : s.diff === 0 ? 'Khớp' : formatVnd(s.diff)}
                    </td>
                    <td className="px-3 py-2 text-right">{s.hand_over != null ? formatVnd(s.hand_over) : '—'}</td>
                    <td className="px-3 py-2">
                      {!s.closed_at ? (
                        '—'
                      ) : s.received ? (
                        <span>
                          <Pill tone="ready">Đã nhận</Pill>
                          {s.received_at ? <div className="text-xs text-muted">{formatDateTime(Date.parse(s.received_at))}</div> : null}
                        </span>
                      ) : isOwner ? (
                        <Button size="sm" variant="primary" disabled={received.isPending} onClick={() => received.mutate(s.id)}>
                          Đã nhận
                        </Button>
                      ) : (
                        <Pill tone="low">Chưa xác nhận</Pill>
                      )}
                    </td>
                    <td className="px-3 py-2 text-sm text-muted">{s.note ?? ''}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      ) : null}
    </div>
  );
}

// ---------------------------------------------------------------- Phiếu chi (expense.md "Danh sách phiếu chi")

const STATUS: Record<ExpenseRow['status'], { label: string; tone: 'ready' | 'low' | 'new' | 'danger' }> = {
  done: { label: 'Đã chi', tone: 'ready' },
  pending: { label: 'Chờ duyệt', tone: 'low' },
  approved: { label: 'Đã duyệt', tone: 'new' },
  rejected: { label: 'Từ chối', tone: 'danger' },
};

function Expenses() {
  const qc = useQueryClient();
  const [day, setDay] = useState(() => businessDate(Date.now()));
  const q = useQuery({ queryKey: ['expenses', day], queryFn: () => api<{ items: ExpenseRow[] }>('GET', `/expenses?date=${day}`) });
  const [del, setDel] = useState<ExpenseRow | null>(null);
  const [photo, setPhoto] = useState<string | null>(null);
  const [bankForm, setBankForm] = useState(false);
  const canDelete = can('cash.expDelete') === 'yes';
  const canBank = isManager() && can('cash.expense') !== 'no';
  const items = q.data?.items ?? [];
  const live = items.filter((x) => !x.voided_at && (x.status === 'done' || x.status === 'approved'));
  const cashTotal = live.filter((x) => x.source === 'cash').reduce((s, x) => s + x.amount, 0);
  const bankTotal = live.filter((x) => x.source === 'bank').reduce((s, x) => s + x.amount, 0);
  return (
    <div className="flex flex-col gap-2">
      <div className="flex flex-wrap items-end justify-between gap-2">
        <div className="text-label font-semibold uppercase text-muted">Phiếu chi</div>
        <div className="flex items-end gap-2">
          <Input type="date" value={day} onChange={(e) => e.target.value && setDay(e.target.value)} className="w-[160px]" />
          {canBank ? (
            <Button size="sm" variant="primary" onClick={() => setBankForm(true)}>
              Chi chuyển khoản
            </Button>
          ) : null}
        </div>
      </div>
      <div className="text-sm text-muted">
        Chi mặt: <b className="text-fg">{formatVnd(cashTotal)}</b> · Chi CK: <b className="text-fg">{formatVnd(bankTotal)}</b>
      </div>
      {q.isLoading ? <EmptyState>Đang tải…</EmptyState> : null}
      {q.data && !items.length ? <EmptyState>Chưa có phiếu chi</EmptyState> : null}
      {items.length ? (
        <div className="flex flex-col divide-y divide-line rounded border border-line bg-surface">
          {items.map((x) => {
            const voided = !!x.voided_at;
            return (
              <div key={x.id} className={clsx('flex flex-col gap-1 px-3 py-2', voided && 'text-muted')}>
                <div className="flex items-start gap-3">
                  <span className="w-12 shrink-0 text-muted">{formatClock(Date.parse(x.created_at))}</span>
                  <span className={clsx('flex-1', voided && 'line-through')}>
                    <b>{EXPENSE_CAT_LABEL[x.category] ?? x.category}</b> · {x.description}
                    <span className="text-muted"> · {x.staff_name}</span>
                  </span>
                  <span className={clsx('shrink-0 font-semibold', voided && 'line-through')}>{formatVnd(x.amount)}</span>
                </div>
                <div className="flex flex-wrap items-center gap-2 pl-[60px] text-xs">
                  <span className="text-muted">{x.source === 'bank' ? `CK${x.recipient ? ` → ${x.recipient}` : ''}` : 'Két'}</span>
                  {voided ? <Pill tone="served">Đã xóa{x.void_reason ? `: ${x.void_reason}` : ''}</Pill> : <Pill tone={STATUS[x.status].tone}>{STATUS[x.status].label}</Pill>}
                  {x.status === 'rejected' && !voided && x.void_reason ? <span className="text-muted">{x.void_reason}</span> : null}
                  {x.ref_type ? <span className="text-muted">Máy tự ghi</span> : null}
                  {x.photo ? (
                    <Button size="sm" variant="ghost" onClick={() => setPhoto(x.photo)}>
                      Xem ảnh
                    </Button>
                  ) : (
                    <span className="text-muted">Không ảnh</span>
                  )}
                  {canDelete && !voided && !x.ref_type ? (
                    <Button size="sm" variant="ghost" className="text-danger" onClick={() => setDel(x)}>
                      Xóa
                    </Button>
                  ) : null}
                </div>
              </div>
            );
          })}
        </div>
      ) : null}
      {del ? (
        <DeleteExpense
          x={del}
          onClose={() => setDel(null)}
          onDone={() => {
            setDel(null);
            void qc.invalidateQueries({ queryKey: ['expenses'] });
            void qc.invalidateQueries({ queryKey: ['shift-current'] });
            void qc.invalidateQueries({ queryKey: ['approvals'] });
          }}
        />
      ) : null}
      {photo ? (
        <Modal title="Ảnh hóa đơn" onClose={() => setPhoto(null)}>
          <AuthPhoto k={photo} className="max-h-[70vh] w-full rounded object-contain" />
        </Modal>
      ) : null}
      {bankForm ? (
        <BankExpense
          onClose={() => setBankForm(false)}
          onDone={() => {
            setBankForm(false);
            void qc.invalidateQueries({ queryKey: ['expenses'] });
          }}
        />
      ) : null}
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

/** Chi chuyển khoản (expense.md): QL/Chủ — số tiền, danh mục, ghi chú, người nhận. Quỹ = bank. */
function BankExpense({ onClose, onDone }: { onClose: () => void; onDone: () => void }) {
  const [category, setCategory] = useState<string>('nhapphu');
  const [desc, setDesc] = useState('');
  const [amount, setAmount] = useState('');
  const [recipient, setRecipient] = useState('');
  const [photo, setPhoto] = useState<string | null>(null);
  const v = Number(amount.replace(/\D/g, '')) || 0;
  const m = useMutation({
    mutationFn: () => {
      const id = uuidv7();
      return api<{ status: 'done' | 'pending'; message: string }>(
        'POST',
        '/expenses',
        { id, category, description: desc.trim(), amount: v, source: 'bank', recipient: recipient.trim(), photo },
        { idempotencyKey: id },
      );
    },
    onSuccess: (r) => {
      toast(r.status === 'pending' ? 'Vượt hạn mức — đã gửi Chủ duyệt' : 'Đã ghi chi chuyển khoản');
      onDone();
    },
    onError: (e) => toast(errorMessage(e), 'danger'),
  });
  return (
    <Modal
      title="Chi chuyển khoản"
      onClose={onClose}
      footer={
        <Button variant="primary" size="lg" block disabled={m.isPending || !desc.trim() || !v || !recipient.trim()} onClick={() => m.mutate()}>
          Ghi khoản chi
        </Button>
      }
    >
      <div className="flex flex-col gap-3">
        <Field label="Danh mục">
          <select value={category} onChange={(e) => setCategory(e.target.value)} className="min-h-[42px] rounded-btn border border-line bg-surface px-3">
            {EXPENSE_CATS.map(([k, l]) => (
              <option key={k} value={k}>{l}</option>
            ))}
          </select>
        </Field>
        <Field label="Ghi chú">
          <Input value={desc} maxLength={200} onChange={(e) => setDesc(e.target.value)} />
        </Field>
        <Field label="Số tiền">
          <Input num inputMode="numeric" value={amount ? formatMoney(v) : ''} onChange={(e) => setAmount(e.target.value)} />
        </Field>
        <Field label="Người nhận (bắt buộc)">
          <Input value={recipient} maxLength={100} onChange={(e) => setRecipient(e.target.value)} />
        </Field>
        <Field label="Ảnh hóa đơn (khuyến khích)">
          <PhotoInput value={photo} onChange={setPhoto} />
        </Field>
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
