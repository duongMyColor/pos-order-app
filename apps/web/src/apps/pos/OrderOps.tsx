/**
 * Thao tác trên đơn chưa thanh toán (bàn đang mở / đơn hẹn):
 * - SettleModal: tính tiền bàn / thu phần còn lại đơn hẹn (EP-13; DESIGN 3.2 bước 3, preorder.md "Thanh toán đơn hẹn").
 *   KM + điểm áp lúc thanh toán, giá món giữ theo lúc gọi; đơn hẹn trừ tiền cọc.
 * - VoidItemsModal: hủy món (approval-workflow.md "Hủy món đã gửi bếp" — luôn cần QL/Chủ, qua PIN duyệt).
 */
import { useEffect, useMemo, useState } from 'react';
import { formatMoney, formatVnd, phoneSchema, uuidv7, type CartLine, type PaymentInput } from '@pos/shared';
import { Button, Field, InfoBox, Input, Modal, Pill, Seg, toast } from '../../design-system/components';
import { api, ApiError, errorMessage } from '../../shared/api';
import type { CustomerRow } from '../../shared/db';
import { withApproval } from './Approve';
import { refreshOrderLists } from './orders';
import { PayForm } from './PayForm';
import { hasPerm, totalsFor, usePos } from './store';
import { refreshCatalog } from './sync';

const lineAmount = (l: Pick<CartLine, 'qty' | 'unit_price' | 'options'>) => (l.unit_price + l.options.reduce((a, o) => a + o.extra_price, 0)) * l.qty;

function LineList({ lines }: { lines: CartLine[] }) {
  return (
    <div className="flex flex-col">
      {lines.map((l) => (
        <div key={l.id} className="flex items-start justify-between gap-2 border-b border-line py-1.5 last:border-b-0">
          <div className="min-w-0">
            <span className="font-semibold">{l.qty}× {l.item_name}</span> <span className="text-muted">{l.unit_name}</span>
            {l.unit_price === 0 && !l.options.length ? <Pill tone="ready" className="ml-2">KM tặng</Pill> : null}
            {l.options.length || l.note ? <div className="text-sm text-muted">{[...l.options.map((o) => o.name), l.note].filter(Boolean).join(' · ')}</div> : null}
          </div>
          <span className="whitespace-nowrap">{formatMoney(lineAmount(l))}</span>
        </div>
      ))}
    </div>
  );
}

export interface SettleTarget {
  kind: 'table' | 'preorder';
  order_id: string;
  code: string;
  title: string;
  lines: CartLine[];
  /** Đơn hẹn: tiền đã cọc (trừ vào phần còn thu). */
  deposit: number;
  /** Đơn hẹn đã gắn thành viên lúc đặt. */
  customer_phone: string | null;
}

