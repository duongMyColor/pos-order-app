/**
 * Chấm công (bản đơn giản) — features/attendance.md.
 * "Chấm công hôm nay": nút Vào ca / Ra ca cho từng NV (không tự chấm cho mình), sửa giờ hôm nay/hôm qua có lý do.
 * "Bảng giờ công": NV × ngày = tổng giờ, số ngày công, tổng giờ tháng, xuất CSV.
 */
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { uuidv7 } from '@pos/shared';
import { Button, EmptyState, Field, InfoBox, Input, Modal, Pill, Tabs, toast } from '../../../design-system/components';
import { api, errorMessage, getAuth } from '../../../shared/api';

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
  staff: Array<{ id: string; name: string; role: string; working: boolean; open_id: string | null; entries: Entry[] }>;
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
      <b>Quên ra ca:</b> {list.map((x) => `${x.name} (vào ${x.day.slice(8)}/${x.day.slice(5, 7)} ${hhmm(x.in_at)})`).join(', ')} — vào NV › Chấm công để sửa giờ ra.
    </div>
  );
}

export default function Attendance() {
  const [tab, setTab] = useState<'today' | 'sheet'>('today');
  return (
    <div className="flex flex-col gap-3">
      <Tabs value={tab} onChange={setTab} tabs={[{ value: 'today', label: 'Chấm công hôm nay' }, { value: 'sheet', label: 'Bảng giờ công' }]} />
      {tab === 'today' ? <Today /> : <Sheet />}
    </div>
  );
}

function Today() {
  const qc = useQueryClient();
  const q = useAttendance();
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
  return (
    <div className="flex flex-col gap-3">
      <ForgotClockOutWarning />
      <div className="text-sm text-muted">Bấm "Vào ca" / "Ra ca" cho từng người. Không ai tự chấm công cho mình.</div>
      {!d.staff.length ? <EmptyState>Chưa có nhân viên</EmptyState> : null}
      {d.staff.map((st) => {
        const self = st.id === d.me;
        const forgot = d.forgotten.find((f) => f.staff_id === st.id);
        return (
          <div key={st.id} className="flex flex-col gap-2 rounded border border-line bg-surface p-3">
            <div className="flex items-center gap-2">
              <div className="min-w-0 flex-1">
                <div className="font-semibold">{st.name}</div>
                <div className="text-xs text-muted">{st.role}</div>
              </div>
              {st.working ? <Pill tone="ready">Đang trong ca</Pill> : null}
              {forgot ? <Pill tone="low">Quên ra ca</Pill> : null}
              <Button
                variant={st.working ? 'default' : 'primary'}
                disabled={self || clock.isPending}
                title={self ? 'Không tự chấm công cho mình' : undefined}
                onClick={() => clock.mutate(st.id)}
              >
                {st.working ? 'Ra ca' : 'Vào ca'}
              </Button>
            </div>
            {[...(forgot ? [forgot] : []), ...st.entries].map((e) => (
              <div key={e.id} className="flex items-center gap-2 text-sm">
                <span className="tabular-nums">
                  {e.day !== d.today ? `${e.day.slice(8)}/${e.day.slice(5, 7)} ` : ''}
                  {hhmm(e.in_at)} – {hhmm(e.out_at)}
                </span>
                {e.edited ? <Pill tone="low">Đã sửa</Pill> : null}
                {e.note ? <span className="truncate text-xs text-muted">{e.note}</span> : null}
                <span className="flex-1" />
                {!self ? (
                  <Button size="sm" variant="ghost" onClick={() => setEdit({ ...e, name: st.name })}>
                    Sửa giờ
                  </Button>
                ) : null}
              </div>
            ))}
          </div>
        );
      })}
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
