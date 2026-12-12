/**
 * Chờ duyệt (features/approval-workflow.md "Hàng đợi duyệt", "Luồng duyệt từ xa"; design-system/13 CMP-M-05).
 * Cũ nhất trước. Mỗi yêu cầu: ai gửi, loại, số tiền, lý do, thời gian gửi. Duyệt | Từ chối (bắt buộc lý do).
 * Hết hạn sau 24h (LIMITS.APPROVAL_EXPIRE_HOURS). Tự tải lại khi có approval.requested / approval.resolved.
 */
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { formatDateTime, formatVnd, formatWeight } from '@pos/shared';
import { Button, EmptyState, Field, Input, Modal, Pill, Tabs, toast } from '../../../design-system/components';
import { api, ApiError, errorMessage } from '../../../shared/api';
import { useHubEvent } from '../hub';
import { APPROVAL_TYPE_LABEL, EXPENSE_CAT_LABEL } from '../labels';
import { AuthPhoto } from '../photoInline';

export interface ApprovalItem {
  id: string;
  type: string;
  ref_id: string;
  payload: Record<string, unknown>;
  amount: number | null;
  reason: string;
  requested_by: string;
  requested_name: string;
  approver_base: 'manager' | 'owner';
  status: 'pending' | 'approved' | 'rejected' | 'expired';
  decided_name: string | null;
  decided_at: string | null;
  decision_reason: string | null;
  expires_at: string;
  created_at: string;
  can_resolve: boolean;
}

const PENDING_KEY = ['approvals', 'pending'] as const;
const DONE_KEY = ['approvals', 'done'] as const;

function usePendingQuery() {
  const qc = useQueryClient();
  useHubEvent(['approval.requested', 'approval.resolved'], () => {
    void qc.invalidateQueries({ queryKey: ['approvals'] });
  });
  return useQuery({ queryKey: PENDING_KEY, queryFn: () => api<{ items: ApprovalItem[] }>('GET', '/approvals?status=pending'), refetchInterval: 60_000 });
}

/** Số yêu cầu chờ mình duyệt — dùng cho badge trên thanh chip. */
export function usePendingApprovals(): number {
  const q = usePendingQuery();
  const t = Date.now();
  return q.data?.items.filter((a) => a.can_resolve && Date.parse(a.expires_at) > t).length ?? 0;
}

export default function Approvals() {
  const [tab, setTab] = useState<'pending' | 'done'>('pending');
  const pending = usePendingQuery();
  const done = useQuery({ queryKey: DONE_KEY, queryFn: () => api<{ items: ApprovalItem[] }>('GET', '/approvals?status=done'), enabled: tab === 'done' });
  const [rejecting, setRejecting] = useState<ApprovalItem | null>(null);
  const count = pending.data?.items.length ?? 0;
  const q = tab === 'pending' ? pending : done;
  return (
    <div className="flex flex-col gap-3">
      <Tabs
        value={tab}
        onChange={setTab}
        tabs={[
          { value: 'pending', label: 'Chờ duyệt', count },
          { value: 'done', label: 'Đã xử lý' },
        ]}
      />
      {q.isLoading ? <EmptyState>Đang tải…</EmptyState> : null}
      {q.isError ? <EmptyState>Không tải được danh sách</EmptyState> : null}
      {q.data && !q.data.items.length ? <EmptyState>{tab === 'pending' ? 'Không có yêu cầu chờ duyệt' : 'Chưa có yêu cầu đã xử lý'}</EmptyState> : null}
      <div className="flex flex-col gap-3">
        {q.data?.items.map((a) => (tab === 'pending' ? <PendingCard key={a.id} a={a} onReject={() => setRejecting(a)} /> : <DoneCard key={a.id} a={a} />))}
      </div>
      {rejecting ? <RejectModal a={rejecting} onClose={() => setRejecting(null)} /> : null}
    </div>
  );
}

function useResolve() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, decision, reason }: { id: string; decision: 'approve' | 'reject'; reason?: string }) =>
      api<{ ok: true; status: string }>('POST', `/approvals/${id}/resolve`, { decision, reason }),
    onSuccess: (r) => toast(r.status === 'approved' ? 'Đã duyệt' : 'Đã từ chối'),
    onError: (e) => {
      if (e instanceof ApiError && e.code === 'SELF_BLOCK') toast(e.message || 'Không tự duyệt được. Cần người khác duyệt', 'danger');
      else toast(errorMessage(e), 'danger');
    },
    onSettled: () => {
      void qc.invalidateQueries({ queryKey: ['approvals'] });
      void qc.invalidateQueries({ queryKey: ['stock'] });
      void qc.invalidateQueries({ queryKey: ['stock-history'] });
      void qc.invalidateQueries({ queryKey: ['expenses'] });
      void qc.invalidateQueries({ queryKey: ['shift-current'] });
    },
  });
}

