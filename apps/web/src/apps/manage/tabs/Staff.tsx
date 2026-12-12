/**
 * Nhân viên (ui/management-panel.md "Nhân viên", features/auth-permissions.md "Quản lý tài khoản", "Quản lý vai trò").
 * - Danh sách NV + vai trò, tạo / sửa / khóa TK (staff.create), đặt lại PIN (chỉ Chủ), lịch sử đăng nhập.
 * - Vai trò & bảng phân quyền (chỉ Chủ — EP-63): tạo, sao chép, đổi tên, xóa, sửa ma trận, so sánh 2 vai trò.
 */
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import clsx from 'clsx';
import { useMemo, useState } from 'react';
import { formatDateTime, formatVnd, PERMISSIONS, type PermDef, type PermMatrix, type PermValue } from '@pos/shared';
import { Button, EmptyState, Field, InfoBox, Input, Modal, Pill, Seg, Switch, Tabs, toast } from '../../../design-system/components';
import { api, errorMessage } from '../../../shared/api';
import { can, useManage } from '../session';
import Attendance from './Attendance';
import { Card, MoneyInput, Section, Select } from './form';

interface StaffRow {
  id: string;
  name: string;
  role_id: string;
  role_name: string;
  base: string;
  login: boolean;
  phone: string | null;
  shift: string | null;
  active: boolean;
  locked: boolean;
  has_pin: boolean;
  pin_locked_until: string | null;
  last_login: string | null;
}
interface RoleLite {
  id: string;
  name: string;
  base: string;
  login: boolean;
}
interface RoleFull extends RoleLite {
  permissions: PermMatrix;
  staff_count: number;
  deletable: boolean;
}

const BASE_LABEL: Record<string, string> = { owner: 'Chủ', manager: 'Quản lý', staff: 'Nhân viên', none: 'Không đăng nhập' };
const GROUP_LABEL: Record<PermDef['group'], string> = { pos: 'Bán hàng', cash: 'Tiền & két', stock: 'Kho', promo: 'Menu & khuyến mãi', report: 'Báo cáo', staff: 'Nhân sự & cài đặt' };
const SHIFTS = ['Sáng', 'Chiều', 'Cả ngày'];

const onErr = (e: unknown) => toast(errorMessage(e), 'danger');

export default function Staff() {
  const isOwner = useManage((s) => s.session?.staff.base === 'owner');
  const canClock = can('staff.clock') === 'yes';
  const [tab, setTab] = useState<'staff' | 'clock' | 'roles'>('staff');
  const tabs: Array<{ value: 'staff' | 'clock' | 'roles'; label: string }> = [
    { value: 'staff', label: 'Nhân viên' },
    ...(canClock ? [{ value: 'clock' as const, label: 'Chấm công' }] : []),
    ...(isOwner ? [{ value: 'roles' as const, label: 'Vai trò & phân quyền' }] : []),
  ];
  return (
    <div className="flex flex-col gap-4">
      {tabs.length > 1 ? <Tabs value={tab} onChange={setTab} tabs={tabs} /> : null}
      {tab === 'clock' && canClock ? <Attendance /> : tab === 'roles' && isOwner ? <Roles /> : <StaffList />}
    </div>
  );
}

