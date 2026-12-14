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
  staff: Array<{ id: string; name: string; role: string; working: boolean; open_id: string | null; entries: Entry[]; sales?: { orders: number; revenue: number } | null; leave?: { id: string; type: string; reason: string } | null }>;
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

const LEAVE_LABEL: Record<string, string> = { P: 'Phép', KP: 'K.phép', O: 'Ốm' };
const LEAVE_COLOR: Record<string, string> = { P: 'text-info', KP: 'text-danger', O: 'text-warn' };
const LEAVE_BG: Record<string, string> = { P: 'bg-info/10', KP: 'bg-danger/10', O: 'bg-warn/10' };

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
  const [tab, setTab] = useState<'today' | 'sheet' | 'payroll'>('today');
  const title = tab === 'today' ? 'Chấm công hôm nay' : tab === 'sheet' ? 'Bảng giờ công' : 'Bảng lương tháng';
  return (
    <Panel
      title={title}
      action={
        <div className="flex gap-2">
          {tab !== 'today' && <Button size="sm" variant="ghost" className="text-info" onClick={() => setTab('today')}>← Hôm nay</Button>}
          {tab !== 'sheet' && <Button size="sm" variant="ghost" className="text-info" onClick={() => setTab('sheet')}>Giờ công</Button>}
          {tab !== 'payroll' && <Button size="sm" variant="ghost" className="text-info" onClick={() => setTab('payroll')}>Bảng lương</Button>}
        </div>
      }
    >
      {tab === 'today' ? <Today /> : tab === 'sheet' ? <Sheet /> : <Payroll />}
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
  const [leaveTarget, setLeaveTarget] = useState<{ id: string; name: string } | null>(null);
  const cancelLeave = useMutation({
    mutationFn: (leaveId: string) => api('DELETE', `/attendance/leave/${leaveId}`),
    onSuccess: () => { toast('Đã hủy nghỉ'); void qc.invalidateQueries({ queryKey: ['attendance'] }); },
    onError: onErr,
  });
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
                      {st.leave ? (
                        <>
                          <Pill tone={st.leave.type === 'O' ? 'low' : st.leave.type === 'KP' ? 'danger' : 'new'}>
                            {LEAVE_LABEL[st.leave.type] ?? st.leave.type}
                          </Pill>
                          {!self ? (
                            <Button size="sm" variant="ghost" className="text-danger" disabled={cancelLeave.isPending} onClick={() => cancelLeave.mutate(st.leave!.id)}>
                              Hủy nghỉ
                            </Button>
                          ) : null}
                        </>
                      ) : (
                        <>
                          {editable && !self ? (
                            <Button size="sm" variant="ghost" onClick={() => setEdit({ ...editable, name: st.name })}>
                              Sửa giờ
                            </Button>
                          ) : null}
                          {!st.working && !first && !self ? (
                            <Button size="sm" variant="ghost" className="text-warn" onClick={() => setLeaveTarget({ id: st.id, name: st.name })}>
                              Nghỉ
                            </Button>
                          ) : null}
                          <Button size="sm" disabled={self || clock.isPending} title={self ? 'Không tự chấm công cho mình' : undefined} onClick={() => clock.mutate(st.id)}>
                            {st.working ? 'Chấm ra' : 'Chấm vào'}
                          </Button>
                        </>
                      )}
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
      {leaveTarget ? <LeaveModal staff={leaveTarget} today={d.today} onClose={() => setLeaveTarget(null)} /> : null}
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

const DAY_MS = 86_400_000;

function LeaveModal({ staff, today, onClose }: { staff: { id: string; name: string }; today: string; onClose: () => void }) {
  const qc = useQueryClient();
  const yesterday = new Date(Date.parse(today + 'T00:00:00Z') - DAY_MS).toISOString().slice(0, 10);
  const [day, setDay] = useState(today);
  const [type, setType] = useState<string>('P');
  const [reason, setReason] = useState('');
  const save = useMutation({
    mutationFn: () => {
      const id = uuidv7();
      return api('POST', '/attendance/leave', { id, staff_id: staff.id, day, type, reason: reason.trim() });
    },
    onSuccess: () => {
      toast('Đã ghi nghỉ');
      void qc.invalidateQueries({ queryKey: ['attendance'] });
      onClose();
    },
    onError: onErr,
  });
  return (
    <Modal
      title={`Ghi nghỉ — ${staff.name}`}
      onClose={onClose}
      footer={
        <>
          <Button onClick={onClose}>Hủy</Button>
          <Button variant="primary" disabled={!reason.trim() || save.isPending} onClick={() => save.mutate()}>
            Ghi nghỉ
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-3">
        <Field label="Ngày">
          <div className="flex gap-2">
            <Button size="sm" variant={day === today ? 'primary' : 'ghost'} onClick={() => setDay(today)}>Hôm nay</Button>
            <Button size="sm" variant={day === yesterday ? 'primary' : 'ghost'} onClick={() => setDay(yesterday)}>Hôm qua</Button>
          </div>
        </Field>
        <Field label="Loại nghỉ">
          <div className="flex gap-2">
            {(['P', 'KP', 'O'] as const).map((t) => (
              <Button key={t} size="sm" variant={type === t ? 'primary' : 'ghost'} onClick={() => setType(t)}>
                {LEAVE_LABEL[t]}
              </Button>
            ))}
          </div>
        </Field>
        <Field label="Lý do (bắt buộc)">
          <Input value={reason} maxLength={200} placeholder="VD: nghỉ phép năm, ốm, việc gia đình" onChange={(e) => setReason(e.target.value)} />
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
      <div className="text-xs text-muted">Chỉ tính các lượt đã ra ca. Xem Bảng lương để tính lương từ giờ công.</div>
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

// ================================================================= Bảng lương tháng (attendance.md "Bảng lương tháng")
interface PayrollRow {
  staff_id: string;
  name: string;
  wage_type: 'hourly' | 'daily' | 'monthly';
  wage_rate: number;
  days_worked: number;
  total_hours: number;
  days: Record<string, number>;
  leaves: Record<string, { type: string; reason: string; id: string }>;
  paid_leave_days: number;
  salary: number;
}
interface PayrollData {
  month: string;
  payroll: PayrollRow[];
  total_salary: number;
  already_booked: boolean;
  paid_leave: boolean;
}

const WAGE_SHORT: Record<string, string> = { hourly: 'Giờ', daily: 'Ngày', monthly: 'Tháng' };

export function Payroll() {
  const qc = useQueryClient();
  const [month, setMonth] = useState(() => new Date(Date.now() + VN).toISOString().slice(0, 7));
  const q = useQuery({ queryKey: ['payroll', month], queryFn: () => api<PayrollData>('GET', `/attendance/payroll?month=${month}`) });
  const book = useMutation({
    mutationFn: () => api('POST', '/attendance/payroll/book', { month }),
    onSuccess: () => {
      toast('Đã ghi lương vào sổ sách');
      void qc.invalidateQueries({ queryKey: ['payroll'] });
      void qc.invalidateQueries({ queryKey: ['books'] });
    },
    onError: onErr,
  });
  const d = q.data;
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
      </div>
      <div className="text-xs text-muted">Lương tính từ giờ công × đơn giá. Cài loại lương và đơn giá ở Nhân viên › Sửa.</div>
      {q.isLoading ? <div className="text-muted">Đang tải…</div> : null}
      {q.error ? <InfoBox tone="danger">{errorMessage(q.error)}</InfoBox> : null}
      {d && !d.payroll.length ? <EmptyState>Chưa có dữ liệu chấm công trong tháng</EmptyState> : null}
      {d && d.payroll.length ? (
        <>
          <div className="overflow-x-auto rounded border border-line bg-surface">
            <table className="w-full border-collapse text-sm">
              <thead>
                <tr className="bg-surface-2 text-xs text-muted">
                  <th className="sticky left-0 z-10 bg-surface-2 p-2 text-left">NV</th>
                  <th className="p-1 text-center font-normal">Loại</th>
                  <th className="p-1 text-right font-normal">Đơn giá</th>
                  {days.map((dd) => (
                    <th key={dd} className="p-1 text-center font-normal">{dd.slice(8)}</th>
                  ))}
                  <th className="p-2 text-right">Ngày</th>
                  {d.paid_leave ? <th className="p-2 text-right">N.phép</th> : null}
                  <th className="p-2 text-right">Giờ</th>
                  <th className="p-2 text-right">Lương</th>
                </tr>
              </thead>
              <tbody>
                {d.payroll.map((r) => (
                  <tr key={r.staff_id} className="border-t border-line">
                    <td className="sticky left-0 z-10 whitespace-nowrap bg-surface p-2 font-semibold">{r.name}</td>
                    <td className="p-1 text-center text-xs text-muted">{WAGE_SHORT[r.wage_type]}</td>
                    <td className="whitespace-nowrap p-1 text-right tabular-nums text-xs">{formatVnd(r.wage_rate)}</td>
                    {days.map((dd) => {
                      const lv = r.leaves[dd];
                      return (
                        <td key={dd} className={`p-1 text-center tabular-nums ${lv ? LEAVE_BG[lv.type] ?? '' : ''}`} title={lv ? `${LEAVE_LABEL[lv.type] ?? lv.type}: ${lv.reason}` : undefined}>
                          {lv ? <span className={`text-xs font-semibold ${LEAVE_COLOR[lv.type] ?? ''}`}>{lv.type}</span> : r.days[dd] != null ? hoursText(r.days[dd]!) : ''}
                        </td>
                      );
                    })}
                    <td className="p-2 text-right tabular-nums">{r.days_worked}</td>
                    {d.paid_leave ? <td className="p-2 text-right tabular-nums">{r.paid_leave_days || ''}</td> : null}
                    <td className="p-2 text-right tabular-nums">{hoursText(r.total_hours)}</td>
                    <td className="p-2 text-right font-semibold tabular-nums">{formatVnd(r.salary)}</td>
                  </tr>
                ))}
                <tr className="border-t-2 border-line font-bold">
                  <td className="sticky left-0 z-10 bg-surface p-2" colSpan={3}>Tổng</td>
                  {days.map((dd) => {
                    const total = d.payroll.reduce((a, r) => a + (r.days[dd] ?? 0), 0);
                    return <td key={dd} className="p-1 text-center tabular-nums">{total ? hoursText(total) : ''}</td>;
                  })}
                  <td className="p-2 text-right tabular-nums">{d.payroll.reduce((a, r) => a + r.days_worked, 0)}</td>
                  {d.paid_leave ? <td className="p-2 text-right tabular-nums">{d.payroll.reduce((a, r) => a + r.paid_leave_days, 0) || ''}</td> : null}
                  <td className="p-2 text-right tabular-nums">{hoursText(d.payroll.reduce((a, r) => a + r.total_hours, 0))}</td>
                  <td className="p-2 text-right tabular-nums">{formatVnd(d.total_salary)}</td>
                </tr>
              </tbody>
            </table>
          </div>
          {d.already_booked ? (
            <InfoBox tone="info">Đã ghi lương tháng {month} vào sổ sách.</InfoBox>
          ) : (
            <Button variant="primary" disabled={book.isPending || !d.total_salary} onClick={() => book.mutate()}>
              Ghi vào sổ sách
            </Button>
          )}
        </>
      ) : null}
    </div>
  );
}
