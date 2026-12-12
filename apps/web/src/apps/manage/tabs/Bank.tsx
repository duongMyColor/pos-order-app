/** Giao dịch ngân hàng chưa khớp đơn (PAY-04): QL gán vào đơn, có ghi nhật ký. */
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { formatDateTime, formatVnd, uuidv7 } from '@pos/shared';
import { Button, EmptyState, Field, Input, Modal, Seg, toast } from '../../../design-system/components';
import { api, errorMessage } from '../../../shared/api';

interface Tx {
  id: string;
  bank_ref: string;
  amount: number;
  content: string;
  qr_code: string | null;
  status: string;
  received_at: string;
}

export default function Bank() {
  const [status, setStatus] = useState<'unmatched' | 'matched' | 'assigned'>('unmatched');
  const [assign, setAssign] = useState<Tx | null>(null);
  const q = useQuery({ queryKey: ['bank', status], queryFn: () => api<{ items: Tx[] }>('GET', `/bank-transactions?status=${status}`) });
  return (
    <div className="flex flex-col gap-3">
      <Seg value={status} onChange={setStatus} options={[{ value: 'unmatched', label: 'Chưa khớp' }, { value: 'matched', label: 'Đã khớp' }, { value: 'assigned', label: 'QL đã gán' }]} />
      {!q.data?.items.length ? <EmptyState>Không có giao dịch</EmptyState> : null}
      {q.data?.items.map((t) => (
        <div key={t.id} className="flex flex-wrap items-center gap-3 rounded border border-line bg-surface px-3 py-2.5">
          <div className="min-w-0 flex-1">
            <div className="font-semibold">{formatVnd(t.amount)}</div>
            <div className="truncate text-sm text-muted">
              {formatDateTime(Date.parse(t.received_at))} · {t.content || '(không nội dung)'} {t.qr_code ? `· ${t.qr_code}` : ''}
            </div>
          </div>
          {t.status === 'unmatched' ? <Button size="sm" onClick={() => setAssign(t)}>Gán vào đơn</Button> : null}
        </div>
      ))}
      {assign ? <AssignModal tx={assign} onClose={() => setAssign(null)} /> : null}
    </div>
  );
}

function AssignModal({ tx, onClose }: { tx: Tx; onClose: () => void }) {
  const qc = useQueryClient();
  const [orderId, setOrderId] = useState('');
  const [reason, setReason] = useState('');
  const orders = useQuery({ queryKey: ['orders-today'], queryFn: () => api<{ items: Array<{ id: string; code: string; total: number; method: string | null; queue_no: number | null }> }>('GET', '/orders') });
  const m = useMutation({
    mutationFn: () => {
      const key = uuidv7();
      return api('POST', `/bank-transactions/${tx.id}/assign`, { order_id: orderId, reason }, { idempotencyKey: key });
    },
    onSuccess: () => {
      toast('Đã gán giao dịch vào đơn');
      void qc.invalidateQueries({ queryKey: ['bank'] });
      onClose();
    },
    onError: (e) => toast(errorMessage(e), 'danger'),
  });
  return (
    <Modal
      title={`Gán ${formatVnd(tx.amount)} vào đơn`}
      onClose={onClose}
      footer={
        <Button variant="primary" block disabled={!orderId || !reason.trim() || m.isPending} onClick={() => m.mutate()}>
          Gán
        </Button>
      }
    >
      <div className="flex flex-col gap-3">
        <Field label="Đơn hôm nay">
          <select value={orderId} onChange={(e) => setOrderId(e.target.value)} className="min-h-[42px] rounded-btn border border-line bg-surface px-3">
            <option value="">— Chọn đơn —</option>
            {orders.data?.items.map((o) => (
              <option key={o.id} value={o.id}>
                #{o.code} · số {o.queue_no ?? '—'} · {formatVnd(o.total)} · {o.method}
              </option>
            ))}
          </select>
        </Field>
        <Field label="Lý do (ghi nhật ký)">
          <Input value={reason} maxLength={200} onChange={(e) => setReason(e.target.value)} placeholder="VD: Khách chuyển sai nội dung" />
        </Field>
      </div>
    </Modal>
  );
}
