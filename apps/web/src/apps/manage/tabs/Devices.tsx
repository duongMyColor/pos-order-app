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
  return (
    <div className="flex flex-col gap-3">
      <div>
        <Button variant="primary" onClick={() => setAdding(true)}>+ Thêm thiết bị</Button>
      </div>
      {q.data?.items.map((d) => (
        <div key={d.id} className="flex flex-wrap items-center gap-3 rounded border border-line bg-surface px-3 py-2.5">
          <div className="min-w-0 flex-1">
            <div className="font-semibold">
              {d.name} <span className="font-normal text-muted">· {KIND[d.kind] ?? d.kind}</span>
            </div>
            <div className="text-sm text-muted">Ghép {formatDateTime(Date.parse(d.created_at))}{d.last_seen_at ? ` · hoạt động ${formatDateTime(Date.parse(d.last_seen_at))}` : ''}</div>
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
      {adding ? <AddDevice onClose={() => setAdding(false)} /> : null}
    </div>
  );
}

function AddDevice({ onClose }: { onClose: () => void }) {
  const [kind, setKind] = useState<'pos' | 'display' | 'manage' | 'print_bridge'>('pos');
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
            <Seg value={kind} onChange={setKind} options={[{ value: 'pos', label: 'POS' }, { value: 'display', label: 'Màn khách' }, { value: 'manage', label: 'Quản lý' }, { value: 'print_bridge', label: 'Máy in' }]} />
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