/** Chi tiết nội dung yêu cầu theo loại (payload do server ghi). */
function Details({ a }: { a: ApprovalItem }) {
  const p = a.payload as { category?: string; description?: string; source?: string; photo?: string | null; recipient?: string | null; new_qty?: number; reason?: string };
  return (
    <div className="flex flex-col gap-1 text-sm">
      {a.type === 'expense' ? (
        <>
          <div>
            {p.category ? <b>{EXPENSE_CAT_LABEL[p.category] ?? p.category}</b> : null}
            {p.description ? ` · ${p.description}` : null}
          </div>
          <div className="text-muted">
            Nguồn: {p.source === 'bank' ? 'Chuyển khoản' : 'Tiền mặt (két)'}
            {p.recipient ? ` · Người nhận: ${p.recipient}` : ''}
          </div>
        </>
      ) : null}
      {a.type === 'stock_edit' && typeof p.new_qty === 'number' ? <div className="text-muted">Số mới: {formatWeight(p.new_qty)}</div> : null}
      <div>
        <span className="text-muted">Lý do: </span>
        {a.reason}
      </div>
      {typeof p.photo === 'string' && p.photo ? <AuthPhoto k={p.photo} /> : null}
    </div>
  );
}

function Head({ a }: { a: ApprovalItem }) {
  return (
    <div className="flex flex-wrap items-baseline justify-between gap-2">
      <div className="min-w-0">
        <div className="font-semibold">{APPROVAL_TYPE_LABEL[a.type] ?? a.type}</div>
        <div className="text-sm text-muted">
          {a.requested_name} · {formatDateTime(Date.parse(a.created_at))}
          {a.approver_base === 'owner' ? ' · Cần Chủ duyệt' : ''}
        </div>
      </div>
      {a.amount != null ? <div className="font-display text-xl font-bold">{formatVnd(a.amount)}</div> : null}
    </div>
  );
}

function PendingCard({ a, onReject }: { a: ApprovalItem; onReject: () => void }) {
  const m = useResolve();
  const expired = Date.parse(a.expires_at) <= Date.now();
  return (
    <div className="flex flex-col gap-2 rounded border border-line bg-warn-soft p-3">
      <Head a={a} />
      <Details a={a} />
      {expired ? (
        <Pill tone="served" className="w-fit">Hết hạn — NV gửi lại nếu vẫn cần</Pill>
      ) : a.can_resolve ? (
        <div className="flex gap-2">
          <Button variant="primary" disabled={m.isPending} onClick={() => m.mutate({ id: a.id, decision: 'approve' })}>
            Duyệt
          </Button>
          <Button variant="danger" disabled={m.isPending} onClick={onReject}>
            Từ chối
          </Button>
        </div>
      ) : (
        <div className="text-sm text-muted">
          Hết hạn lúc {formatDateTime(Date.parse(a.expires_at))} ·{' '}
          {a.approver_base === 'owner' ? 'Chờ Chủ duyệt' : 'Chờ người khác duyệt (không tự duyệt được)'}
        </div>
      )}
    </div>
  );
}

function DoneCard({ a }: { a: ApprovalItem }) {
  const tone = a.status === 'approved' ? 'ready' : a.status === 'rejected' ? 'danger' : 'served';
  const label = a.status === 'approved' ? 'Đã duyệt' : a.status === 'rejected' ? 'Từ chối' : 'Hết hạn';
  return (
    <div className="flex flex-col gap-2 rounded border border-line bg-surface p-3">
      <Head a={a} />
      <Details a={a} />
      <div className="flex flex-wrap items-center gap-2 text-sm">
        <Pill tone={tone}>{label}</Pill>
        {a.decided_name ? <span>bởi {a.decided_name}</span> : null}
        {a.decided_at ? <span className="text-muted">{formatDateTime(Date.parse(a.decided_at))}</span> : null}
        {a.decision_reason ? <span className="text-muted">· {a.decision_reason}</span> : null}
      </div>
    </div>
  );
}

function RejectModal({ a, onClose }: { a: ApprovalItem; onClose: () => void }) {
  const [reason, setReason] = useState('');
  const m = useResolve();
  return (
    <Modal
      title={`Từ chối · ${APPROVAL_TYPE_LABEL[a.type] ?? a.type}`}
      onClose={onClose}
      footer={
        <Button
          variant="danger"
          size="lg"
          block
          disabled={!reason.trim() || m.isPending}
          onClick={() => m.mutate({ id: a.id, decision: 'reject', reason: reason.trim() }, { onSuccess: onClose })}
        >
          Từ chối
        </Button>
      }
    >
      <div className="flex flex-col gap-3">
        <div className="text-sm">
          {a.requested_name}
          {a.amount != null ? ` · ${formatVnd(a.amount)}` : ''} · {a.reason}
        </div>
        <Field label="Lý do từ chối (bắt buộc)">
          <Input autoFocus value={reason} maxLength={200} onChange={(e) => setReason(e.target.value)} />
        </Field>
      </div>
    </Modal>
  );
}
