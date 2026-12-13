/**
 * Chờ duyệt (features/approval-workflow.md "Hàng đợi duyệt", "Luồng duyệt từ xa"; design-system/13 CMP-M-05).
 * Cũ nhất trước. Mỗi yêu cầu: ai gửi, loại, số tiền, lý do, thời gian gửi. Duyệt | Từ chối (bắt buộc lý do).
 * Hết hạn sau 24h (LIMITS.APPROVAL_EXPIRE_HOURS). Tự tải lại khi có approval.requested / approval.resolved.
 */
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { formatDateTime, formatVnd, formatWeight } from '@pos/shared';
import { Button, EmptyState, Field, Input, Modal, Pill, toast } from '../../../design-system/components';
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

/** Yêu cầu đang chờ, chưa hết hạn (kể cả loại chờ Chủ duyệt) — dòng "N yêu cầu chờ duyệt" ở Tổng quan của QL. */
export function useLivePending(): ApprovalItem[] {
  const q = usePendingQuery();
  const t = Date.now();
  return (q.data?.items ?? []).filter((a) => Date.parse(a.expires_at) > t);
}

/** Tổng số yêu cầu đang chờ (cho tiêu đề "Chờ duyệt (N)"). */
export function usePendingCount(): number {
  return usePendingQuery().data?.items.length ?? 0;
}

export default function Approvals() {
  const [showDone, setShowDone] = useState(false);
  const pending = usePendingQuery();
  const done = useQuery({ queryKey: DONE_KEY, queryFn: () => api<{ items: ApprovalItem[] }>('GET', '/approvals?status=done'), enabled: showDone });
  const [rejecting, setRejecting] = useState<ApprovalItem | null>(null);
  return (
    <div className="flex flex-col gap-2">
      {pending.isLoading ? <EmptyState>Đang tải…</EmptyState> : null}
      {pending.isError ? <EmptyState>Không tải được danh sách</EmptyState> : null}
      {pending.data && !pending.data.items.length ? <div className="py-3 text-sm text-muted">Không có yêu cầu nào chờ duyệt.</div> : null}
      {pending.data?.items.map((a) => <PendingRow key={a.id} a={a} onReject={() => setRejecting(a)} />)}
      <div>
        <button type="button" className="text-sm font-semibold text-info hover:underline" onClick={() => setShowDone((v) => !v)}>
          {showDone ? 'Ẩn yêu cầu đã xử lý' : 'Xem yêu cầu đã xử lý →'}
        </button>
      </div>
      {showDone ? (
        <div className="flex flex-col gap-2">
          {done.isLoading ? <EmptyState>Đang tải…</EmptyState> : null}
          {done.data && !done.data.items.length ? <div className="py-2 text-sm text-muted">Chưa có yêu cầu đã xử lý.</div> : null}
          {done.data?.items.map((a) => <DoneRow key={a.id} a={a} />)}
        </div>
      ) : null}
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

/** Dòng phụ: người gửi · giờ · nội dung (theo loại) · lý do (prototype `.appr-i`). */
function subLine(a: ApprovalItem): string {
  const p = a.payload as { category?: string; description?: string; source?: string; recipient?: string | null; new_qty?: number; supplier?: string };
  const parts: string[] = [a.requested_name, formatDateTime(Date.parse(a.created_at))];
  if (a.type === 'expense') {
    const what = [p.category ? EXPENSE_CAT_LABEL[p.category] ?? p.category : null, p.description].filter(Boolean).join(': ');
    if (what) parts.push(what);
    parts.push(p.source === 'bank' ? `Chuyển khoản${p.recipient ? ` → ${p.recipient}` : ''}` : 'Tiền két');
  } else if (a.type === 'stock_edit' && typeof p.new_qty === 'number') {
    parts.push(`Số mới: ${formatWeight(p.new_qty)}`);
  } else if (a.type === 'ingredient_purchase' && p.supplier) {
    parts.push(p.supplier);
  }
  if (a.reason) parts.push(a.reason);
  return parts.join(' · ');
}

function Title({ a }: { a: ApprovalItem }) {
  return (
    <div className="min-w-0">
      <b>{APPROVAL_TYPE_LABEL[a.type] ?? a.type}</b>
      {a.amount != null ? ` · ${formatVnd(a.amount)}` : null}
      <div className="text-[12.5px] text-muted">{subLine(a)}</div>
    </div>
  );
}

function Thumb({ a }: { a: ApprovalItem }) {
  const photo = (a.payload as { photo?: string | null }).photo;
  const [open, setOpen] = useState(false);
  if (typeof photo !== 'string' || !photo) return null;
  return (
    <>
      <button type="button" aria-label="Xem ảnh" onClick={() => setOpen(true)} className="h-10 w-10 shrink-0 overflow-hidden rounded border border-line bg-surface">
        <AuthPhoto k={photo} className="h-full w-full object-cover" />
      </button>
      {open ? (
        <Modal title="Ảnh chứng từ" wide onClose={() => setOpen(false)}>
          <AuthPhoto k={photo} className="mx-auto max-h-[70vh] w-auto rounded object-contain" />
        </Modal>
      ) : null}
    </>
  );
}

function PendingRow({ a, onReject }: { a: ApprovalItem; onReject: () => void }) {
  const m = useResolve();
  const expired = Date.parse(a.expires_at) <= Date.now();
  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-2 rounded border border-warn bg-warn-soft p-3">
      <Thumb a={a} />
      <div className="min-w-0 flex-[1_1_240px]">
        <Title a={a} />
      </div>
      <div className="flex shrink-0 items-center gap-1.5">
        {expired ? (
          <Pill tone="served">Hết hạn — NV gửi lại nếu vẫn cần</Pill>
        ) : a.can_resolve ? (
          <>
            <Button size="sm" disabled={m.isPending} onClick={onReject}>
              Từ chối
            </Button>
            <Button size="sm" variant="primary" disabled={m.isPending} onClick={() => m.mutate({ id: a.id, decision: 'approve' })}>
              Duyệt
            </Button>
          </>
        ) : (
          <Pill tone="served">{a.approver_base === 'owner' ? 'Chờ chủ duyệt' : 'Chờ người khác duyệt'}</Pill>
        )}
      </div>
    </div>
  );
}

function DoneRow({ a }: { a: ApprovalItem }) {
  const tone = a.status === 'approved' ? 'ready' : a.status === 'rejected' ? 'danger' : 'served';
  const label = a.status === 'approved' ? 'Đã duyệt' : a.status === 'rejected' ? 'Từ chối' : 'Hết hạn';
  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-2 rounded border border-line bg-surface p-3">
      <Thumb a={a} />
      <div className="min-w-0 flex-[1_1_240px]">
        <Title a={a} />
        {a.decision_reason ? <div className="text-[12.5px] text-muted">Lý do: {a.decision_reason}</div> : null}
      </div>
      <div className="flex shrink-0 flex-col items-end gap-0.5 text-right text-xs">
        <Pill tone={tone}>{label}</Pill>
        {a.decided_name ? <span className="text-muted">bởi {a.decided_name}{a.decided_at ? ` · ${formatDateTime(Date.parse(a.decided_at))}` : ''}</span> : null}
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
