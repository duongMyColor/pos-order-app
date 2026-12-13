/** Thiết bị (SEC-01): danh sách, tạo mã ghép 6 số (hết hạn 10 phút), thu hồi. */
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { formatDateTime } from '@pos/shared';
import { Button, Field, Input, Modal, Pill, Seg, toast } from '../../../design-system/components';
import { api, errorMessage } from '../../../shared/api';

interface Device {
  id: string;
  kind: string;
  name: string;
  revoked_at: string | null;
  last_seen_at: string | null;
  created_at: string;
}
const KIND: Record<string, string> = { pos: 'Máy POS', display: 'Màn hình khách', manage: 'Quản lý', print_bridge: 'Print Bridge' };

export default function Devices() {
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ['devices'], queryFn: () => api<{ items: Device[] }>('GET', '/devices') });
  const [adding, setAdding] = useState(false);
  const revoke = useMutation({
    mutationFn: (id: string) => api('PATCH', `/devices/${id}`, { revoke: true }),
    onSuccess: () => (toast('Đã thu hồi thiết bị'), void qc.invalidateQueries({ queryKey: ['devices'] })),
    onError: (e) => toast(errorMessage(e), 'danger'),
  });
  const items = q.data?.items ?? [];
  const liveItems = items.filter((d) => !d.revoked_at);
  const revoked = items.filter((d) => d.revoked_at);
  const [showRevoked, setShowRevoked] = useState(false);
  const [open, setOpen] = useState(false);
  const list = showRevoked ? items : liveItems;
  return (
    <div className="flex flex-col gap-1.5">
      <div className="flex items-center justify-between gap-2 border-t border-line pt-2">
        <button type="button" aria-expanded={open} className="text-left" onClick={() => setOpen((v) => !v)}>
          Thiết bị đã ghép <span className="text-muted">· {liveItems.length} đang dùng</span> <span className="text-sm font-semibold text-info">{open ? 'Ẩn ▴' : 'Xem ▾'}</span>
        </button>
        <Button size="sm" onClick={() => setAdding(true)}>+ Thêm thiết bị</Button>
      </div>
      {open ? (
      <div className="flex flex-col">
        {list.map((d) => (
          <div key={d.id} className="flex items-center gap-2 border-b border-dashed border-line py-1 last:border-b-0">
            <div className="min-w-0 flex-1 truncate text-sm">
              <b>{d.name}</b> <span className="text-muted">· {KIND[d.kind] ?? d.kind}{d.last_seen_at ? ` · hoạt động ${formatDateTime(Date.parse(d.last_seen_at))}` : ''}</span>
            </div>
            {d.revoked_at ? (
              <Pill tone="danger">Đã thu hồi</Pill>
            ) : (
              <Button size="sm" variant="danger" onClick={() => window.confirm(`Thu hồi "${d.name}"? Máy sẽ bị xóa dữ liệu và phải ghép lại.`) && revoke.mutate(d.id)}>
                Thu hồi
              </Button>
            )}
          </div>
        ))}
      </div>
      ) : null}
      {open && revoked.length ? (
        <button type="button" className="self-start text-xs font-semibold text-info" onClick={() => setShowRevoked((v) => !v)}>
          {showRevoked ? 'Ẩn máy đã thu hồi' : `Xem ${revoked.length} máy đã thu hồi`}
        </button>
      ) : null}
      {adding ? <AddDevice onClose={() => setAdding(false)} /> : null}
    </div>
  );
}

function AddDevice({ onClose }: { onClose: () => void }) {
  const [kind, setKind] = useState<'pos' | 'display' | 'print_bridge'>('pos');
  const [name, setName] = useState('Máy quầy');
  const [code, setCode] = useState<{ code: string; expires_at: string } | null>(null);
  const m = useMutation({
    mutationFn: () => api<{ code: string; expires_at: string }>('POST', '/devices', { kind, name }),
    onSuccess: setCode,
    onError: (e) => toast(errorMessage(e), 'danger'),
  });
  return (
    <Modal title="Thêm thiết bị" onClose={onClose}>
      {code ? (
        <div className="flex flex-col items-center gap-2 py-4">
          <div className="text-muted">Nhập mã này trên máy mới</div>
          <div className="font-display text-5xl font-bold tracking-[.2em]">{code.code}</div>
          <div className="text-sm text-muted">Hết hạn lúc {formatDateTime(Date.parse(code.expires_at))}</div>
        </div>
      ) : (
        <div className="flex flex-col gap-3">
          <Field label="Loại thiết bị">
            <Seg value={kind} onChange={setKind} options={[{ value: 'pos', label: 'POS' }, { value: 'display', label: 'Màn khách' }, { value: 'print_bridge', label: 'Máy in' }]} />
          </Field>
          <Field label="Tên máy">
            <Input value={name} maxLength={60} onChange={(e) => setName(e.target.value)} />
          </Field>
          <Button variant="primary" size="lg" disabled={!name.trim() || m.isPending} onClick={() => m.mutate()}>
            Tạo mã ghép
          </Button>
        </div>
      )}
    </Modal>
  );
}
