/**
 * Khối thu tiền dùng lại cho thanh toán bàn, phần còn lại đơn hẹn, tiền cọc (features/payment.md, CMP-P-13).
 * Giống PaymentModal của đơn quầy: Tiền mặt (nút mệnh giá nhanh + tiền thừa) / QR (NV bấm "Đã nhận đủ" — PAY-03) / Mặt + QR.
 * Mã QR dùng paymentCode(id đơn) — trùng mã server ghi ở Payment.qr_code để đối soát.
 */
import clsx from 'clsx';
import { useEffect, useMemo, useState } from 'react';
import { buildVietQr, changeDue, formatMoney, formatVnd, paymentCode, quickCashOptions, type PaymentInput } from '@pos/shared';
import { Button, InfoBox, Input } from '../../design-system/components';
import { QrCode } from '../../shared/qr';
import { usePos } from './store';
import { sendCartMirror, sendHub } from './sync';

type Method = 'cash' | 'qr' | 'mix';
const LABEL: Record<Method, string> = { cash: 'Tiền mặt', qr: 'Chuyển khoản QR', mix: 'Tiền mặt + QR' };

export function PayForm({ due, orderId, busy, onPay, methods = ['cash', 'qr', 'mix'], confirmLabel = 'Xác nhận đã thu' }: { due: number; orderId: string; busy: boolean; onPay: (p: PaymentInput) => void; methods?: Method[]; confirmLabel?: string }) {
  const store = usePos((s) => s.catalog!.store);
  const bankNotice = usePos((s) => s.bankNotice);
  const qrReady = !!(store.bank_bin && store.bank_account);
  const code = paymentCode(orderId);
  const [method, setMethod] = useState<Method>('cash');
  const [received, setReceived] = useState<number | null>(null);
  const [qrAmount, setQrAmount] = useState<number | null>(null);
  const [qrConfirmed, setQrConfirmed] = useState(false);

  const qrValue = method === 'qr' ? due : method === 'mix' ? qrAmount ?? 0 : 0;
  const qrString = useMemo(
    () => (qrReady && qrValue > 0 ? buildVietQr({ bankBin: store.bank_bin!, accountNo: store.bank_account!, amount: qrValue, content: code }) : null),
    [qrReady, qrValue, store.bank_bin, store.bank_account, code],
  );
  const cashDue = method === 'cash' ? due : method === 'mix' ? due - (qrAmount ?? 0) : 0;
  const change = received != null ? changeDue(cashDue, received) : null;
  const bank = bankNotice && bankNotice.code === code ? bankNotice : null;

  // Hiện QR trên màn khách (payment.qr_shown); thôi QR thì trả màn khách về giỏ hàng.
  useEffect(() => {
    if (qrString && (method === 'qr' || (method === 'mix' && !qrConfirmed))) sendHub({ type: 'payment.qr_shown', data: { qr: qrString, amount: qrValue, code } });
    else sendCartMirror();
  }, [qrString, method, qrConfirmed, qrValue, code]);
  useEffect(() => () => sendCartMirror(), []);

  const cashBlock = (amount: number) => (
    <div className="flex flex-col gap-3">
      <label className="flex flex-col gap-1.5">
        <span className="text-label font-semibold uppercase text-muted">Khách đưa</span>
        <Input num inputMode="numeric" value={received == null ? '' : formatMoney(received)} onChange={(e) => setReceived(e.target.value ? Number(e.target.value.replace(/\D/g, '')) : null)} className="h-[52px] font-display text-2xl" />
      </label>
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        {quickCashOptions(amount).map((v) => (
          <Button key={v} onClick={() => setReceived(v)} variant={received === v ? 'primary' : 'default'}>
            {v === amount ? 'Đúng số' : formatMoney(v)}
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

  return (
    <div className="flex flex-col gap-4">
      <div className={clsx('grid gap-2', methods.length === 3 ? 'grid-cols-3' : 'grid-cols-2')}>
        {methods.map((m) => (
          <button
            key={m}
            type="button"
            disabled={busy || (m === 'mix' && qrConfirmed)}
            aria-pressed={method === m}
            onClick={() => (setMethod(m), setReceived(null), setQrAmount(null), setQrConfirmed(false))}
            className={clsx('min-h-[52px] rounded-btn border-2 font-semibold disabled:opacity-50', method === m ? 'border-accent bg-accent-soft text-accent' : 'border-line bg-surface')}
          >
            {LABEL[m]}
          </button>
        ))}
      </div>

      {method === 'cash' ? cashBlock(due) : null}
      {method === 'qr' ? qrBlock(due) : null}
      {method === 'mix' ? (
        !qrConfirmed ? (
          <div className="flex flex-col gap-3">
            <label className="flex flex-col gap-1.5">
              <span className="text-label font-semibold uppercase text-muted">Số tiền chuyển khoản</span>
              <Input num inputMode="numeric" value={qrAmount == null ? '' : formatMoney(qrAmount)} onChange={(e) => setQrAmount(e.target.value ? Number(e.target.value.replace(/\D/g, '')) : null)} className="h-[52px] font-display text-2xl" />
            </label>
            {qrAmount && qrAmount > 0 && qrAmount < due ? qrBlock(qrAmount) : null}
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

      {method === 'cash' ? (
        <Button variant="primary" size="lg" block disabled={busy || received == null || change == null} onClick={() => onPay({ method: 'cash', received: received! })}>
          {busy ? 'Đang ghi…' : confirmLabel}
        </Button>
      ) : null}
      {method === 'qr' ? (
        <Button variant="primary" size="lg" block disabled={busy || !qrString} onClick={() => onPay({ method: 'qr' })}>
          {busy ? 'Đang ghi…' : 'Đã nhận đủ'}
        </Button>
      ) : null}
      {method === 'mix' && !qrConfirmed ? (
        <Button variant="primary" size="lg" block disabled={!qrString || !qrAmount || qrAmount >= due} onClick={() => setQrConfirmed(true)}>
          Đã nhận đủ phần QR
        </Button>
      ) : null}
      {method === 'mix' && qrConfirmed ? (
        <Button variant="primary" size="lg" block disabled={busy || received == null || change == null} onClick={() => onPay({ method: 'mix', qr_amount: qrAmount!, received: received! })}>
          {busy ? 'Đang ghi…' : confirmLabel}
        </Button>
      ) : null}
    </div>
  );
}