/** Tích điểm lúc thanh toán (customer-loyalty.md): tra SĐT, khách mới thì tạo thành viên. */
function CustomerPick({ customer, onChange, initialPhone }: { customer: CustomerRow | null; onChange: (c: CustomerRow | null) => void; initialPhone: string | null }) {
  const [phone, setPhone] = useState(initialPhone ?? '');
  const [notFound, setNotFound] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const valid = phoneSchema.safeParse(phone).success;
  const lookup = async (p: string) => {
    setBusy(true);
    setError(null);
    try {
      const r = await api<{ customer: CustomerRow | null }>('GET', `/customers/lookup?phone=${p}`);
      if (r.customer) onChange(r.customer);
      else setNotFound(true);
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };
  useEffect(() => {
    if (initialPhone && phoneSchema.safeParse(initialPhone).success) void lookup(initialPhone);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const create = async () => {
    setBusy(true);
    setError(null);
    const id = uuidv7();
    try {
      const r = await api<{ customer: CustomerRow }>('POST', '/customers', { id, phone, name: null }, { idempotencyKey: id });
      toast('Đã tạo thành viên mới');
      onChange(r.customer);
    } catch (e) {
      if (e instanceof ApiError && e.code === 'CUSTOMER_EXISTS') return onChange((e.details as { customer: CustomerRow }).customer);
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };
  if (customer) {
    return (
      <div className="flex min-h-[44px] items-center justify-between rounded-btn border border-dashed border-line px-3">
        <span>
          <b>{customer.name ?? customer.phone}</b> · {customer.available_points} điểm{customer.visits ? ` · lần ${customer.visits + 1}` : ' · khách mới'}
        </span>
        <Button variant="ghost" onClick={() => (onChange(null), setNotFound(false))}>Bỏ</Button>
      </div>
    );
  }
  return (
    <div className="flex flex-col gap-2">
      <div className="flex gap-2">
        <Input inputMode="tel" maxLength={10} placeholder="Tích điểm? SĐT khách" value={phone} onChange={(e) => (setPhone(e.target.value.replace(/\D/g, '')), setNotFound(false))} />
        {notFound ? (
          <Button disabled={busy || hasPerm('loyalty.create') === 'no'} onClick={create}>Tạo thành viên</Button>
        ) : (
          <Button disabled={busy || !valid} onClick={() => lookup(phone)}>Tìm</Button>
        )}
      </div>
      {notFound ? <InfoBox tone="info">Chưa có thành viên với SĐT này.</InfoBox> : null}
      {error ? <InfoBox tone="danger">{error}</InfoBox> : null}
    </div>
  );
}

export function SettleModal({ target, onClose, onDone }: { target: SettleTarget; onClose: () => void; onDone: () => void }) {
  const catalog = usePos((s) => s.catalog);
  const shift = usePos((s) => s.shift);
  const [customer, setCustomer] = useState<CustomerRow | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const totals = useMemo(
    () =>
      totalsFor(catalog, target.lines, {
        at: Date.now(),
        channel: target.kind,
        customer: customer ? { available_points: customer.available_points, visits: customer.visits } : null,
        milestone: true,
      }),
    [catalog, target.lines, target.kind, customer],
  );
  const due = Math.max(0, totals.total - target.deposit);
  const excess = Math.max(0, target.deposit - totals.total);
  const [excessRefund, setExcessRefund] = useState<'cash' | 'ck'>('cash');

  const pay = async (payment: PaymentInput) => {
    setBusy(true);
    setError(null);
    try {
      const r = await api<{ order: { total: number; due: number; excess_refund?: number }; change: number | null; print_jobs: Array<{ id: string; type: string }> }>(
        'POST',
        `/orders/${target.order_id}/payments`,
        { customer_id: customer?.id ?? null, payment, expected: { subtotal: totals.subtotal, total: totals.total, points_used: totals.points_used }, ...(excess ? { excess_refund: excessRefund } : {}) },
        { idempotencyKey: uuidv7() },
      );
      usePos.setState({ printCard: { order_id: target.order_id, code: target.code, jobs: r.print_jobs.map((j) => ({ id: j.id, type: j.type, status: 'pending' as const })), at: Date.now() } });
      toast(`${target.title}: đã thu ${formatVnd(r.order.due)}${r.change ? ` · thối ${formatVnd(r.change)}` : ''}${r.order.excess_refund ? ` · trả lại cọc dư ${formatVnd(r.order.excess_refund)}` : ''}`);
      refreshOrderLists();
      onDone();
    } catch (e) {
      setError(errorMessage(e));
      if (e instanceof ApiError && e.code === 'TOTAL_MISMATCH') {
        void refreshCatalog().catch(() => undefined);
        refreshOrderLists();
      }
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal title={`${target.title} · Thu ${formatVnd(due)}`} onClose={onClose} wide>
      <div className="flex flex-col gap-4">
        <LineList lines={target.lines} />
        {(totals.discount?.gift_lines ?? []).map((g) => (
          <div key={g.unit_id} className="flex justify-between text-sm">
            <span>
              {g.qty}× {g.item_name} {g.unit_name} <Pill tone="ready">KM tặng</Pill>
            </span>
            <span>0</span>
          </div>
        ))}
        <CustomerPick customer={customer} onChange={setCustomer} initialPhone={target.customer_phone} />
        <div className="flex flex-col gap-1 rounded-btn bg-surface-2 px-3 py-2">
          <div className="flex justify-between text-muted">
            <span>Tạm tính</span>
            <span>{formatMoney(totals.subtotal)}</span>
          </div>
          {totals.discount ? (
            <div className="flex justify-between text-accent">
              <span className="truncate pr-2">{totals.discount.label}</span>
              <span>-{formatMoney(totals.discount.amount)}</span>
            </div>
          ) : null}
          {totals.points_discount ? (
            <div className="flex justify-between text-accent">
              <span>Điểm ({totals.points_used} điểm)</span>
              <span>-{formatMoney(totals.points_discount)}</span>
            </div>
          ) : null}
          <div className="flex justify-between font-semibold">
            <span>Tổng</span>
            <span>{formatVnd(totals.total)}</span>
          </div>
          {target.deposit ? (
            <div className="flex justify-between">
              <span>Đã cọc</span>
              <span>-{formatVnd(Math.min(target.deposit, totals.total))}</span>
            </div>
          ) : null}
          <div className="flex items-baseline justify-between">
            <span className="font-semibold">Còn thu</span>
            <span className="font-display text-xl font-bold">{formatVnd(due)}</span>
          </div>
        </div>
        {excess ? (
          <div className="flex flex-col gap-2 rounded-btn border border-warn bg-warn-soft p-3">
            <div className="text-sm font-semibold text-warn">Cọc lớn hơn tổng đơn — trả lại khách {formatVnd(excess)}</div>
            <Seg value={excessRefund} onChange={setExcessRefund} options={[{ value: 'cash', label: 'Trả tiền mặt' }, { value: 'ck', label: 'Chuyển khoản' }]} />
          </div>
        ) : null}
        {!shift ? <InfoBox tone="warn">Chưa mở ca — chưa thu tiền được.</InfoBox> : null}
        {error ? <InfoBox tone="danger">{error}</InfoBox> : null}
        {due > 0 ? (
          <PayForm due={due} orderId={target.order_id} busy={busy || !shift} onPay={pay} />
        ) : (
          <Button variant="primary" size="lg" block disabled={busy || !shift} onClick={() => pay({ method: 'cash', received: 0 })}>
            {busy ? 'Đang ghi…' : 'Đã cọc đủ · Hoàn tất'}
          </Button>
        )}
      </div>
    </Modal>
  );
}

/** Hủy món trên bàn đang mở / đơn hẹn chưa thanh toán. Món đã gửi bếp: chọn Cộng lại kho / Ghi hàng bỏ. */
export function VoidItemsModal({ orderId, title, lines, sent, onClose, onDone }: { orderId: string; title: string; lines: CartLine[]; sent: boolean; onClose: () => void; onDone: () => void }) {
  const [picked, setPicked] = useState<string[]>([]);
  const [reason, setReason] = useState('');
  const [stock, setStock] = useState<'back' | 'waste'>('back');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const chosen = lines.filter((l) => picked.includes(l.id));
  const amount = chosen.reduce((a, l) => a + lineAmount(l), 0);
  const submit = async () => {
    setBusy(true);
    setError(null);
    const key = uuidv7();
    const desc = chosen.map((l) => `${l.item_name} ${l.unit_name} x${l.qty}`).join(', ');
    try {
      const r = await withApproval(`Hủy món: ${desc} — ${reason.trim()} · ${formatVnd(amount)}`.slice(0, 200), (token) =>
        api('POST', `/orders/${orderId}/void`, { reason: reason.trim(), stock_mode: stock, refund_mode: 'none', item_ids: picked }, { idempotencyKey: key, approverToken: token }),
      );
      if (r) {
        toast(`${title}: đã hủy ${chosen.length} món`);
        refreshOrderLists();
        onDone();
      }
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Modal
      title={`Hủy món · ${title}`}
      onClose={onClose}
      footer={
        <Button variant="danger" size="lg" block disabled={busy || !picked.length || !reason.trim()} onClick={submit}>
          {busy ? 'Đang gửi…' : `Hủy ${picked.length} món · ${formatVnd(amount)}`}
        </Button>
      }
    >
      <div className="flex flex-col gap-3">
        {sent ? <InfoBox tone="warn">Món đã gửi bếp — cần PIN Quản lý/Chủ duyệt.</InfoBox> : null}
        <div className="flex flex-col">
          {lines.map((l) => (
            <label key={l.id} className="flex min-h-[44px] cursor-pointer items-center gap-3 rounded-btn px-2 hover:bg-surface-2">
              <input type="checkbox" className="h-5 w-5 accent-[var(--accent)]" checked={picked.includes(l.id)} onChange={() => setPicked((cur) => (cur.includes(l.id) ? cur.filter((x) => x !== l.id) : [...cur, l.id]))} />
              <span className="flex-1">
                {l.qty}× {l.item_name} <span className="text-muted">{l.unit_name}</span>
              </span>
              <span>{formatMoney(lineAmount(l))}</span>
            </label>
          ))}
        </div>
        <Field label="Lý do (bắt buộc)">
          <Input value={reason} maxLength={150} onChange={(e) => setReason(e.target.value)} placeholder="VD: khách đổi ý" />
        </Field>
        {sent ? (
          <Field label="Hàng">
            <Seg value={stock} onChange={setStock} options={[{ value: 'back', label: 'Cộng lại kho' }, { value: 'waste', label: 'Ghi hàng bỏ' }]} />
          </Field>
        ) : null}
        {error ? <InfoBox tone="danger">{error}</InfoBox> : null}
      </div>
    </Modal>
  );
}
