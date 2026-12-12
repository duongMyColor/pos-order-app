/** Tab "Hóa đơn đã thu" (pos-order.md): danh sách đơn trong ngày, In lại, Xin hủy hóa đơn. */
import { useCallback, useEffect, useState } from 'react';
import { formatClock, formatMoney, formatVnd, uuidv7 } from '@pos/shared';
import { Button, EmptyState, Field, InfoBox, Input, Modal, Pill, Seg, toast } from '../../design-system/components';
import { api, errorMessage, NetworkError } from '../../shared/api';
import { getPosDb } from '../../shared/db';
import { withApproval } from './Approve';
import { usePos } from './store';

interface OrderRow {
  id: string;
  code: string;
  queue_no: number | null;
  type?: string;
  status: string;
  total: number;
  method: string | null;
  created_at: string;
  is_dine_in: boolean;
  void_reason: string | null;
  price_mismatch: boolean;
  lines: Array<{ item_name: string; unit_name: string; qty: number }>;
  print_jobs: Array<{ type: string; status: string }>;
}

const STATUS: Record<string, { tone: 'new' | 'cooking' | 'ready' | 'served' | 'danger'; label: string }> = {
  paid: { tone: 'cooking', label: 'Đang làm' },
  ready: { tone: 'ready', label: 'Chặt xong' },
  completed: { tone: 'served', label: 'Đã giao' },
  void: { tone: 'danger', label: 'Đã hủy' },
  new: { tone: 'new', label: 'Mới' },
};
const METHOD: Record<string, string> = { cash: 'Tiền mặt', qr: 'QR', mix: 'Mặt + QR', cod: 'COD', app: 'App' };

export function HistoryScreen() {
  const [rows, setRows] = useState<OrderRow[] | null>(null);
  const [offlineRows, setOfflineRows] = useState<Array<{ id: string; queue_no: number | null; total: number; created_at: number }>>([]);
  const [voiding, setVoiding] = useState<OrderRow | null>(null);
  const storeId = usePos((s) => s.storeId);

  const load = useCallback(async () => {
    try {
      const r = await api<{ items: OrderRow[] }>('GET', '/orders');
      // Bàn đang mở / đơn hẹn chưa lấy chưa thu tiền → xem ở tab riêng, không phải "Hóa đơn đã thu".
      setRows(r.items.filter((o) => !((o.type === 'table' || o.type === 'preorder') && (o.status === 'new' || o.status === 'ready'))));
    } catch (e) {
      if (!(e instanceof NetworkError)) toast(errorMessage(e), 'danger');
      setRows([]);
    }
    if (storeId) setOfflineRows((await getPosDb(storeId).orders.toArray()).filter((o) => !o.synced));
  }, [storeId]);

  useEffect(() => {
    void load();
  }, [load]);

  const reprint = async (o: OrderRow) => {
    try {
      const r = await withApproval(`In lại HĐ #${o.code} · ${formatVnd(o.total)}`, (token) => api('POST', `/orders/${o.id}/reprint`, { reason: 'Khách yêu cầu' }, { approverToken: token }));
      if (r) toast('Đã gửi lệnh in lại');
    } catch (e) {
      toast(errorMessage(e), 'danger');
    }
  };

  return (
    <div className="flex flex-col gap-3">
      {offlineRows.length ? (
        <InfoBox tone="warn">
          {offlineRows.length} đơn bán lúc mất mạng chưa gửi lên server: {offlineRows.map((o) => `Số ${o.queue_no} (${formatMoney(o.total)})`).join(', ')}
        </InfoBox>
      ) : null}
      {rows === null ? <EmptyState>Đang tải…</EmptyState> : !rows.length ? <EmptyState>Chưa có hóa đơn hôm nay</EmptyState> : null}
      <div className="flex flex-col gap-2">
        {rows?.map((o) => (
          <div key={o.id} className="flex flex-wrap items-center gap-3 rounded border border-line bg-surface px-3 py-2.5">
            <div className="w-16 font-display text-lg font-bold">{o.queue_no ?? '—'}</div>
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-2">
                <b>#{o.code}</b>
                <span className="text-muted">{formatClock(Date.parse(o.created_at))}</span>
                <Pill tone={STATUS[o.status]?.tone ?? 'new'}>{STATUS[o.status]?.label ?? o.status}</Pill>
                {o.price_mismatch ? <Pill tone="low">Lệch giá</Pill> : null}
                {o.print_jobs.some((j) => j.status === 'error') ? <Pill tone="danger">In lỗi</Pill> : null}
              </div>
              <div className="truncate text-sm text-muted">{o.lines.map((l) => `${l.qty}× ${l.item_name} ${l.unit_name}`).join(', ')}</div>
              {o.void_reason ? <div className="text-sm text-danger">Lý do hủy: {o.void_reason}</div> : null}
            </div>
            <div className="text-right">
              <div className="font-semibold">{formatVnd(o.total)}</div>
              <div className="text-xs text-muted">{o.method ? METHOD[o.method] : ''}</div>
            </div>
            {o.status !== 'void' ? (
              <div className="flex gap-2">
                <Button size="sm" onClick={() => reprint(o)}>In lại</Button>
                <Button size="sm" variant="danger" onClick={() => setVoiding(o)}>Xin hủy</Button>
              </div>
            ) : null}
          </div>
        ))}
      </div>
      {voiding ? <VoidModal order={voiding} onClose={() => setVoiding(null)} onDone={() => (setVoiding(null), void load())} /> : null}
    </div>
  );
}