// ================================================================= Nhân viên
function StaffList() {
  const qc = useQueryClient();
  const isOwner = useManage((s) => s.session?.staff.base === 'owner');
  const meId = useManage((s) => s.session?.staff.id);
  const q = useQuery({ queryKey: ['staff'], queryFn: () => api<{ items: StaffRow[]; roles: RoleLite[] }>('GET', '/staff') });
  const [edit, setEdit] = useState<StaffRow | 'new' | null>(null);
  const [pinFor, setPinFor] = useState<StaffRow | null>(null);
  const [logsFor, setLogsFor] = useState<StaffRow | null>(null);
  const canEdit = can('staff.create') === 'yes';
  const lock = useMutation({
    mutationFn: (x: { id: string; locked: boolean }) => api('PATCH', `/staff/${x.id}`, { locked: x.locked }),
    onSuccess: (_r, x) => (toast(x.locked ? 'Đã khóa tài khoản' : 'Đã mở khóa'), void qc.invalidateQueries({ queryKey: ['staff'] })),
    onError: onErr,
  });
  if (q.isLoading) return <EmptyState>Đang tải…</EmptyState>;
  if (!q.data) return <EmptyState>Không tải được danh sách NV</EmptyState>;
  const editableByMe = (x: StaffRow) => canEdit && (isOwner || (x.base !== 'owner' && x.base !== 'manager'));
  return (
    <Section title={`Nhân viên (${q.data.items.length})`} action={canEdit ? <Button size="sm" variant="primary" onClick={() => setEdit('new')}>+ Thêm NV</Button> : null}>
      <div className="flex flex-col divide-y divide-line rounded border border-line bg-surface">
        {q.data.items.map((x) => (
          <div key={x.id} className={clsx('flex flex-wrap items-center gap-3 px-3 py-2.5', (!x.active || x.locked) && 'opacity-70')}>
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-2 font-semibold">
                {x.name}
                <span className="font-normal text-muted">· {x.role_name}</span>
                {x.locked ? <Pill tone="danger">Đã khóa</Pill> : null}
                {!x.active ? <Pill tone="served">Nghỉ việc</Pill> : null}
                {x.pin_locked_until ? <Pill tone="low">Sai PIN — khóa tạm</Pill> : null}
                {x.login && !x.has_pin ? <Pill tone="low">Chưa có PIN</Pill> : null}
                {!x.login ? <Pill tone="stock">Không đăng nhập</Pill> : null}
              </div>
              <div className="text-sm text-muted">
                {x.phone ?? 'Chưa có SĐT'}
                {x.shift ? ` · Ca ${x.shift}` : ''}
                {x.last_login ? ` · Đăng nhập ${formatDateTime(Date.parse(x.last_login))}` : ''}
              </div>
            </div>
            <div className="flex flex-wrap gap-2">
              <Button size="sm" variant="ghost" onClick={() => setLogsFor(x)}>Lịch sử</Button>
              {editableByMe(x) ? <Button size="sm" onClick={() => setEdit(x)}>Sửa</Button> : null}
              {isOwner && x.login ? <Button size="sm" onClick={() => setPinFor(x)}>Đặt lại PIN</Button> : null}
              {editableByMe(x) && x.id !== meId ? (
                <Button size="sm" variant={x.locked ? 'default' : 'danger'} disabled={lock.isPending} onClick={() => (x.locked || confirm(`Khóa tài khoản ${x.name}? NV sẽ bị đăng xuất ngay.`)) && lock.mutate({ id: x.id, locked: !x.locked })}>
                  {x.locked ? 'Mở khóa' : 'Khóa'}
                </Button>
              ) : null}
            </div>
          </div>
        ))}
      </div>
      {edit ? <StaffForm row={edit === 'new' ? null : edit} roles={q.data.roles} onClose={() => setEdit(null)} /> : null}
      {pinFor ? <ResetPin row={pinFor} onClose={() => setPinFor(null)} /> : null}
      {logsFor ? <LoginHistory row={logsFor} onClose={() => setLogsFor(null)} /> : null}
    </Section>
  );
}

