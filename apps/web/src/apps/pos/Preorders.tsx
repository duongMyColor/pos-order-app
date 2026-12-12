/**
 * Tab "Đơn hẹn" (features/preorder.md "Trên POS", pos-order.md loại 3; CMP-P-19 PreorderCard).
 * Sắp theo giờ hẹn. Trạng thái (DESIGN 3.5): Đã đặt → Đã cọc → Sẵn sàng giao → Hoàn tất / Hủy.
 * Badge: xanh lá Đã đặt / Đã cọc · xanh dương Sẵn sàng giao · xám Quá giờ (quá giờ hẹn 15 phút chưa lấy).
 * Gửi bếp = in phiếu bếp + trừ kho. Hủy đơn cần PIN QL, hoàn cọc (ưu tiên chuyển khoản).
 */
import clsx from 'clsx';
import { useEffect, useState } from 'react';
import { BUSINESS_UTC_OFFSET_MS, businessDate, formatClock, formatDateTime, formatMoney, formatVnd, LIMITS, phoneSchema, uuidv7 } from '@pos/shared';
import { Button, EmptyState, Field, InfoBox, Input, Modal, Pill, Seg, toast } from '../../design-system/components';
import { api, errorMessage } from '../../shared/api';
import { withApproval } from './Approve';
import { SettleModal, VoidItemsModal } from './OrderOps';
import { activePreorders, refreshPreorders } from './orders';
import { hasPerm, usePos, type PreorderRow } from './store';

function useTick(ms = 30_000) {
  const [, set] = useState(0);
  useEffect(() => {
    const t = setInterval(() => set((x) => x + 1), ms);
    return () => clearInterval(t);
  }, [ms]);
}

const pickupMs = (p: PreorderRow) => (p.pickup_at ? Date.parse(p.pickup_at) : NaN);
const isActive = (p: PreorderRow) => p.stage !== 'done' && p.stage !== 'cancelled';
const isLate = (p: PreorderRow) => isActive(p) && (p.late || Date.now() > pickupMs(p) + LIMITS.PREORDER_LATE_MINUTES * 60_000);
const isSoon = (p: PreorderRow) => isActive(p) && !isLate(p) && pickupMs(p) - Date.now() <= LIMITS.PREORDER_REMIND_MINUTES * 60_000;

const STAGE: Record<PreorderRow['stage'], { tone: 'ready' | 'new' | 'served' | 'danger'; label: string }> = {
  booked: { tone: 'ready', label: 'Đã đặt' },
  deposited: { tone: 'ready', label: 'Đã cọc' },
  ready: { tone: 'new', label: 'Sẵn sàng giao' },
  done: { tone: 'served', label: 'Hoàn tất' },
  cancelled: { tone: 'danger', label: 'Đã hủy' },
};

function when(p: PreorderRow): string {
  const t = pickupMs(p);
  if (!Number.isFinite(t)) return '—';
  return businessDate(t) === businessDate(Date.now()) ? formatClock(t) : formatDateTime(t);
}

const lineAmount = (l: PreorderRow['lines'][number]) => (l.unit_price + l.options.reduce((a, o) => a + o.extra_price, 0)) * l.qty;

