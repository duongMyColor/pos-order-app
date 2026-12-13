/**
 * Chấm công (bản đơn giản) — features/attendance.md.
 * "Chấm công hôm nay": nút Vào ca / Ra ca cho từng NV (không tự chấm cho mình), sửa giờ hôm nay/hôm qua có lý do.
 * "Bảng giờ công": NV × ngày = tổng giờ, số ngày công, tổng giờ tháng, xuất CSV.
 */
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { formatVnd, uuidv7 } from '@pos/shared';
import { Button, EmptyState, Field, InfoBox, Input, Modal, Pill, toast } from '../../../design-system/components';
import { api, errorMessage, getAuth } from '../../../shared/api';
import { Panel } from '../sections/Panel';
import { Tbl, Td, Th } from '../sections/config/table';
import { isManager } from '../session';

interface Entry {
  id: string;
  staff_id: string;
  day: string;
  in_at: string;
  out_at: string | null;
  edited: boolean;
  note: string | null;
}
interface AttendanceData {
  month: string;
  today: string;
  me: string;
  /** sales: đơn đã bán hôm nay do NV này nhận — null khi người xem không có quyền xem doanh thu (report.revenue). */
  staff: Array<{ id: string; name: string; role: string; working: boolean; open_id: string | null; entries: Entry[]; sales?: { orders: number; revenue: number } | null }>;
  forgotten: Array<Entry & { name: string }>;
  sheet: Array<{ staff_id: string; name: string; days: Record<string, number>; work_days: number; total_hours: number }>;
}

const onErr = (e: unknown) => toast(errorMessage(e), 'danger');
const VN = 7 * 3600_000;
const hhmm = (iso: string | null) => (iso ? new Date(Date.parse(iso) + VN).toISOString().slice(11, 16) : '…');
/** ISO → giá trị cho <input type="datetime-local"> theo giờ VN. */
const toLocal = (iso: string | null) => (iso ? new Date(Date.parse(iso) + VN).toISOString().slice(0, 16) : '');
const fromLocal = (v: string) => new Date(Date.parse(`${v}:00Z`) - VN).toISOString();
const hoursText = (h: number) => (Number.isInteger(h) ? `${h}` : h.toFixed(1)).replace('.', ',');

export function useAttendance(month?: string) {
  return useQuery({ queryKey: ['attendance', month ?? ''], queryFn: () => api<AttendanceData>('GET', `/attendance${month ? `?month=${month}` : ''}`), refetchInterval: 60_000 });
}

/** Cảnh báo vàng "Quên ra ca" cho Tổng quan (attendance.md luồng 5). */
export function ForgotClockOutWarning() {
  const q = useAttendance();
  const list = q.data?.forgotten ?? [];
  if (!list.length) return null;
  return (
    <div className="rounded border border-warn bg-warn-soft p-3 text-sm text-warn">
      <b>Quên ra ca:</b> {list.map((x) => `${x.name} (vào ${x.day.slice(8)}/${x.day.slice(5, 7)} ${hhmm(x.in_at)})`).join(', ')} — vào Cài đặt › Chấm công hôm nay để sửa giờ ra.
    </div>
  );
}

/** Thẻ "Chấm công hôm nay" (ui/management-panel.md › Cài đặt mục 1) — bảng gọn, link sang Bảng giờ công. */
export default function Attendance() {
  const [tab, setTab] = useState<'today' | 'sheet'>('today');
  return (
    <Panel
      title={tab === 'today' ? 'Chấm công hôm nay' : 'Bảng giờ công'}
      action={
        <Button size="sm" variant="ghost" className="text-info" onClick={() => setTab(tab === 'today' ? 'sheet' : 'today')}>
          {tab === 'today' ? 'Bảng giờ công →' : '← Chấm công hôm nay'}
        </Button>
      }
    >
      {tab === 'today' ? <Today /> : <Sheet />}
    </Panel>
  );
}

/** Giờ làm hôm nay của 1 NV: cộng các lượt trong ngày, lượt đang mở tính tới bây giờ. */
function workedHours(entries: Entry[], today: string): number {
  const now = Date.now();
  const ms = entries.filter((e) => e.day === today).reduce((a, e) => a + Math.max(0, (e.out_at ? Date.parse(e.out_at) : now) - Date.parse(e.in_at)), 0);
  return Math.round(ms / 360_000) / 10;
}