function StaffForm({ row, roles, onClose }: { row: StaffRow | null; roles: RoleLite[]; onClose: () => void }) {
  const qc = useQueryClient();
  const isOwner = useManage((s) => s.session?.staff.base === 'owner');
  const [name, setName] = useState(row?.name ?? '');
  const [roleId, setRoleId] = useState(row?.role_id ?? roles.find((r) => r.id === 'staff')?.id ?? roles[0]?.id ?? '');
  const [phone, setPhone] = useState(row?.phone ?? '');
  const [shift, setShift] = useState(row?.shift ?? '');
  const [pin, setPin] = useState('');
  const [active, setActive] = useState(row?.active ?? true);
  const role = roles.find((r) => r.id === roleId);
  const allowed = roles.filter((r) => isOwner || (r.base !== 'owner' && r.base !== 'manager'));
  const m = useMutation({
    mutationFn: () => {
      const b = { name: name.trim(), role_id: roleId, phone: phone || null, shift: shift || null };
      return row ? api('PATCH', `/staff/${row.id}`, { ...b, active }) : api('POST', '/staff', { ...b, pin: role?.login ? pin : null });
    },
    onSuccess: () => (toast(row ? 'Đã lưu' : 'Đã tạo tài khoản'), void qc.invalidateQueries({ queryKey: ['staff'] }), onClose()),
    onError: onErr,
  });
  const phoneOk = !phone || /^0\d{9}$/.test(phone);
  const pinOk = row || !role?.login || /^\d{5}$/.test(pin);
  return (
    <Modal
      title={row ? `Sửa · ${row.name}` : 'Thêm nhân viên'}
      onClose={onClose}
      footer={<Button variant="primary" size="lg" block disabled={!name.trim() || !roleId || !phoneOk || !pinOk || m.isPending} onClick={() => m.mutate()}>Lưu</Button>}
    >
      <div className="flex flex-col gap-3">
        <Field label="Tên">
          <Input autoFocus value={name} maxLength={40} onChange={(e) => setName(e.target.value)} />
        </Field>
        <Field label="Vai trò">
          <Select value={roleId} onChange={(e) => setRoleId(e.target.value)}>
            {allowed.map((r) => (
              <option key={r.id} value={r.id}>{r.name}{r.login ? '' : ' (không đăng nhập)'}</option>
            ))}
          </Select>
        </Field>
        <Field label="SĐT" hint="Dùng để chặn tích điểm vào SĐT nhân viên">
          <Input inputMode="tel" value={phone} maxLength={10} onChange={(e) => setPhone(e.target.value.replace(/\D/g, ''))} placeholder="09xxxxxxxx" />
        </Field>
        <Field label="Ca làm">
          <Seg value={shift} onChange={setShift} options={[{ value: '', label: '—' }, ...SHIFTS.map((x) => ({ value: x, label: x }))]} />
        </Field>
        {!row && role?.login ? (
          <Field label="PIN 5 số" hint="Không dùng 5 số giống nhau hoặc dãy liên tiếp (12345)">
            <Input num inputMode="numeric" type="password" autoComplete="new-password" maxLength={5} value={pin} onChange={(e) => setPin(e.target.value.replace(/\D/g, ''))} />
          </Field>
        ) : null}
        {row ? (
          <label className="flex items-center justify-between gap-2">
            <span>Đang làm việc</span>
            <Switch checked={active} label="Đang làm việc" onChange={setActive} />
          </label>
        ) : null}
        {row && role?.login && !row.has_pin ? <InfoBox tone="warn">NV chưa có PIN — Chủ đặt PIN trước khi chuyển sang vai trò có đăng nhập.</InfoBox> : null}
      </div>
    </Modal>
  );
}

function ResetPin({ row, onClose }: { row: StaffRow; onClose: () => void }) {
  const qc = useQueryClient();
  const [pin, setPin] = useState('');
  const [pin2, setPin2] = useState('');
  const m = useMutation({
    mutationFn: () => api('POST', `/staff/${row.id}/reset-pin`, { pin }),
    onSuccess: () => (toast(`Đã đặt lại PIN cho ${row.name}`), void qc.invalidateQueries({ queryKey: ['staff'] }), onClose()),
    onError: onErr,
  });
  const ok = /^\d{5}$/.test(pin) && pin === pin2;
  return (
    <Modal title={`Đặt lại PIN · ${row.name}`} onClose={onClose} footer={<Button variant="primary" size="lg" block disabled={!ok || m.isPending} onClick={() => m.mutate()}>Đặt PIN mới</Button>}>
      <div className="flex flex-col gap-3">
        <Field label="PIN mới (5 số)">
          <Input num autoFocus inputMode="numeric" type="password" autoComplete="new-password" maxLength={5} value={pin} onChange={(e) => setPin(e.target.value.replace(/\D/g, ''))} />
        </Field>
        <Field label="Nhập lại PIN">
          <Input num inputMode="numeric" type="password" autoComplete="new-password" maxLength={5} value={pin2} onChange={(e) => setPin2(e.target.value.replace(/\D/g, ''))} />
        </Field>
        {pin2.length === 5 && pin !== pin2 ? <InfoBox tone="danger">Hai lần nhập không khớp</InfoBox> : null}
        <InfoBox>PIN cũ hết hiệu lực ngay, kể cả đăng nhập offline trên máy POS.</InfoBox>
      </div>
    </Modal>
  );
}

