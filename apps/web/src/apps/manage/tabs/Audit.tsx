/** Nhật ký kiểm soát — chỉ đọc (audit-log.md). Danh sách dài dùng react-virtual (TECH-08) — bản đầu giới hạn 500 dòng/ngày. */
import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { businessDate, formatClock, formatVnd } from '@pos/shared';
import { EmptyState, Input } from '../../../design-system/components';
import { api } from '../../../shared/api';

interface Row {
  id: string;
  type: string;
  staff_name: string | null;
  approver_name: string | null;
  order_code: string | null;
  amount: number | null;
  reason: string;
  created_at: string;
}

export default function Audit() {
  const [date, setDate] = useState(businessDate(Date.now()));
  const q = useQuery({ queryKey: ['audit', date], queryFn: () => api<{ items: Row[] }>('GET', `/audit-log?date=${date}`) });
  return (
    <div className="flex flex-col gap-3">
      <div className="max-w-[220px]">
        <Input type="date" value={date} onChange={(e) => setDate(e.target.value)} />
      </div>
      {!q.data?.items.length ? <EmptyState>Không có nhật ký</EmptyState> : null}
      <div className="flex flex-col divide-y divide-line rounded border border-line bg-surface">
        {q.data?.items.map((a) => (
          <div key={a.id} className="flex gap-3 px-3 py-2 text-sm">
            <span className="w-12 shrink-0 text-muted">{formatClock(Date.parse(a.created_at))}</span>
            <span className="w-40 shrink-0 font-semibold">{a.type}</span>
            <span className="min-w-0 flex-1">
              {a.staff_name ?? ''}
              {a.approver_name ? ` · duyệt: ${a.approver_name}` : ''}
              {a.order_code ? ` · #${a.order_code}` : ''}
              {a.reason ? <span className="text-muted"> · {a.reason}</span> : null}
            </span>
            {a.amount != null ? <span className="shrink-0 font-semibold">{formatVnd(a.amount)}</span> : null}
          </div>
        ))}
      </div>
    </div>
  );
}
