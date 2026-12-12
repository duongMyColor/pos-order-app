/**
 * CMP-P-13 PaymentModal — features/payment.md: Tiền mặt / Chuyển khoản QR / Tiền mặt + QR.
 * QR: NV bấm "Đã nhận đủ" khi loa/app ngân hàng báo (PAY-03); webhook chỉ để đối soát.
 * Mất mạng: chỉ thu tiền mặt (OFF-01).
 */
import clsx from 'clsx';
import { useEffect, useMemo, useState } from 'react';
import { buildVietQr, changeDue, formatMoney, formatVnd, paymentCode, quickCashOptions, uuidv7, type PaymentInput } from '@pos/shared';
import { Button, InfoBox, Input, Modal, toast } from '../../design-system/components';
import { errorMessage } from '../../shared/api';
import { QrCode } from '../../shared/qr';
import { cartTotals, clearCart, usePos } from './store';
import { sendCartMirror, sendHub, submitOrder } from './sync';

type Method = 'cash' | 'qr' | 'mix';

export function PaymentModal({ onClose }: { onClose: () => void }) {
  const s = usePos();
  const totals = useMemo(() => cartTotals(s), [s.lines, s.customer, s.isDineIn, s.online, s.catalog]); // eslint-disable-line react-hooks/exhaustive-deps
  const total = totals.total;
  const store = s.catalog!.store;
  const qrReady = !!(store.bank_bin && store.bank_account);
  const [orderId] = useState(() => uuidv7());
  const code = paymentCode(orderId);
  const [method, setMethod] = useState<Method>('cash');
  const [received, setReceived] = useState<number | null>(null);
  const [qrAmount, setQrAmount] = useState<number | null>(null);
  const [qrConfirmed, setQrConfirmed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const qrValue = method === 'qr' ? total : method === 'mix' ? qrAmount ?? 0 : 0;
  const qrString = useMemo(
    () => (qrReady && qrValue > 0 ? buildVietQr({ bankBin: store.bank_bin!, accountNo: store.bank_account!, amount: qrValue, content: code }) : null),
    [qrReady, qrValue, store.bank_bin, store.bank_account, code],
  );
  const cashDue = method === 'cash' ? total : method === 'mix' ? total - (qrAmount ?? 0) : 0;
  const change = received != null ? changeDue(cashDue, received) : null;
  const bank = s.bankNotice && s.bankNotice.code === code ? s.bankNotice : null;

  // Hiện QR trên màn khách (payment.qr_shown).
  useEffect(() => {
    if (qrString && (method === 'qr' || (method === 'mix' && !qrConfirmed))) sendHub({ type: 'payment.qr_shown', data: { qr: qrString, amount: qrValue, code } });
    else sendCartMirror();
  }, [qrString, method, qrConfirmed, qrValue, code]);

  const pay = async (payment: PaymentInput) => {
    setBusy(true);
    setError(null);
    try {
      const r = await submitOrder(payment, orderId);
      const lines = usePos.getState().lines;
      const summary = lines.map((l) => `${l.qty}× ${l.item_name} ${l.unit_name}`).join(', ');
      clearCart();
      usePos.setState((st) => ({
        kitchen: [...st.kitchen, { order_id: orderId, queue_no: r.queue_no, code: r.code ?? '', summary, at: Date.now() }],
        printCard: r.result ? { order_id: orderId, code: r.result.order.code, jobs: r.result.print_jobs.map((j) => ({ id: j.id, type: j.type, status: 'pending' as const })), at: Date.now() } : st.printCard,
      }));
      if (r.offline) {
        toast(`Mất mạng: đơn số ${r.queue_no} lưu trên máy, sẽ gửi khi có mạng. Gọi miệng cho NV chặt.`, 'default', 6000);
      } else {
        toast(`Đã thu ${formatVnd(r.total)}${r.change ? ` · thối ${formatVnd(r.change)}` : ''} · Số ${r.queue_no ?? '—'}`);
      }
      onClose();
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  const cashBlock = (due: number) => (
    <div className="flex flex-col gap-3">
      <label className="flex flex-col gap-1.5">
        <span className="text-label font-semibold uppercase text-muted">Khách đưa</span>
        <Input num inputMode="numeric" autoFocus value={received == null ? '' : formatMoney(received)} onChange={(e) => setReceived(e.target.value ? Number(e.target.value.replace(/\D/g, '')) : null)} className="h-[52px] font-display text-2xl" />
      </label>
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        {quickCashOptions(due).map((v) => (
          <Button key={v} onClick={() => setReceived(v)} variant={received === v ? 'primary' : 'default'}>
            {v === due ? 'Đúng số' : formatMoney(v)}
          </Button>
        ))}
      </div>
      <div className="flex items-baseline justify-between rounded-btn bg-surface-2 px-3 py-2">
        <span className="font-semibold">Tiền thừa</span>
        <span className={clsx('font-display text-xl font-bold', change == null ? 'text-muted' : 'text-accent')}>{change == null ? (received ? 'Chưa đủ' : '—') : formatVnd(change)}</span>
      </div>
    </div>
  );

  const qrBlock = (amount: number) => (
    <div className="flex flex-col items-center gap-2">
      {qrString ? <QrCode text={qrString} size={180} /> : <InfoBox tone="danger">Chủ chưa cài tài khoản ngân hàng nhận QR.</InfoBox>}
      <div className="text-center">
        <div className="font-display text-xl font-bold">{formatVnd(amount)}</div>
        <div className="text-sm text-muted">Nội dung: <b>{code}</b></div>
      </div>
      {bank ? <InfoBox tone="info">Ngân hàng đã báo có {formatVnd(bank.amount)} — kiểm tra rồi bấm "Đã nhận đủ".</InfoBox> : null}
      <InfoBox tone="neutral">Chỉ bấm "Đã nhận đủ" khi loa/app ngân hàng báo tiền về. Không nhận ảnh chụp màn hình.</InfoBox>
    </div>
  );

  const offline = !s.online;
  return (
    <Modal title={`Thu tiền · ${formatVnd(total)}`} onClose={onClose} wide>
      <div className="flex flex-col gap-4">
        <div className="grid grid-cols-3 gap-2">
          {(
            [
              ['cash', 'Tiền mặt'],
              ['qr', 'Chuyển khoản QR'],
              ['mix', 'Tiền mặt + QR'],
            ] as const
          ).map(([m, label]) => (
            <button
              key={m}
              type="button"
              disabled={busy || (offline && m !== 'cash') || (m === 'mix' && qrConfirmed)}
              aria-pressed={method === m}
              onClick={() => (setMethod(m), setReceived(null), setQrAmount(null), setQrConfirmed(false))}
              className={clsx('min-h-[52px] rounded-btn border-2 font-semibold disabled:opacity-50', method === m ? 'border-accent bg-accent-soft text-accent' : 'border-line bg-surface')}
            >
              {label}
            </button>
          ))}
        </div>
        {offline ? <InfoBox tone="warn">Mất mạng: chỉ thu tiền mặt.</InfoBox> : null}

        {method === 'cash' ? cashBlock(total) : null}
        {method === 'qr' ? qrBlock(total) : null}
        {method === 'mix' ? (
          !qrConfirmed ? (
            <div className="flex flex-col gap-3">
              <label className="flex flex-col gap-1.5">
                <span className="text-label font-semibold uppercase text-muted">Số tiền chuyển khoản</span>
                <Input num inputMode="numeric" value={qrAmount == null ? '' : formatMoney(qrAmount)} onChange={(e) => setQrAmount(e.target.value ? Number(e.target.value.replace(/\D/g, '')) : null)} className="h-[52px] font-display text-2xl" />
              </label>
              <div className="grid grid-cols-4 gap-2">
                {[100_000, 200_000, 300_000, 500_000].map((v) => (
                  <Button key={v} disabled={v >= total} onClick={() => setQrAmount(v)} variant={qrAmount === v ? 'primary' : 'default'}>
                    {formatMoney(v)}
                  </Button>
                ))}
              </div>
              {qrAmount && qrAmount > 0 && qrAmount < total ? qrBlock(qrAmount) : null}
            </div>
          ) : (
            <>
              <InfoBox tone="info">
                Đã nhận QR {formatVnd(qrAmount ?? 0)}. Phần tiền mặt còn lại: <b>{formatVnd(cashDue)}</b>
              </InfoBox>
              {cashBlock(cashDue)}
            </>
          )
        ) : null}

        {error ? <InfoBox tone="danger">{error}</InfoBox> : null}

        {method === 'cash' ? (
          <Button variant="primary" size="lg" block disabled={busy || received == null || change == null} onClick={() => pay({ method: 'cash', received: received! })}>
            {busy ? 'Đang ghi…' : 'Xác nhận đã thu'}
          </Button>
        ) : null}
        {method === 'qr' ? (
          <Button variant="primary" size="lg" block disabled={busy || !qrString} onClick={() => pay({ method: 'qr' })}>
            {busy ? 'Đang ghi…' : 'Đã nhận đủ'}
          </Button>
        ) : null}
        {method === 'mix' && !qrConfirmed ? (
          <Button variant="primary" size="lg" block disabled={!qrString || !qrAmount || qrAmount >= total} onClick={() => setQrConfirmed(true)}>
            Đã nhận đủ phần QR
          </Button>
        ) : null}
        {method === 'mix' && qrConfirmed ? (
          <Button variant="primary" size="lg" block disabled={busy || received == null || change == null} onClick={() => pay({ method: 'mix', qr_amount: qrAmount!, received: received! })}>
            {busy ? 'Đang ghi…' : 'Xác nhận đã thu'}
          </Button>
        ) : null}
      </div>
    </Modal>
  );
}