const LOG_LABEL: Record<string, string> = { 'auth.login': 'Đăng nhập', 'auth.login_offline': 'Đăng nhập offline', 'auth.logout': 'Đăng xuất', 'auth.pin_fail': 'Sai PIN', 'auth.pin_locked': 'Khóa do sai PIN' };
function LoginHistory({ row, onClose }: { row: StaffRow; onClose: () => void }) {
  const q = useQuery({ queryKey: ['staff-logins', row.id], queryFn: () => api<{ items: Array<{ id: string; type: string; at: string; device: string | null; reason: string }> }>('GET', `/staff/${row.id}/logins`) });
  return (
    <Modal title={`Lịch sử đăng nhập · ${row.name}`} onClose={onClose} wide>
      {q.isLoading ? <EmptyState>Đang tải…</EmptyState> : null}
      {q.data && !q.data.items.length ? <EmptyState>Chưa có lịch sử</EmptyState> : null}
      <div className="flex flex-col divide-y divide-line">
        {q.data?.items.map((l) => (
          <div key={l.id} className="flex flex-wrap items-center gap-2 py-2">
            <span className="w-36 text-sm text-muted">{formatDateTime(Date.parse(l.at))}</span>
            <span className={clsx('font-semibold', (l.type === 'auth.pin_fail' || l.type === 'auth.pin_locked') && 'text-danger')}>{LOG_LABEL[l.type] ?? l.type}</span>
            <span className="text-sm text-muted">{l.device ?? ''}{l.reason ? ` · ${l.reason}` : ''}</span>
          </div>
        ))}
      </div>
    </Modal>
  );
}