function Today() {
  const qc = useQueryClient();
  const q = useAttendance();
  const staffQ = useQuery({ queryKey: ['staff'], queryFn: () => api<{ items: Array<{ id: string; shift: string | null }> }>('GET', '/staff'), enabled: isManager() });
  const [edit, setEdit] = useState<(Entry & { name: string }) | null>(null);
  const clock = useMutation({
    mutationFn: (staffId: string) => {
      const id = uuidv7();
      return api<{ action: 'in' | 'out'; hours?: number }>('POST', '/attendance/clock', { id, staff_id: staffId }, { idempotencyKey: id });
    },
    onSuccess: (r) => {
      toast(r.action === 'in' ? 'Đã vào ca' : `Đã ra ca (${hoursText(r.hours ?? 0)} giờ)`);
      void qc.invalidateQueries({ queryKey: ['attendance'] });
    },
    onError: onErr,
  });
  if (q.isLoading) return <div className="text-muted">Đang tải…</div>;
  if (q.error) return <InfoBox>{errorMessage(q.error)}</InfoBox>;
  const d = q.data!;
  const shiftOf = (id: string) => staffQ.data?.items.find((x) => x.id === id)?.shift ?? null;
  const showSales = d.staff.some((x) => x.sales != null);
  return (
    <div className="flex flex-col gap-3">
      <ForgotClockOutWarning />
      {!d.staff.length ? (
        <EmptyState>Chưa có nhân viên</EmptyState>
      ) : (
        <Tbl minWidth={showSales ? 760 : 620}>
          <thead>
            <tr>
              <Th>Nhân viên</Th>
              <Th>Vào</Th>
              <Th>Ra</Th>
              <Th r>Giờ làm</Th>
              {showSales ? <Th r>Đơn · Doanh thu</Th> : null}
              <Th />
            </tr>
          </thead>
          <tbody>
            {d.staff.map((st) => {
              const self = st.id === d.me;
              const forgot = d.forgotten.find((f) => f.staff_id === st.id);
              const today = st.entries.filter((e) => e.day === d.today).sort((a, b) => a.in_at.localeCompare(b.in_at));
              const first = today[0];
              const last = today[today.length - 1];
              const editable = forgot ?? last;
              const shift = shiftOf(st.id);
              return (
                <tr key={st.id}>
                  <Td>
                    <b>{st.name}</b>
                    <div className="text-xs text-muted">
                      {st.role}
                      {shift ? ` · ca ${shift}` : ''}
                    </div>
                  </Td>
                  <Td className="tabular-nums">
                    {forgot ? (
                      <span className="flex flex-wrap items-center gap-1.5">
                        {forgot.day.slice(8)}/{forgot.day.slice(5, 7)} {hhmm(forgot.in_at)} <Pill tone="low">Quên ra ca</Pill>
                      </span>
                    ) : first ? (
                      hhmm(first.in_at)
                    ) : (
                      '—'
                    )}
                    {today.some((e) => e.edited) ? <Pill tone="low" className="ml-1.5">Đã sửa</Pill> : null}
                  </Td>
                  <Td className="tabular-nums">{st.working ? <Pill tone="ready">Đang làm</Pill> : last?.out_at ? hhmm(last.out_at) : '—'}</Td>
                  <Td r>{hoursText(workedHours(st.entries, d.today))}h</Td>
                  {showSales ? (
                    <Td r className="whitespace-nowrap">{st.sales?.orders ? `${st.sales.orders} · ${formatVnd(st.sales.revenue)}` : <span className="text-muted">—</span>}</Td>
                  ) : null}
                  <Td r className="whitespace-nowrap">
                    <span className="inline-flex gap-1.5">
                      {editable && !self ? (
                        <Button size="sm" variant="ghost" onClick={() => setEdit({ ...editable, name: st.name })}>
                          Sửa giờ
                        </Button>
                      ) : null}
                      <Button size="sm" disabled={self || clock.isPending} title={self ? 'Không tự chấm công cho mình' : undefined} onClick={() => clock.mutate(st.id)}>
                        {st.working ? 'Chấm ra' : 'Chấm vào'}
                      </Button>
                    </span>
                  </Td>
                </tr>
              );
            })}
          </tbody>
        </Tbl>
      )}
      <span className="text-xs text-muted">Quản lý bấm Chấm vào / Chấm ra cho từng người. Không ai tự chấm công cho mình. Sửa giờ phải ghi lý do.</span>
      {edit ? <EditModal entry={edit} onClose={() => setEdit(null)} /> : null}
    </div>
  );
}

