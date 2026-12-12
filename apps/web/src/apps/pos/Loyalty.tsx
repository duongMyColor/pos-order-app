/**
 * Tích điểm trước thanh toán (pos-order.md "Tích điểm", customer-loyalty.md).
 * Chặn SĐT nhân viên (server ghi nhật ký). Mất mạng: chỉ khách đã có trong máy (OFF-01).
 */
import { useState } from 'react';
import { phoneSchema, uuidv7 } from '@pos/shared';
import { Button, Field, InfoBox, Input, Modal, toast } from '../../design-system/components';
import { api, ApiError, errorMessage, NetworkError } from '../../shared/api';
import { getPosDb, type CustomerRow } from '../../shared/db';
import { hasPerm, usePos } from './store';
import { sendCartMirror } from './sync';

export function LoyaltyModal({ onClose }: { onClose: () => void }) {
  const [phone, setPhone] = useState('');
  const [found, setFound] = useState<CustomerRow | null | undefined>(undefined);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const valid = phoneSchema.safeParse(phone).success;

  const pick = (c: CustomerRow) => {
    usePos.setState({ customer: c });
    sendCartMirror();
    onClose();
  };

  const lookup = async () => {
    setBusy(true);
    setError(null);
    try {
      const r = await api<{ customer: CustomerRow | null }>('GET', `/customers/lookup?phone=${phone}`);
      if (r.customer) return pick(r.customer);
      setFound(null);
    } catch (e) {
      if (e instanceof NetworkError) {
        const s = usePos.getState();
        if (s.catalog?.staff.some((x) => x.phone === phone)) return setError('SĐT của nhân viên, không được tích điểm');
        const local = await getPosDb(s.storeId!).customers.where('phone').equals(phone).first();
        if (local) return pick(local);
        setError('Mất mạng: chỉ tích điểm cho khách đã có trong máy');
        return;
      }
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  const create = async () => {
    setBusy(true);
    setError(null);
    const id = uuidv7();
    try {
      const r = await api<{ customer: CustomerRow }>('POST', '/customers', { id, phone, name: null }, { idempotencyKey: id });
      toast('Đã tạo thành viên mới');
      pick(r.customer);
    } catch (e) {
      if (e instanceof ApiError && e.code === 'CUSTOMER_EXISTS') return pick((e.details as { customer: CustomerRow }).customer);
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal
      title="Tích điểm"
      onClose={onClose}
      footer={
        found === null ? (
          <Button variant="primary" size="lg" block disabled={busy || hasPerm('loyalty.create') === 'no'} onClick={create}>
            Tạo thành viên bằng SĐT này
          </Button>
        ) : (
          <Button variant="primary" size="lg" block disabled={!valid || busy} onClick={lookup}>
            Tìm
          </Button>
        )
      }
    >
      <form
        className="flex flex-col gap-3"
        onSubmit={(e) => {
          e.preventDefault();
          if (valid && found === undefined) void lookup();
        }}
      >
        <Field label="SĐT khách (10 số)">
          <Input inputMode="tel" autoFocus maxLength={10} value={phone} onChange={(e) => (setPhone(e.target.value.replace(/\D/g, '')), setFound(undefined))} className="text-center font-display text-2xl tracking-widest" />
        </Field>
        {found === null ? <InfoBox tone="info">Chưa có thành viên. "Cho em SĐT, tạo thẻ miễn phí!" — cộng điểm ngay đơn này.</InfoBox> : null}
        {error ? <InfoBox tone="danger">{error}</InfoBox> : null}
      </form>
    </Modal>
  );
}