// ================================================================= Vai trò & phân quyền (chỉ Chủ)
function Roles() {
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ['roles'], queryFn: () => api<{ permissions: PermDef[]; roles: RoleFull[] }>('GET', '/settings/permissions') });
  const [sel, setSel] = useState<string | null>(null);
  const [create, setCreate] = useState<{ copy_from?: string } | null>(null);
  const [rename, setRename] = useState<RoleFull | null>(null);
  const [compare, setCompare] = useState(false);
  const del = useMutation({
    mutationFn: (id: string) => api('DELETE', `/settings/roles/${id}`),
    onSuccess: () => (toast('Đã xóa vai trò'), setSel(null), void qc.invalidateQueries({ queryKey: ['roles'] })),
    onError: onErr,
  });
  if (q.isLoading) return <EmptyState>Đang tải…</EmptyState>;
  if (!q.data) return <EmptyState>Không tải được vai trò</EmptyState>;
  const role = q.data.roles.find((r) => r.id === sel) ?? null;
  return (
    <div className="flex flex-col gap-4">
      <Section
        title="Vai trò"
        action={
          <div className="flex gap-2">
            <Button size="sm" onClick={() => setCompare(true)}>So sánh</Button>
            <Button size="sm" variant="primary" onClick={() => setCreate({})}>+ Vai trò</Button>
          </div>
        }
      >
        <div className="grid grid-cols-[repeat(auto-fill,minmax(200px,1fr))] gap-2">
          {q.data.roles.map((r) => (
            <button
              key={r.id}
              type="button"
              onClick={() => setSel(r.id)}
              className={clsx('rounded border bg-surface p-3 text-left', sel === r.id ? 'border-accent ring-2 ring-accent' : 'border-line')}
            >
              <div className="font-semibold">{r.name}</div>
              <div className="text-sm text-muted">
                {BASE_LABEL[r.base] ?? r.base} · {r.staff_count} NV{r.login ? '' : ' · không đăng nhập'}
              </div>
            </button>
          ))}
        </div>
      </Section>
      {role ? (
        <Card>
          <div className="mb-3 flex flex-wrap items-center gap-2">
            <div className="flex-1 font-display text-lg font-bold">{role.name}</div>
            <Button size="sm" onClick={() => setRename(role)}>Đổi tên</Button>
            {role.base !== 'owner' ? <Button size="sm" onClick={() => setCreate({ copy_from: role.id })}>Sao chép</Button> : null}
            {role.deletable ? (
              <Button size="sm" variant="danger" disabled={role.staff_count > 0 || del.isPending} title={role.staff_count ? 'Còn NV dùng vai trò này' : undefined} onClick={() => confirm(`Xóa vai trò ${role.name}?`) && del.mutate(role.id)}>
                Xóa
              </Button>
            ) : null}
          </div>
          {role.base === 'owner' ? <InfoBox tone="info">Chủ luôn toàn quyền, hạn mức không giới hạn.</InfoBox> : <MatrixEditor key={role.id} role={role} defs={q.data.permissions} />}
        </Card>
      ) : (
        <InfoBox>Chọn 1 vai trò để xem và sửa bảng phân quyền.</InfoBox>
      )}
      {create ? <RoleCreate copyFrom={q.data.roles.find((r) => r.id === create.copy_from) ?? null} onClose={() => setCreate(null)} onDone={(id) => (setCreate(null), setSel(id))} /> : null}
      {rename ? <RoleRename role={rename} onClose={() => setRename(null)} /> : null}
      {compare ? <RoleCompare roles={q.data.roles} onClose={() => setCompare(false)} /> : null}
    </div>
  );
}

/** CMP-M-15 PermissionSelector: Được (accent) / Cần duyệt (warn) / Không (danger). */
function PermSelector({ def, value, onChange }: { def: PermDef; value: PermValue | undefined; onChange: (v: PermValue) => void }) {
  if (def.kind === 'num') {
    return (
      <div className="w-40">
        <MoneyInput value={typeof value === 'number' ? value : 0} onChange={(v) => onChange(v ?? 0)} />
      </div>
    );
  }
  const opts: Array<{ v: PermValue; label: string; tone: 'ok' | 'warn' | 'bad' }> =
    def.kind === 'bool'
      ? [{ v: true, label: 'Được', tone: 'ok' }, { v: false, label: 'Không', tone: 'bad' }]
      : def.kind === 'lvl2'
        ? [{ v: 'yes', label: 'Được', tone: 'ok' }, { v: 'no', label: 'Cần duyệt', tone: 'warn' }]
        : [{ v: 'yes', label: 'Được', tone: 'ok' }, { v: 'ask', label: 'Cần duyệt', tone: 'warn' }, { v: 'no', label: 'Không', tone: 'bad' }];
  return (
    <div className="flex gap-1 rounded-btn bg-surface-2 p-1" role="group" aria-label={def.label}>
      {opts.map((o) => {
        const on = value === o.v;
        return (
          <button
            key={String(o.v)}
            type="button"
            aria-pressed={on}
            onClick={() => onChange(o.v)}
            className={clsx(
              'min-h-[34px] whitespace-nowrap rounded-sm px-3 text-sm font-semibold',
              !on && 'text-muted',
              on && o.tone === 'ok' && 'bg-accent text-accent-fg',
              on && o.tone === 'warn' && 'bg-warn text-white',
              on && o.tone === 'bad' && 'bg-danger text-white',
            )}
          >
            {o.label}
          </button>
        );
      })}
    </div>
  );
}

function fmtPerm(def: PermDef | undefined, v: unknown): string {
  if (v === 'owner') return 'Toàn quyền';
  if (v == null) return '—';
  if (def?.kind === 'num') return formatVnd(Number(v));
  if (v === true || v === 'yes') return 'Được';
  if (v === 'ask' || (def?.kind === 'lvl2' && v === 'no')) return 'Cần duyệt';
  return 'Không';
}

