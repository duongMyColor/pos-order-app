/**
 * Duyệt bằng PIN QL/Chủ (SEC-07, SEC-08): server trả 403 APPROVAL_REQUIRED → mở PinPad → lấy approver token
 * dùng 1 lần → gửi lại. Không tự duyệt cho mình (server chặn SELF_APPROVAL).
 */
import { useState } from 'react';
import { create } from 'zustand';
import { Modal, PinPad } from '../../design-system/components';
import { api, ApiError, errorMessage } from '../../shared/api';

interface Pending {
  action: string;
  reason: string;
  resolve: (token: string | null) => void;
}
const useApprove = create<{ pending: Pending | null }>(() => ({ pending: null }));

function askApproval(action: string, reason: string): Promise<string | null> {
  return new Promise((resolve) => useApprove.setState({ pending: { action, reason, resolve } }));
}

/**
 * Chạy `fn`; nếu server đòi duyệt thì hỏi PIN QL rồi chạy lại với token. Trả null nếu người dùng hủy.
 * `action` mặc định lấy từ details.action của lỗi.
 */
export async function withApproval<T>(reason: string, fn: (token?: string) => Promise<T>): Promise<T | null> {
  try {
    return await fn();
  } catch (e) {
    if (!(e instanceof ApiError) || e.code !== 'APPROVAL_REQUIRED') throw e;
    const action = (e.details as { action?: string } | undefined)?.action;
    if (!action) throw e;
    const token = await askApproval(action, reason);
    if (!token) return null;
    return fn(token);
  }
}

export function ApproveModal() {
  const pending = useApprove((s) => s.pending);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  if (!pending) return null;
  const close = (token: string | null) => {
    pending.resolve(token);
    setError(null);
    useApprove.setState({ pending: null });
  };
  const submit = async (pin: string) => {
    setBusy(true);
    setError(null);
    try {
      const r = await api<{ token: string }>('POST', '/auth/approve', { pin, action: pending.action, reason: pending.reason });
      close(r.token);
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Modal title="Cần Quản lý duyệt" onClose={() => close(null)}>
      <div className="flex flex-col gap-4">
        <div className="rounded-btn bg-warn-soft px-3 py-2 text-sm text-warn">
          <b>{pending.reason}</b>
          <div>Quản lý/Chủ nhập PIN để duyệt. Không được tự duyệt cho mình.</div>
        </div>
        <PinPad onSubmit={submit} busy={busy} error={error} />
      </div>
    </Modal>
  );
}