function EditModal({ entry, onClose }: { entry: Entry & { name: string }; onClose: () => void }) {
  const qc = useQueryClient();
  const [inAt, setInAt] = useState(toLocal(entry.in_at));
  const [outAt, setOutAt] = useState(toLocal(entry.out_at));
  const [reason, setReason] = useState('');
  const save = useMutation({
    mutationFn: () => api('PATCH', `/attendance/${entry.id}`, { in_at: fromLocal(inAt), out_at: outAt ? fromLocal(outAt) : null, reason: reason.trim() }),
    onSuccess: () => {
      toast('Đã sửa giờ công');
      void qc.invalidateQueries({ queryKey: ['attendance'] });
      onClose();
    },
    onError: onErr,
  });
  return (
    <Modal
      title={`Sửa giờ — ${entry.name}`}
      onClose={onClose}
      footer={
        <>
          <Button onClick={onClose}>Hủy</Button>
          <Button variant="primary" disabled={!inAt || !reason.trim() || save.isPending} onClick={() => save.mutate()}>
            Lưu
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-3">
        <InfoBox>Chỉ sửa được giờ của hôm nay hoặc hôm qua. Mọi lần sửa đều ghi nhật ký (giờ cũ → giờ mới).</InfoBox>
        <Field label="Giờ vào">
          <Input type="datetime-local" value={inAt} onChange={(e) => setInAt(e.target.value)} />
        </Field>
        <Field label="Giờ ra (để trống nếu vẫn đang làm)">
          <Input type="datetime-local" value={outAt} onChange={(e) => setOutAt(e.target.value)} />
        </Field>
        <Field label="Lý do sửa (bắt buộc)">
          <Input value={reason} maxLength={200} placeholder="VD: quên bấm ra ca" onChange={(e) => setReason(e.target.value)} />
        </Field>
      </div>
    </Modal>
  );
}

async function downloadCsv(month: string) {
  const a = getAuth();
  const res = await fetch(`/api/v1/attendance?month=${month}&format=csv`, {
    headers: { ...(a.device ? { 'X-Device-Token': a.device } : {}), ...(a.session ? { Authorization: `Bearer ${a.session}` } : {}) },
  });
  if (!res.ok) throw new Error(`Lỗi ${res.status}`);
  const url = URL.createObjectURL(await res.blob());
  const link = document.createElement('a');
  link.href = url;
  link.download = `cham-cong-${month}.csv`;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function Sheet() {
  const [month, setMonth] = useState(() => new Date(Date.now() + VN).toISOString().slice(0, 7));
  const q = useAttendance(month);
  const days = (() => {
    const [y, m] = month.split('-').map(Number) as [number, number];
    const n = new Date(Date.UTC(y, m, 0)).getUTCDate();
    return Array.from({ length: n }, (_, i) => `${month}-${String(i + 1).padStart(2, '0')}`);
  })();
  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-end gap-2">
        <Field label="Tháng">
          <Input type="month" value={month} onChange={(e) => e.target.value && setMonth(e.target.value)} />
        </Field>
        <Button onClick={() => void downloadCsv(month).catch(onErr)}>Xuất CSV</Button>
      </div>
      <div className="text-xs text-muted">Chỉ tính các lượt đã ra ca. Bản này không tính lương — chủ tự tính từ bảng giờ công.</div>
      {q.isLoading ? <div className="text-muted">Đang tải…</div> : null}
      {q.data && !q.data.sheet.length ? <EmptyState>Chưa có giờ công trong tháng</EmptyState> : null}
      {q.data?.sheet.length ? (
        <div className="overflow-x-auto rounded border border-line bg-surface">
          <table className="w-full border-collapse text-sm">
            <thead>
              <tr className="bg-surface-2 text-xs text-muted">
                <th className="sticky left-0 bg-surface-2 p-2 text-left">Nhân viên</th>
                {days.map((d) => (
                  <th key={d} className="p-1 text-center font-normal">
                    {d.slice(8)}
                  </th>
                ))}
                <th className="p-2 text-right">Ngày công</th>
                <th className="p-2 text-right">Tổng giờ</th>
              </tr>
            </thead>
            <tbody>
              {q.data.sheet.map((r) => (
                <tr key={r.staff_id} className="border-t border-line">
                  <td className="sticky left-0 whitespace-nowrap bg-surface p-2 font-semibold">{r.name}</td>
                  {days.map((d) => (
                    <td key={d} className="p-1 text-center tabular-nums">
                      {r.days[d] != null ? hoursText(r.days[d]!) : ''}
                    </td>
                  ))}
                  <td className="p-2 text-right tabular-nums">{r.work_days}</td>
                  <td className="p-2 text-right font-semibold tabular-nums">{hoursText(r.total_hours)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : null}
    </div>
  );
}