function MatrixEditor({ role, defs }: { role: RoleFull; defs: PermDef[] }) {
  const qc = useQueryClient();
  const [draft, setDraft] = useState<PermMatrix>(role.permissions);
  const changed = useMemo(() => Object.fromEntries(defs.filter((d) => draft[d.key] !== role.permissions[d.key]).map((d) => [d.key, draft[d.key]])), [draft, role, defs]);
  const n = Object.keys(changed).length;
  const save = useMutation({
    mutationFn: () => api('PATCH', '/settings/permissions', { role_id: role.id, permissions: changed }),
    onSuccess: () => (toast(`Đã lưu ${n} thay đổi`), void qc.invalidateQueries({ queryKey: ['roles'] })),
    onError: onErr,
  });
  const login = useMutation({
    mutationFn: (v: boolean) => api('PATCH', `/settings/roles/${role.id}`, { login: v }),
    onSuccess: () => void qc.invalidateQueries({ queryKey: ['roles'] }),
    onError: onErr,
  });
  const groups = [...new Set(defs.map((d) => d.group))];
  return (
    <div className="flex flex-col gap-4">
      <label className="flex items-center justify-between gap-2">
        <span>Đăng nhập POS bằng PIN</span>
        <Switch checked={role.login} label="Đăng nhập POS" onChange={(v) => login.mutate(v)} />
      </label>
      {groups.map((g) => (
        <div key={g}>
          <div className="mb-1 text-label font-semibold uppercase text-muted">{GROUP_LABEL[g]}</div>
          <div className="flex flex-col divide-y divide-line rounded border border-line">
            {defs.filter((d) => d.group === g).map((d) => (
              <div key={d.key} className={clsx('flex flex-wrap items-center justify-between gap-2 px-3 py-2', d.key in changed && 'bg-warn-soft')}>
                <div>
                  <div className="font-semibold">{d.label}</div>
                  <div className="text-xs text-muted">{d.key}</div>
                </div>
                <PermSelector def={d} value={draft[d.key]} onChange={(v) => setDraft((m) => ({ ...m, [d.key]: v }))} />
              </div>
            ))}
          </div>
        </div>
      ))}
      <div className="sticky bottom-0 flex gap-2 bg-surface py-2">
        <Button disabled={!n} onClick={() => setDraft(role.permissions)}>Bỏ thay đổi</Button>
        <Button variant="primary" className="flex-1" disabled={!n || save.isPending} onClick={() => save.mutate()}>
          Lưu {n ? `(${n})` : ''}
        </Button>
      </div>
    </div>
  );
}

function RoleCreate({ copyFrom, onClose, onDone }: { copyFrom: RoleFull | null; onClose: () => void; onDone: (id: string) => void }) {
  const qc = useQueryClient();
  const [name, setName] = useState(copyFrom ? `${copyFrom.name} (bản sao)` : '');
  const [base, setBase] = useState<'manager' | 'staff' | 'none'>('staff');
  const m = useMutation({
    mutationFn: () => api<{ id: string }>('POST', '/settings/roles', copyFrom ? { name: name.trim(), copy_from: copyFrom.id } : { name: name.trim(), base, login: base !== 'none' }),
    onSuccess: (r) => (toast('Đã tạo vai trò'), void qc.invalidateQueries({ queryKey: ['roles'] }), void qc.invalidateQueries({ queryKey: ['staff'] }), onDone(r.id)),
    onError: onErr,
  });
  return (
    <Modal title={copyFrom ? `Sao chép · ${copyFrom.name}` : 'Tạo vai trò mới'} onClose={onClose} footer={<Button variant="primary" size="lg" block disabled={!name.trim() || m.isPending} onClick={() => m.mutate()}>Tạo</Button>}>
      <div className="flex flex-col gap-3">
        <Field label="Tên vai trò">
          <Input autoFocus value={name} maxLength={40} onChange={(e) => setName(e.target.value)} />
        </Field>
        {!copyFrom ? (
          <Field label="Dựa trên vai trò gốc" hint="Quyền ban đầu lấy theo vai trò gốc; sửa từng quyền sau khi tạo">
            <Seg value={base} onChange={setBase} options={[{ value: 'staff', label: 'Nhân viên' }, { value: 'manager', label: 'Quản lý' }, { value: 'none', label: 'Không ĐN' }]} />
          </Field>
        ) : (
          <InfoBox>Quyền giống hệt "{copyFrom.name}"; sửa từng quyền sau khi tạo.</InfoBox>
        )}
      </div>
    </Modal>
  );
}

