/**
 * Form tạo đơn hẹn (features/preorder.md "Tạo đơn hẹn") và đơn Grab/Shopee (features/delivery.md "Luồng đơn Grab/Shopee").
 * Món lấy từ giỏ hàng; tổng tiền tính bằng hàm thuần dùng chung với server (BTECH-04).
 */
import { useMemo, useState } from 'react';
import { BUSINESS_UTC_OFFSET_MS, formatClock, formatDateTime, formatMoney, formatVnd, phoneSchema, uuidv7, type CartLine, type PaymentInput } from '@pos/shared';
import { Button, Field, InfoBox, Input, Modal, Seg, toast } from '../../design-system/components';
import { api, ApiError, errorMessage } from '../../shared/api';
import type { CustomerRow } from '../../shared/db';
import { deliveryLabel, refreshPreorders } from './orders';
import { PayForm } from './PayForm';
import { cartLines, cartTotals, clearCart, totalsFor, usePos } from './store';
import { refreshCatalog, sendCartMirror } from './sync';

const lineInputs = (lines: CartLine[]) => lines.map((l) => ({ id: l.id, item_id: l.item_id, unit_id: l.unit_id, qty: l.qty, option_ids: l.options.map((o) => o.id), note: l.note }));

/** Giờ VN ↔ ô datetime-local (ARC-07: giờ kinh doanh cố định UTC+7, không phụ thuộc múi giờ máy). */
const toLocalInput = (ms: number) => new Date(ms + BUSINESS_UTC_OFFSET_MS).toISOString().slice(0, 16);
const fromLocalInput = (v: string) => (v ? Date.parse(`${v}:00.000Z`) - BUSINESS_UTC_OFFSET_MS : NaN);

function defaultPickup(): number {
  // Mặc định 1 giờ sau, làm tròn 15 phút.
  const q = 15 * 60_000;
  return Math.ceil((Date.now() + 3600_000) / q) * q;
}

function Summary({ lines }: { lines: CartLine[] }) {
  return (
    <div className="rounded-btn bg-surface-2 px-3 py-2 text-sm">
      {lines.map((l) => (
        <div key={l.id} className="flex justify-between gap-2">
          <span>
            {l.qty}× {l.item_name} {l.unit_name}
          </span>
          <span>{formatMoney((l.unit_price + l.options.reduce((a, o) => a + o.extra_price, 0)) * l.qty)}</span>
        </div>
      ))}
    </div>
  );
}