function PreorderCard({ p, onAction }: { p: PreorderRow; onAction: (p: PreorderRow, a: Action) => void }) {
  const [busy, setBusy] = useState(false);
  const late = isLate(p);
  const soon = isSoon(p);
  const active = isActive(p);
  const st = STAGE[p.stage];
  const remaining = Math.max(0, p.total - p.deposit);

  const post = async (path: 'kitchen' | 'ready', ok: string) => {
    setBusy(true);
    try {
      await api('POST', `/orders/${p.id}/${path}`);
      toast(ok);
      void refreshPreorders().catch(() => undefined);
    } catch (e) {
      toast(errorMessage(e), 'danger');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className={clsx('flex flex-col gap-2 rounded border-2 bg-surface p-3', late ? 'border-muted' : p.stage === 'ready' ? 'border-info' : 'border-line', !active && 'opacity-70')}>
      <div className="flex flex-wrap items-center gap-2">
        <span className="font-display text-lg font-bold">
          {when(p)} · {p.customer_name ?? 'Khách'}
        </span>
        <span className="text-sm text-muted">#{p.code}</span>
        <Pill tone={st.tone}>{st.label}</Pill>
        {late ? <Pill tone="served">Quá giờ</Pill> : null}
        {soon ? <Pill tone="low">Sắp tới giờ</Pill> : null}
        {p.kitchen_at && p.stage !== 'ready' && active ? <Pill tone="cooking">Đã gửi bếp</Pill> : null}
      </div>
      {late ? <div className="text-sm font-semibold">Quá giờ hẹn {LIMITS.PREORDER_LATE_MINUTES} phút chưa lấy — gọi khách{p.phone ? `: ${p.phone}` : ''}</div> : p.phone ? <div className="text-sm text-muted">SĐT: {p.phone}</div> : null}
      <div className="text-sm">
        {p.lines.map((l) => (
          <div key={l.id} className="flex justify-between gap-2">
            <span>
              {l.qty}× {l.item_name} <span className="text-muted">{l.unit_name}</span>
              {l.unit_price === 0 && !l.options.length ? <Pill tone="ready" className="ml-1">KM tặng</Pill> : null}
            </span>
            <span>{formatMoney(lineAmount(l))}</span>
          </div>
        ))}
      </div>
      {p.note ? <div className="text-sm text-muted">Ghi chú: {p.note}</div> : null}
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <span className="text-sm">
          Tổng <b>{formatVnd(p.total)}</b>
          {p.deposit ? (
            <>
              {' '}· Đã cọc <b>{formatVnd(p.deposit)}</b>
              {p.deposit_method ? ` (${p.deposit_method === 'qr' ? 'QR' : 'tiền mặt'})` : ''} · Còn <b>{formatVnd(remaining)}</b>
            </>
          ) : null}
        </span>
      </div>
      {active ? (
        <div className="flex flex-wrap gap-2">
          {!p.kitchen_at ? (
            <Button variant="primary" disabled={busy} onClick={() => post('kitchen', `Đã gửi bếp đơn hẹn #${p.code}`)}>
              Gửi bếp
            </Button>
          ) : null}
          {p.kitchen_at && p.stage !== 'ready' ? (
            <Button variant="primary" disabled={busy} onClick={() => post('ready', `Đơn hẹn #${p.code} sẵn sàng giao`)}>
              Sẵn sàng
            </Button>
          ) : null}
          {p.stage === 'ready' ? (
            <Button variant="primary" onClick={() => onAction(p, 'pay')}>
              Thu tiền & giao {formatVnd(remaining)}
            </Button>
          ) : null}
          {hasPerm('pos.preorder') === 'yes' ? <Button onClick={() => onAction(p, 'edit')}>Sửa</Button> : null}
          <Button disabled={!p.lines.length} onClick={() => onAction(p, 'void')}>Hủy món</Button>
          <Button variant="danger" onClick={() => onAction(p, 'cancel')}>Hủy đơn</Button>
        </div>
      ) : null}
    </div>
  );
}

type Action = 'pay' | 'edit' | 'void' | 'cancel';

const toLocalInput = (ms: number) => new Date(ms + BUSINESS_UTC_OFFSET_MS).toISOString().slice(0, 16);
const fromLocalInput = (v: string) => (v ? Date.parse(`${v}:00.000Z`) - BUSINESS_UTC_OFFSET_MS : NaN);

function EditModal({ p, onClose }: { p: PreorderRow; onClose: () => void }) {
  const [name, setName] = useState(p.customer_name ?? '');
  const [phone, setPhone] = useState(p.phone ?? '');
  const [pickup, setPickup] = useState(() => (p.pickup_at ? toLocalInput(Date.parse(p.pickup_at)) : ''));
  const [note, setNote] = useState(p.note ?? '');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const phoneOk = !phone || phoneSchema.safeParse(phone).success;
  const ms = fromLocalInput(pickup);
  const save = async () => {
    setBusy(true);
    setError(null);
    try {
      await api('PATCH', `/preorders/${p.id}`, { customer_name: name.trim(), phone: phone || null, note: note.trim(), ...(Number.isFinite(ms) ? { pickup_at: new Date(ms).toISOString() } : {}) });
      toast(`Đã sửa đơn hẹn #${p.code}`);
      void refreshPreorders().catch(() => undefined);
      onClose();
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Modal
      title={`Sửa đơn hẹn #${p.code}`}
      onClose={onClose}
      footer={
        <Button variant="primary" size="lg" block disabled={busy || !name.trim() || !phoneOk || !Number.isFinite(ms)} onClick={save}>
          Lưu
        </Button>
      }
    >
      <div className="flex flex-col gap-3">
        <Field label="Tên khách">
          <Input value={name} maxLength={60} onChange={(e) => setName(e.target.value)} />
        </Field>
        <Field label="SĐT" hint={!phoneOk ? <span className="text-danger">SĐT phải gồm 10 số, bắt đầu bằng 0</span> : undefined}>
          <Input inputMode="tel" maxLength={10} value={phone} onChange={(e) => setPhone(e.target.value.replace(/\D/g, ''))} />
        </Field>
        <Field label="Ngày giờ lấy">
          <Input type="datetime-local" value={pickup} onChange={(e) => setPickup(e.target.value)} />
        </Field>
        <Field label="Ghi chú">
          <Input value={note} maxLength={200} onChange={(e) => setNote(e.target.value)} />
        </Field>
        {error ? <InfoBox tone="danger">{error}</InfoBox> : null}
      </div>
    </Modal>
  );
}

/** Hủy đơn hẹn (pos.preCancel — cần PIN QL): hoàn cọc ưu tiên chuyển khoản, hoặc không hoàn (giữ cọc theo thỏa thuận). */
function CancelModal({ p, onClose }: { p: PreorderRow; onClose: () => void }) {
  const [reason, setReason] = useState('');
  const [refund, setRefund] = useState<'ck' | 'cash' | 'none'>('ck');
  const [stock, setStock] = useState<'back' | 'waste'>('back');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [key] = useState(() => uuidv7());
  const sent = !!p.kitchen_at;
  const submit = async () => {
    setBusy(true);
    setError(null);
    try {
      const refundMode = p.deposit > 0 ? refund : 'none';
      const desc = `Hủy đơn hẹn #${p.code} · ${p.customer_name ?? ''}${p.deposit ? ` · cọc ${formatVnd(p.deposit)}` : ''} · ${reason.trim()}`.slice(0, 200);
      const r = await withApproval(desc, (token) =>
        api('POST', `/orders/${p.id}/void`, { reason: reason.trim(), stock_mode: sent ? stock : 'back', refund_mode: refundMode }, { idempotencyKey: key, approverToken: token }),
      );
      if (r) {
        toast(`Đã hủy đơn hẹn #${p.code}${refundMode !== 'none' ? ` · hoàn cọc ${formatVnd(p.deposit)}` : ''}`);
        void refreshPreorders().catch(() => undefined);
        onClose();
      }
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Modal
      title={`Hủy đơn hẹn #${p.code}`}
      onClose={onClose}
      footer={
        <Button variant="danger" size="lg" block disabled={busy || !reason.trim()} onClick={submit}>
          {busy ? 'Đang gửi…' : 'Hủy đơn hẹn'}
        </Button>
      }
    >
      <div className="flex flex-col gap-3">
        <InfoBox tone="warn">Hủy đơn hẹn cần PIN Quản lý/Chủ.</InfoBox>
        <Field label="Lý do (bắt buộc)">
          <Input value={reason} maxLength={150} onChange={(e) => setReason(e.target.value)} autoFocus />
        </Field>
        {p.deposit > 0 ? (
          <Field label={`Tiền cọc ${formatVnd(p.deposit)}`}>
            <Seg
              value={refund}
              onChange={setRefund}
              options={[
                { value: 'ck', label: 'Hoàn chuyển khoản' },
                { value: 'cash', label: 'Hoàn tiền mặt' },
                { value: 'none', label: 'Không hoàn' },
              ]}
            />
          </Field>
        ) : null}
        {sent ? (
          <Field label="Hàng (đã gửi bếp)">
            <Seg value={stock} onChange={setStock} options={[{ value: 'back', label: 'Cộng lại kho' }, { value: 'waste', label: 'Ghi hàng bỏ' }]} />
          </Field>
        ) : null}
        {error ? <InfoBox tone="danger">{error}</InfoBox> : null}
      </div>
    </Modal>
  );
}

export function PreordersScreen({ onGoSell }: { onGoSell: () => void }) {
  const rows = usePos((s) => s.preorders);
  const [act, setAct] = useState<{ id: string; a: Action } | null>(null);
  const [showDone, setShowDone] = useState(false);
  useTick();
  useEffect(() => {
    void refreshPreorders().catch((e) => toast(errorMessage(e), 'danger'));
  }, []);
  const sorted = [...(rows ?? [])].sort((a, b) => pickupMs(a) - pickupMs(b));
  const active = activePreorders(sorted);
  const closed = sorted.filter((p) => !isActive(p));
  const cur = act ? sorted.find((p) => p.id === act.id) ?? null : null;
  const canCreate = hasPerm('pos.preorder') === 'yes';

  const newPreorder = () => {
    usePos.setState({ orderType: 'preorder', tableSel: null, customer: null, isDineIn: false });
    onGoSell();
  };

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="m-0 text-lg font-bold">Đơn hẹn đang chờ ({active.length})</h2>
        {canCreate ? (
          <Button variant="primary" onClick={newPreorder}>
            + Tạo đơn hẹn
          </Button>
        ) : null}
      </div>
      {rows === null ? <EmptyState>Đang tải…</EmptyState> : !active.length ? <EmptyState>Không có đơn hẹn đang chờ</EmptyState> : null}
      <div className="grid grid-cols-[repeat(auto-fill,minmax(320px,1fr))] gap-3">
        {active.map((p) => (
          <PreorderCard key={p.id} p={p} onAction={(x, a) => setAct({ id: x.id, a })} />
        ))}
      </div>
      {closed.length ? (
        <>
          <Button variant="ghost" className="self-start" onClick={() => setShowDone((v) => !v)}>
            {showDone ? 'Ẩn' : 'Xem'} đơn đã hoàn tất / đã hủy ({closed.length})
          </Button>
          {showDone ? (
            <div className="grid grid-cols-[repeat(auto-fill,minmax(320px,1fr))] gap-3">
              {closed.map((p) => (
                <PreorderCard key={p.id} p={p} onAction={() => undefined} />
              ))}
            </div>
          ) : null}
        </>
      ) : null}
      {cur && act?.a === 'pay' ? (
        <SettleModal
          target={{ kind: 'preorder', order_id: cur.id, code: cur.code, title: `Đơn hẹn #${cur.code}`, lines: cur.lines, deposit: cur.deposit, customer_phone: cur.customer_id ? cur.phone : null }}
          onClose={() => setAct(null)}
          onDone={() => setAct(null)}
        />
      ) : null}
      {cur && act?.a === 'edit' ? <EditModal p={cur} onClose={() => setAct(null)} /> : null}
      {cur && act?.a === 'void' ? <VoidItemsModal orderId={cur.id} title={`Đơn hẹn #${cur.code}`} lines={cur.lines} sent={!!cur.kitchen_at} onClose={() => setAct(null)} onDone={() => setAct(null)} /> : null}
      {cur && act?.a === 'cancel' ? <CancelModal p={cur} onClose={() => setAct(null)} /> : null}
    </div>
  );
}