function RoleRename({ role, onClose }: { role: RoleFull; onClose: () => void }) {
  const qc = useQueryClient();
  const [name, setName] = useState(role.name);
  const m = useMutation({
    mutationFn: () => api('PATCH', `/settings/roles/${role.id}`, { name: name.trim() }),
    onSuccess: () => (toast('Đã đổi tên'), void qc.invalidateQueries({ queryKey: ['roles'] }), void qc.invalidateQueries({ queryKey: ['staff'] }), onClose()),
    onError: onErr,
  });
  return (
    <Modal title="Đổi tên vai trò" onClose={onClose} footer={<Button variant="primary" size="lg" block disabled={!name.trim() || m.isPending} onClick={() => m.mutate()}>Lưu</Button>}>
      <Field label="Tên vai trò">
        <Input autoFocus value={name} maxLength={40} onChange={(e) => setName(e.target.value)} />
      </Field>
    </Modal>
  );
}

function RoleCompare({ roles, onClose }: { roles: RoleFull[]; onClose: () => void }) {
  const [a, setA] = useState(roles[1]?.id ?? roles[0]?.id ?? '');
  const [b, setB] = useState(roles[2]?.id ?? roles[0]?.id ?? '');
  const [diffOnly, setDiffOnly] = useState(false);
  const q = useQuery({
    queryKey: ['roles-compare', a, b],
    enabled: !!a && !!b,
    queryFn: () => api<{ a: RoleLite; b: RoleLite; rows: Array<{ key: string; label: string; group: PermDef['group']; a: unknown; b: unknown; same: boolean }> }>('GET', `/settings/roles/compare?a=${encodeURIComponent(a)}&b=${encodeURIComponent(b)}`),
  });
  const rows = (q.data?.rows ?? []).filter((r) => !diffOnly || !r.same);
  return (
    <Modal title="So sánh 2 vai trò" onClose={onClose} wide>
      <div className="flex flex-col gap-3">
        <div className="grid grid-cols-2 gap-2">
          <Select value={a} onChange={(e) => setA(e.target.value)} aria-label="Vai trò A">
            {roles.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}
          </Select>
          <Select value={b} onChange={(e) => setB(e.target.value)} aria-label="Vai trò B">
            {roles.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}
          </Select>
        </div>
        <label className="flex items-center gap-2">
          <Switch checked={diffOnly} label="Chỉ hiện khác nhau" onChange={setDiffOnly} /> Chỉ hiện quyền khác nhau
        </label>
        <table className="w-full border-collapse text-left">
          <thead>
            <tr className="text-label uppercase text-muted">
              <th className="py-1">Quyền</th>
              <th className="py-1">{q.data?.a.name}</th>
              <th className="py-1">{q.data?.b.name}</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => {
              const def = PERMISSIONS.find((p) => p.key === r.key);
              return (
                <tr key={r.key} className={clsx('border-t border-line', !r.same && 'bg-warn-soft')}>
                  <td className="py-1.5 pr-2">{r.label}</td>
                  <td className="py-1.5 pr-2">{fmtPerm(def, r.a)}</td>
                  <td className="py-1.5">{fmtPerm(def, r.b)}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
        {q.data && !rows.length ? <EmptyState>Hai vai trò giống nhau</EmptyState> : null}
      </div>
    </Modal>
  );
}
