/**
 * Nhân viên (ui/management-panel.md "Nhân viên", features/auth-permissions.md "Quản lý tài khoản", "Quản lý vai trò").
 * - Danh sách NV + vai trò, tạo / sửa / khóa TK (staff.create), đặt lại PIN (chỉ Chủ), lịch sử đăng nhập.
 * - Vai trò & bảng phân quyền (chỉ Chủ — EP-63): tạo, sao chép, đổi tên, xóa, sửa ma trận, bảng so sánh tất cả vai trò.
 */
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import clsx from 'clsx';
import { useMemo, useState } from 'react';
import { formatDateTime, formatVnd, PERM_FIXED, PERM_GROUPS, type PermDef, type PermMatrix, type PermValue } from '@pos/shared';
import { Button, EmptyState, Field, InfoBox, Input, Modal, Pill, Seg, Switch, toast } from '../../../design-system/components';
import { api, errorMessage } from '../../../shared/api';
import { can, useManage } from '../session';
import { Panel } from '../sections/Panel';
import { Tbl, Td, Th } from '../sections/config/table';
import { MoneyInput, Select } from './form';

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
  wage_type: 'hourly' | 'daily' | 'monthly';
  wage_rate: number;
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
  staff_names?: string[];
  deletable: boolean;
}

const BASE_LABEL: Record<string, string> = { owner: 'Toàn quyền', manager: 'Giao diện Quản lý (4 mục)', staff: 'Giao diện NV order (3 mục)', none: 'Chỉ chấm công' };
const SHIFTS = ['Sáng', 'Chiều', 'Cả ngày'];

const onErr = (e: unknown) => toast(errorMessage(e), 'danger');

/**
 * Cài đặt mục 2–3 (ui/management-panel.md v0.2): thẻ "Tài khoản" (QL + Chủ) và thẻ "Phân quyền" (chỉ Chủ).
 * Chấm công là thẻ riêng (tabs/Attendance.tsx).
 */
export default function Staff() {
  const isOwner = useManage((s) => s.session?.staff.base === 'owner');
  return (
    <>
      <StaffList />
      {isOwner ? <Roles /> : null}
    </>
  );
}