// ---------------------------------------------------------------- Đơn hẹn
export function PreorderFormModal({ onClose }: { onClose: () => void }) {
  const catalog = usePos((s) => s.catalog);
  const lines = usePos((s) => s.lines);
  const shift = usePos((s) => s.shift);
  const [id, setId] = useState(() => uuidv7());
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [customerId, setCustomerId] = useState<string | null>(null);
  const [pickup, setPickup] = useState(() => toLocalInput(defaultPickup()));
  const [note, setNote] = useState('');
  const [depMode, setDepMode] = useState<'none' | 'deposit'>('none');
  const [depAmount, setDepAmount] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const pickupMs = fromLocalInput(pickup);
  // Server tính giá dự kiến theo giờ hẹn, không KM thành viên (KM/điểm áp lại khi khách lấy).
  const totals = useMemo(() => totalsFor(catalog, lines, { at: Number.isFinite(pickupMs) ? pickupMs : Date.now(), channel: 'preorder', customer: null, milestone: false }), [catalog, lines, pickupMs]);
  const phoneOk = !phone || phoneSchema.safeParse(phone).success;
  const pickupOk = Number.isFinite(pickupMs) && pickupMs > Date.now();
  const depOk = depMode === 'none' || (depAmount != null && depAmount > 0 && depAmount <= totals.total);
  const ready = !!name.trim() && phoneOk && pickupOk && lines.length > 0 && depOk;

  const lookup = async () => {
    if (!phoneSchema.safeParse(phone).success) return;
    try {
      const r = await api<{ customer: CustomerRow | null }>('GET', `/customers/lookup?phone=${phone}`);
      setCustomerId(r.customer?.id ?? null);
      if (r.customer?.name && !name.trim()) setName(r.customer.name);
      if (!r.customer) toast('SĐT chưa là thành viên — vẫn tạo đơn bình thường');
    } catch (e) {
      toast(errorMessage(e), 'danger');
    }
  };

  const submit = async (payment: PaymentInput | null) => {
    if (!ready) return;
    setBusy(true);
    setError(null);
    const deposit = payment && depAmount ? (payment.method === 'cash' ? { method: 'cash' as const, amount: depAmount, received: payment.received } : { method: 'qr' as const, amount: depAmount }) : null;
    try {
      const r = await api<{ order: { code: string; pickup_at: string; deposit: number }; change: number | null }>(
        'POST',
        '/preorders',
        {
          id,
          created_at: new Date().toISOString(),
          type: 'preorder',
          customer_name: name.trim(),
          phone: phone || null,
          customer_id: customerId,
          pickup_at: new Date(pickupMs).toISOString(),
          note: note.trim(),
          lines: lineInputs(lines),
          deposit,
          expected: { subtotal: totals.subtotal, total: totals.total },
          offline: false,
        },
        { idempotencyKey: id },
      );
      clearCart();
      sendCartMirror();
      toast(`Đã tạo đơn hẹn #${r.order.code} · lấy ${formatClock(Date.parse(r.order.pickup_at))}${r.order.deposit ? ` · cọc ${formatVnd(r.order.deposit)}` : ''}${r.change ? ` · thối ${formatVnd(r.change)}` : ''}`, 'default', 6000);
      void refreshPreorders().catch(() => undefined);
      onClose();
    } catch (e) {
      setError(errorMessage(e));
      // Lỗi nghiệp vụ được server ghi lại theo Idempotency-Key → lần gửi sau dùng mã đơn mới.
      if (e instanceof ApiError) setId(uuidv7());
      if (e instanceof ApiError && e.code === 'TOTAL_MISMATCH') void refreshCatalog().catch(() => undefined);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal title={`Đơn hẹn · ${formatVnd(totals.total)}`} onClose={onClose} wide>
      <div className="flex flex-col gap-3">
        <Summary lines={lines} />
        {totals.discount ? <div className="text-sm text-accent">{totals.discount.label} (theo giờ hẹn): -{formatMoney(totals.discount.amount)}</div> : null}
        <div className="grid grid-cols-2 gap-3 max-[520px]:grid-cols-1">
          <Field label="Tên khách (bắt buộc)">
            <Input value={name} maxLength={60} onChange={(e) => setName(e.target.value)} autoFocus placeholder="VD: Chị Lan" />
          </Field>
          <Field label="SĐT" hint={!phoneOk ? <span className="text-danger">SĐT phải gồm 10 số, bắt đầu bằng 0</span> : customerId ? 'Thành viên — tích điểm khi thanh toán' : undefined}>
            <div className="flex gap-2">
              <Input inputMode="tel" maxLength={10} value={phone} onChange={(e) => (setPhone(e.target.value.replace(/\D/g, '')), setCustomerId(null))} />
              <Button disabled={!phone || !phoneOk} onClick={lookup}>Tra</Button>
            </div>
          </Field>
          <Field label="Ngày giờ lấy" hint={!pickupOk ? <span className="text-danger">Giờ hẹn phải sau bây giờ</span> : formatDateTime(pickupMs)}>
            <Input type="datetime-local" value={pickup} onChange={(e) => setPickup(e.target.value)} />
          </Field>
          <Field label="Ghi chú">
            <Input value={note} maxLength={200} onChange={(e) => setNote(e.target.value)} placeholder="VD: Chặt sẵn, để riêng 2 hộp" />
          </Field>
        </div>
        <Field label="Đặt cọc (tùy chọn)">
          <Seg value={depMode} onChange={(v) => (setDepMode(v), setDepAmount(null))} options={[{ value: 'none', label: 'Không cọc' }, { value: 'deposit', label: 'Đặt cọc / trả trước' }]} />
        </Field>
        {depMode === 'deposit' ? (
          <>
            <div className="flex gap-2">
              <Input num inputMode="numeric" placeholder="Số tiền cọc" value={depAmount == null ? '' : formatMoney(depAmount)} onChange={(e) => setDepAmount(e.target.value ? Number(e.target.value.replace(/\D/g, '')) : null)} />
              <Button onClick={() => setDepAmount(totals.total)}>Trả trước toàn bộ</Button>
            </div>
            {depAmount != null && depAmount > totals.total ? <InfoBox tone="danger">Tiền cọc không quá tổng đơn.</InfoBox> : null}
            {!shift ? <InfoBox tone="warn">Chưa mở ca — chưa thu cọc được.</InfoBox> : null}
          </>
        ) : null}
        {error ? <InfoBox tone="danger">{error}</InfoBox> : null}
        {depMode === 'deposit' && depOk && ready && shift ? (
          <PayForm key={`${id}:${depAmount}`} due={depAmount!} orderId={id} busy={busy} methods={['cash', 'qr']} onPay={(p) => void submit(p)} confirmLabel="Thu cọc & tạo đơn hẹn" />
        ) : null}
        {depMode === 'none' ? (
          <Button variant="primary" size="lg" block disabled={busy || !ready} onClick={() => void submit(null)}>
            {busy ? 'Đang ghi…' : 'Tạo đơn hẹn'}
          </Button>
        ) : null}
        <InfoBox tone="neutral">Chưa in phiếu bếp, chưa trừ kho — bấm "Gửi bếp" ở tab Đơn hẹn khi chuẩn bị (thường lúc nhắc 30 phút trước giờ hẹn).</InfoBox>
      </div>
    </Modal>
  );
}

// ---------------------------------------------------------------- Grab / Shopee
export function DeliveryFormModal({ onClose }: { onClose: () => void }) {
  const s = usePos();
  const totals = useMemo(() => cartTotals(s), [s.lines, s.catalog, s.orderType, s.source]); // eslint-disable-line react-hooks/exhaustive-deps
  const [id, setId] = useState(() => uuidv7());
  const [appCode, setAppCode] = useState('');
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [address, setAddress] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const source = s.source;
  const phoneDigits = phone.replace(/\D/g, '');
  const phoneBad = phoneDigits.length > 0 && !/^0\d{9}$/.test(phoneDigits);

  const submit = async () => {
    setBusy(true);
    setError(null);
    try {
      const st = usePos.getState();
      const r = await api<{ order: { id: string; code: string; total: number }; print_jobs: Array<{ id: string; type: string }> }>(
        'POST',
        '/orders',
        {
          id,
          created_at: new Date().toISOString(),
          type: 'delivery',
          source,
          app_code: appCode.trim(),
          customer_name: name.trim() || null,
          phone: phoneDigits || null,
          address: address.trim() || null,
          lines: lineInputs(st.lines),
          expected: { subtotal: totals.subtotal, total: totals.total },
          offline: false,
        },
        { idempotencyKey: id },
      );
      const summary = st.lines.map((l) => `${l.qty}× ${l.item_name} ${l.unit_name}`).join(', ');
      clearCart();
      sendCartMirror();
      // Chờ shipper: hiện ở danh sách bếp, xong thì bấm "Đã giao shipper" (delivery.md bước 5).
      usePos.setState((x) => ({
        kitchen: [...x.kitchen, { order_id: r.order.id, queue_no: null, code: r.order.code, summary, at: Date.now(), label: deliveryLabel(source, appCode.trim()) }],
        printCard: { order_id: r.order.id, code: r.order.code, jobs: r.print_jobs.map((j) => ({ id: j.id, type: j.type, status: 'pending' as const })), at: Date.now() },
      }));
      toast(`Đã tạo đơn ${source} #${appCode.trim()} · ${formatVnd(r.order.total)} · in phiếu bếp`);
      onClose();
    } catch (e) {
      setError(errorMessage(e));
      if (e instanceof ApiError) setId(uuidv7());
      if (e instanceof ApiError && e.code === 'TOTAL_MISMATCH') void refreshCatalog().catch(() => undefined);
    } finally {
      setBusy(false);
    }
  };

  const lines = useMemo(() => cartLines(s), [s.lines, s.catalog, s.orderType, source]); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <Modal
      title={`${source} · ${formatVnd(totals.total)}`}
      onClose={onClose}
      footer={
        <Button variant="primary" size="lg" block disabled={busy || !appCode.trim() || phoneBad || !s.lines.length} onClick={submit}>
          {busy ? 'Đang ghi…' : 'Tạo đơn & in phiếu bếp'}
        </Button>
      }
    >
      <div className="flex flex-col gap-3">
        <Summary lines={lines} />
        {totals.discount ? <div className="text-sm text-accent">{totals.discount.label}: -{formatMoney(totals.discount.amount)}</div> : null}
        <Field label={`Mã đơn trên ${source} (bắt buộc)`}>
          <Input value={appCode} maxLength={40} onChange={(e) => setAppCode(e.target.value)} autoFocus />
        </Field>
        <Field label="Tên khách">
          <Input value={name} maxLength={60} onChange={(e) => setName(e.target.value)} />
        </Field>
        <Field label="SĐT khách">
          <Input value={phone} inputMode="tel" maxLength={14} onChange={(e) => setPhone(e.target.value)} />
        </Field>
        {phoneBad ? <div className="text-sm text-danger">SĐT phải 10 số, bắt đầu bằng 0</div> : null}
        <Field label="Địa chỉ giao">
          <Input value={address} maxLength={200} onChange={(e) => setAddress(e.target.value)} />
        </Field>
        <InfoBox tone="neutral">Thanh toán: {source} (app trả) — không thu tiền, không vào két. Không in hóa đơn cho khách, chỉ in phiếu bếp.</InfoBox>
        {error ? <InfoBox tone="danger">{error}</InfoBox> : null}
      </div>
    </Modal>
  );
}