/** Hủy HĐ đã thu: chọn Hàng (cộng lại kho / ghi hàng bỏ) và Tiền (hoàn mặt / chuyển khoản / không hoàn). */
function VoidModal({ order, onClose, onDone }: { order: OrderRow; onClose: () => void; onDone: () => void }) {
  const [reason, setReason] = useState('');
  const [stock, setStock] = useState<'back' | 'waste'>('back');
  // Đơn Grab/Shopee: tiền về qua app → hoàn qua app (pos-order.md "Tiền: … Trả qua app").
  const [refund, setRefund] = useState<'cash' | 'ck' | 'app' | 'none'>(order.method === 'app' ? 'app' : order.method === 'qr' ? 'ck' : 'cash');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const submit = async () => {
    setBusy(true);
    setError(null);
    try {
      const key = uuidv7();
      const r = await withApproval(`Hủy HĐ #${order.code} · ${formatVnd(order.total)} · ${reason}`, (token) =>
        api('POST', `/orders/${order.id}/void`, { reason, stock_mode: stock, refund_mode: refund }, { idempotencyKey: key, approverToken: token }),
      );
      if (r) {
        toast(`Đã hủy HĐ #${order.code}`);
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
      title={`Hủy hóa đơn #${order.code}`}
      onClose={onClose}
      footer={
        <Button variant="danger" size="lg" block disabled={busy || !reason.trim()} onClick={submit}>
          Gửi yêu cầu hủy
        </Button>
      }
    >
      <div className="flex flex-col gap-3">
        <InfoBox tone="warn">Cần PIN Quản lý. Ghi hàng bỏ + trả tiền mặt cần Chủ duyệt.</InfoBox>
        <Field label="Lý do (bắt buộc)">
          <Input value={reason} maxLength={200} onChange={(e) => setReason(e.target.value)} autoFocus />
        </Field>
        <Field label="Hàng">
          <Seg value={stock} onChange={setStock} options={[{ value: 'back', label: 'Cộng lại kho' }, { value: 'waste', label: 'Ghi hàng bỏ' }]} />
        </Field>
        <Field label="Tiền">
          <Seg value={refund} onChange={setRefund} options={[
              ...(order.method === 'app' ? [{ value: 'app' as const, label: 'Trả qua app' }] : []),
              { value: 'cash' as const, label: 'Trả tiền mặt' },
              { value: 'ck' as const, label: 'Chuyển khoản' },
              { value: 'none' as const, label: 'Không hoàn' },
            ]}
          />
        </Field>
        {error ? <InfoBox tone="danger">{error}</InfoBox> : null}
      </div>
    </Modal>
  );
}