// ================================================================= Tài khoản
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
  const setRole = useMutation({
    mutationFn: (x: { id: string; role_id: string }) => api('PATCH', `/staff/${x.id}`, { role_id: x.role_id }),
    onSuccess: () => (toast('Đã đổi vai trò'), void qc.invalidateQueries({ queryKey: ['staff'] }), void qc.invalidateQueries({ queryKey: ['roles'] })),
    onError: onErr,
  });
  const editableByMe = (x: StaffRow) => canEdit && (isOwner || (x.base !== 'owner' && x.base !== 'manager'));
  const allowedRoles = (q.data?.roles ?? []).filter((r) => isOwner || (r.base !== 'owner' && r.base !== 'manager'));
  return (
    <Panel title="Tài khoản" action={canEdit ? <Button size="sm" variant="primary" onClick={() => setEdit('new')}>+ Thêm NV</Button> : null}>
      {q.isLoading ? <EmptyState>Đang tải…</EmptyState> : null}
      {!q.isLoading && !q.data ? <EmptyState>Không tải được danh sách NV</EmptyState> : null}
      {q.data ? (
        <Tbl minWidth={720}>
          <thead>
            <tr>
              <Th>Tên</Th>
              <Th>Vai trò</Th>
              <Th>Đăng nhập</Th>
              <Th />
            </tr>
          </thead>
          <tbody>
            {q.data.items.map((x) => (
              <tr key={x.id} className={clsx((!x.active || x.locked) && 'opacity-70')}>
                <Td>
                  <div className="flex flex-wrap items-center gap-1.5">
                    <b>{x.name}</b>
                    {x.locked ? <Pill tone="danger">Đã khóa</Pill> : null}
                    {!x.active ? <Pill tone="served">Nghỉ việc</Pill> : null}
                    {x.pin_locked_until ? <Pill tone="low">Sai PIN — khóa tạm</Pill> : null}
                  </div>
                  <div className="text-xs text-muted">
                    {x.phone ?? 'Chưa có SĐT'}
                    {x.shift ? ` · Ca ${x.shift}` : ''}
                  </div>
                </Td>
                <Td>
                  {editableByMe(x) && x.base !== 'owner' ? (
                    <select
                      aria-label={`Vai trò của ${x.name}`}
                      className="min-h-9 rounded-btn border border-line bg-surface px-2 text-sm text-fg"
                      value={x.role_id}
                      disabled={setRole.isPending}
                      onChange={(e) => setRole.mutate({ id: x.id, role_id: e.target.value })}
                    >
                      {allowedRoles.filter((r) => r.base !== 'owner').map((r) => (
                        <option key={r.id} value={r.id}>{r.name}</option>
                      ))}
                    </select>
                  ) : (
                    x.role_name
                  )}
                </Td>
                <Td className="text-muted">
                  {!x.login ? 'Không đăng nhập' : x.has_pin ? 'PIN 5 số' : <Pill tone="low">Chưa có PIN</Pill>}
                  {x.last_login ? <div className="text-xs">Lần cuối {formatDateTime(Date.parse(x.last_login))}</div> : null}
                </Td>
                <Td r className="whitespace-nowrap">
                  <span className="inline-flex flex-wrap justify-end gap-1.5">
                    <Button size="sm" variant="ghost" onClick={() => setLogsFor(x)}>Lịch sử</Button>
                    {editableByMe(x) ? <Button size="sm" onClick={() => setEdit(x)}>Sửa</Button> : null}
                    {isOwner && x.login ? <Button size="sm" onClick={() => setPinFor(x)}>Đặt lại PIN</Button> : null}
                    {editableByMe(x) && x.id !== meId ? (
                      <Button size="sm" variant={x.locked ? 'default' : 'danger'} disabled={lock.isPending} onClick={() => (x.locked || confirm(`Khóa tài khoản ${x.name}? NV sẽ bị đăng xuất ngay.`)) && lock.mutate({ id: x.id, locked: !x.locked })}>
                        {x.locked ? 'Mở khóa' : 'Khóa'}
                      </Button>
                    ) : null}
                  </span>
                </Td>
              </tr>
            ))}
          </tbody>
        </Tbl>
      ) : null}
      {edit && q.data ? <StaffForm row={edit === 'new' ? null : edit} roles={q.data.roles} onClose={() => setEdit(null)} /> : null}
      {pinFor ? <ResetPin row={pinFor} onClose={() => setPinFor(null)} /> : null}
      {logsFor ? <LoginHistory row={logsFor} onClose={() => setLogsFor(null)} /> : null}
    </Panel>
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
  const [wageType, setWageType] = useState<'hourly' | 'daily' | 'monthly'>(row?.wage_type ?? 'daily');
  const [wageRate, setWageRate] = useState<number | null>(row?.wage_rate ?? 0);
  const role = roles.find((r) => r.id === roleId);
  const allowed = roles.filter((r) => isOwner || (r.base !== 'owner' && r.base !== 'manager'));
  const m = useMutation({
    mutationFn: () => {
      const b = { name: name.trim(), role_id: roleId, phone: phone || null, shift: shift || null, wage_type: wageType, wage_rate: wageRate ?? 0 };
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
        <Field label="Loại lương" hint="Dùng để tính bảng lương từ chấm công">
          <Seg value={wageType} onChange={(v) => setWageType(v as typeof wageType)} options={[{ value: 'hourly', label: 'Theo giờ' }, { value: 'daily', label: 'Theo ngày' }, { value: 'monthly', label: 'Theo tháng' }]} />
        </Field>
        <Field label={wageType === 'hourly' ? 'Đơn giá / giờ' : wageType === 'daily' ? 'Đơn giá / ngày' : 'Lương tháng'}>
          <MoneyInput value={wageRate} onChange={setWageRate} />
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
/** Đếm việc "tự làm" / "cần duyệt" của 1 vai trò (bỏ qua hạn mức số). */
function roleSummary(r: RoleFull, defs: PermDef[]): string {
  if (r.base === 'owner') return 'Làm được mọi việc';
  let y = 0;
  let a = 0;
  for (const d of defs) {
    if (d.kind === 'num') continue;
    const v = r.permissions[d.key];
    if (v === true || v === 'yes') y++;
    else if (v === 'ask' || (d.kind === 'lvl2' && v === 'no')) a++;
  }
  return `${y} việc tự làm · ${a} cần duyệt`;
}

function Roles() {
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ['roles'], queryFn: () => api<{ permissions: PermDef[]; roles: RoleFull[] }>('GET', '/settings/permissions') });
  const [sel, setSel] = useState<string | null>(null);
  const [create, setCreate] = useState<{ copy_from?: string } | null>(null);
  const [rename, setRename] = useState<RoleFull | null>(null);
  const del = useMutation({
    mutationFn: (id: string) => api('DELETE', `/settings/roles/${id}`),
    onSuccess: () => (toast('Đã xóa vai trò'), setSel(null), void qc.invalidateQueries({ queryKey: ['roles'] })),
    onError: onErr,
  });
  const roles = q.data?.roles ?? [];
  const role = roles.find((r) => r.id === sel) ?? roles.find((r) => r.base === 'manager') ?? roles.find((r) => r.base !== 'owner') ?? roles[0] ?? null;
  return (
    <Panel
      title="Phân quyền"
      note="Bấm vào một vai trò để xem và đổi quyền. Gán người vào vai trò ở bảng Tài khoản phía trên."
      action={<Button variant="primary" onClick={() => setCreate({})}>+ Thêm vai trò</Button>}
    >
      {q.isLoading ? <EmptyState>Đang tải…</EmptyState> : null}
      {!q.isLoading && !q.data ? <EmptyState>Không tải được vai trò</EmptyState> : null}
      {q.data ? (
        <>
          <div className="flex flex-wrap gap-2">
            {roles.map((r) => (
              <button
                key={r.id}
                type="button"
                aria-pressed={role?.id === r.id}
                onClick={() => setSel(r.id)}
                className={clsx('flex min-w-[180px] flex-col items-start gap-0.5 rounded-[12px] border-2 px-3 py-2.5 text-left', role?.id === r.id ? 'border-accent bg-accent-soft' : 'border-line bg-surface')}
              >
                <b>{r.name}</b>
                <span className="text-xs text-muted">{r.staff_count} người{r.login ? '' : ' · không đăng nhập'}</span>
                <span className="text-xs">{roleSummary(r, q.data!.permissions)}</span>
              </button>
            ))}
          </div>
          {role ? (
            <div className="flex flex-col gap-3 rounded-[12px] border border-line bg-surface px-3.5 py-3">
              <div className="flex flex-wrap items-start justify-between gap-2.5">
                <div className="flex flex-col gap-0.5">
                  <h4 className="m-0 font-display text-[17px] font-bold">{role.name}</h4>
                  <span className="text-sm text-muted">
                    {BASE_LABEL[role.base] ?? role.base}
                    {role.base !== 'owner' && role.base !== 'none' ? (role.login ? ' · đăng nhập bằng PIN' : ' · không đăng nhập') : ''} · {role.staff_count} người
                    {role.staff_names?.length ? `: ${role.staff_names.join(', ')}` : ''}
                  </span>
                </div>
                <div className="flex flex-wrap gap-1.5">
                  <Button size="sm" onClick={() => setRename(role)}>Đổi tên</Button>
                  {role.base !== 'owner' ? <Button size="sm" onClick={() => setCreate({ copy_from: role.id })}>Nhân bản</Button> : null}
                  {role.deletable ? (
                    <Button size="sm" variant="danger" disabled={role.staff_count > 0 || del.isPending} title={role.staff_count ? 'Còn NV dùng vai trò này' : undefined} onClick={() => confirm(`Xóa vai trò ${role.name}?`) && del.mutate(role.id)}>
                      Xóa vai trò
                    </Button>
                  ) : null}
                </div>
              </div>
              {role.base === 'owner' ? <InfoBox tone="info">Chủ cửa hàng luôn có toàn quyền, hạn mức không giới hạn, không chỉnh được.</InfoBox> : <MatrixEditor key={role.id} role={role} defs={q.data.permissions} />}
            </div>
          ) : null}
          <RoleMatrix roles={roles} defs={q.data.permissions} />
          <span className="text-sm text-muted">Giảm giá tay đã bỏ, chỉ còn khuyến mãi chủ cài. Phân quyền, tài khoản Quản lý và giá vốn chỉ chủ làm. Mọi lần đổi quyền đều ghi nhật ký.</span>
        </>
      ) : null}
      {create ? <RoleCreate copyFrom={roles.find((r) => r.id === create.copy_from) ?? null} onClose={() => setCreate(null)} onDone={(id) => (setCreate(null), setSel(id))} /> : null}
      {rename ? <RoleRename role={rename} onClose={() => setRename(null)} /> : null}
    </Panel>
  );
}

/** CMP-M-15 PermissionSelector — nhãn theo auth-permissions.md: bool Không/Có · lvl3 Không/Cần duyệt/Tự làm · lvl2 Cần duyệt/Tự làm. */
function PermSelector({ def, value, onChange }: { def: PermDef; value: PermValue | undefined; onChange: (v: PermValue) => void }) {
  if (def.kind === 'num') {
    return (
      <div className="flex w-44 items-center gap-1.5">
        <MoneyInput value={typeof value === 'number' ? value : 0} onChange={(v) => onChange(v ?? 0)} />
        <span className="text-muted">₫</span>
      </div>
    );
  }
  const opts = levelOpts(def);
  return (
    <div className="inline-flex gap-[3px] rounded-[9px] bg-surface-2 p-[3px]" role="group" aria-label={def.label}>
      {opts.map((o) => {
        const on = value === o.v;
        return (
          <button
            key={String(o.v)}
            type="button"
            aria-pressed={on}
            onClick={() => onChange(o.v)}
            className={clsx(
              'min-h-9 whitespace-nowrap rounded-[7px] px-3 text-sm font-semibold',
              !on && 'text-muted',
              on && o.tone === 'ok' && 'bg-accent text-accent-fg',
              on && o.tone === 'warn' && 'bg-warn-soft text-warn shadow',
              on && o.tone === 'bad' && 'bg-surface text-danger shadow',
            )}
          >
            {o.label}
          </button>
        );
      })}
    </div>
  );
}

/** Các mức của 1 quyền (nhãn riêng theo `def.opts` nếu có — VD Chốt ca: Chỉ đếm két / Đối soát, xác nhận). */
function levelOpts(def: PermDef): Array<{ v: PermValue; label: string; tone: 'ok' | 'warn' | 'bad' }> {
  const o = def.opts ?? {};
  if (def.kind === 'bool') return [{ v: false, label: o.no ?? 'Không', tone: 'bad' }, { v: true, label: o.yes ?? 'Có', tone: 'ok' }];
  if (def.kind === 'lvl2') return [{ v: 'no', label: o.no ?? 'Cần duyệt', tone: 'warn' }, { v: 'yes', label: o.yes ?? 'Tự làm', tone: 'ok' }];
  return [{ v: 'no', label: o.no ?? 'Không', tone: 'bad' }, { v: 'ask', label: o.ask ?? 'Cần duyệt', tone: 'warn' }, { v: 'yes', label: o.yes ?? 'Tự làm', tone: 'ok' }];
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
  const groups = PERM_GROUPS.filter((g) => defs.some((d) => d.group === g.key));
  return (
    <div className="flex flex-col gap-4">
      <label className="flex items-center justify-between gap-2">
        <span>Đăng nhập POS bằng PIN</span>
        <Switch checked={role.login} label="Đăng nhập POS" onChange={(v) => login.mutate(v)} />
      </label>
      {groups.map((g) => (
        <div key={g.key} className="flex flex-col">
          <div className="border-b border-line pb-1.5 pt-1 text-xs font-bold uppercase tracking-[.05em] text-muted">
            <span aria-hidden="true">{g.icon}</span> {g.name}
          </div>
          {defs.filter((d) => d.group === g.key).map((d) => (
            <div key={d.key} className={clsx('flex flex-wrap items-center justify-between gap-4 border-b border-dashed border-line py-2.5 last:border-b-0', d.key in changed && 'bg-warn-soft')}>
              <div className="flex min-w-0 flex-[1_1_280px] flex-col gap-0.5">
                <b>{d.label}</b>
                {d.desc ? <span className="text-[12.5px] text-muted">{d.desc}</span> : null}
              </div>
              <PermSelector def={d} value={draft[d.key]} onChange={(v) => setDraft((m) => ({ ...m, [d.key]: v }))} />
            </div>
          ))}
        </div>
      ))}
      {n ? (
      <div className="sticky bottom-0 flex gap-2 bg-surface py-2">
        <Button disabled={!n} onClick={() => setDraft(role.permissions)}>Bỏ thay đổi</Button>
        <Button variant="primary" className="flex-1" disabled={!n || save.isPending} onClick={() => save.mutate()}>
          Lưu {n ? `(${n})` : ''}
        </Button>
      </div>
      ) : null}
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
            <Seg value={base} onChange={setBase} options={[{ value: 'staff', label: 'Tài khoản' }, { value: 'manager', label: 'Quản lý' }, { value: 'none', label: 'Không ĐN' }]} />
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

/** "Xem bảng so sánh tất cả vai trò": mọi quyền × mọi vai trò (dữ liệu từ /settings/permissions), cuối bảng là các việc cố định. */
function RoleMatrix({ roles, defs }: { roles: RoleFull[]; defs: PermDef[] }) {
  const cell = (r: RoleFull, d: PermDef) => {
    if (d.kind === 'num') return r.base === 'owner' ? 'Không giới hạn' : formatVnd(Number(r.permissions[d.key] ?? 0));
    const v = r.base === 'owner' ? (d.kind === 'bool' ? true : 'yes') : r.permissions[d.key];
    const o = levelOpts(d).find((x) => x.v === v) ?? levelOpts(d)[0]!;
    return <Pill tone={o.tone === 'ok' ? 'ready' : o.tone === 'warn' ? 'low' : 'stock'}>{o.label}</Pill>;
  };
  return (
    <details className="group">
      <summary className="cursor-pointer py-1 font-semibold text-info">Xem bảng so sánh tất cả vai trò</summary>
      <Tbl minWidth={180 + roles.length * 130}>
        <thead>
          <tr>
            <Th>Quyền</Th>
            {roles.map((r) => <Th key={r.id}>{r.name}</Th>)}
          </tr>
        </thead>
        <tbody>
          {PERM_GROUPS.filter((g) => defs.some((d) => d.group === g.key)).map((g) => [
            <tr key={g.key}>
              <td colSpan={roles.length + 1} className="border-b border-line bg-surface-2 px-2.5 py-2 font-bold">
                <span aria-hidden="true">{g.icon}</span> {g.name}
              </td>
            </tr>,
            ...defs.filter((d) => d.group === g.key).map((d) => (
              <tr key={d.key}>
                <Td>{d.label}</Td>
                {roles.map((r) => <Td key={r.id}>{cell(r, d)}</Td>)}
              </tr>
            )),
          ])}
          <tr>
            <td colSpan={roles.length + 1} className="border-b border-line bg-surface-2 px-2.5 py-2 font-bold">
              <span aria-hidden="true">🔒</span> Cố định, không chỉnh được
            </td>
          </tr>
          {PERM_FIXED.map(([k, v]) => (
            <tr key={k}>
              <Td>{k}</Td>
              <Td colSpan={roles.length} className="text-muted">{v}</Td>
            </tr>
          ))}
        </tbody>
      </Tbl>
    </details>
  );
}
