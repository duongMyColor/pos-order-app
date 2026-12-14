/**
 * Chấm công (bản đơn giản) — features/attendance.md, EP-65 / EP-66 / EP-67.
 * Người có quyền staff.clock chấm cho NV khác; không ai tự chấm cho mình.
 */
import { and, asc, eq, gte, isNull, lt, lte, sql } from 'drizzle-orm';
import { Hono } from 'hono';
import { businessDate, ErrorCode, uuidv7 } from '@pos/shared';
import { z } from 'zod';
import type { AppEnv } from '../env';
import { schema } from '../db/client';
import { body, err, iso, now } from '../lib/http';
import { denyDisplay, permLevel, requireBase, requirePerm, requireSession } from '../middleware/auth';
import { idempotent } from '../middleware/idempotency';
import { AuditType, auditStmt } from '../services/audit';
import { assertBookOpen } from '../services/books-lock';
import { soldIn } from '../services/books-calc';

const s = schema;
export const attendanceRoutes = new Hono<AppEnv>();
attendanceRoutes.use('*', requireSession, denyDisplay);

const DAY = 86_400_000;
const hoursOf = (ms: number) => Math.round(ms / 36_000) / 100; // 2 chữ số thập phân
const fmtTime = (ms: number) => new Date(ms + 7 * 3600_000).toISOString().slice(11, 16);

const pubRow = (a: typeof s.attendance.$inferSelect) => ({
  id: a.id,
  staff_id: a.staff_id,
  day: a.day,
  in_at: iso(a.in_at),
  out_at: a.out_at ? iso(a.out_at) : null,
  clocked_by: a.clocked_by,
  edited: a.edited,
  note: a.note,
});

// EP-65: ?month=YYYY-MM → bảng giờ công tháng; luôn kèm lượt hôm nay + lượt quên ra ca. ?format=csv → xuất CSV có BOM.
attendanceRoutes.get('/attendance', requirePerm('staff.clock'), async (c) => {
  const db = c.get('db');
  const storeId = c.get('device').store_id;
  const t = now();
  const today = businessDate(t);
  const month = c.req.query('month') ?? today.slice(0, 7);
  if (!/^\d{4}-\d{2}$/.test(month)) throw err.bad('Tháng không hợp lệ (YYYY-MM)');
  const from = `${month}-01`;
  const to = `${month}-31`;
  const [staff, roles, rows, todayRows, open, todayLeaves] = await db.batch([
    db.select({ id: s.staff.id, name: s.staff.name, role_id: s.staff.role_id, active: s.staff.active, locked: s.staff.locked }).from(s.staff).where(eq(s.staff.store_id, storeId)),
    db.select({ id: s.roles.id, name: s.roles.name }).from(s.roles).where(eq(s.roles.store_id, storeId)),
    db.select().from(s.attendance).where(and(eq(s.attendance.store_id, storeId), gte(s.attendance.day, from), lte(s.attendance.day, to))).orderBy(asc(s.attendance.in_at)),
    db.select().from(s.attendance).where(and(eq(s.attendance.store_id, storeId), eq(s.attendance.day, today))).orderBy(asc(s.attendance.in_at)),
    // "Quên ra ca": lượt chưa ra ca từ ngày trước (đã qua 0h).
    db.select().from(s.attendance).where(and(eq(s.attendance.store_id, storeId), isNull(s.attendance.out_at), lt(s.attendance.day, today))).orderBy(asc(s.attendance.in_at)),
    db.select().from(s.leaves).where(and(eq(s.leaves.store_id, storeId), eq(s.leaves.day, today), eq(s.leaves.cancelled, false))),
  ]);
  const nameOf = (id: string) => staff.find((x) => x.id === id)?.name ?? id;

  // Bảng giờ công: NV × ngày = tổng giờ (chỉ lượt đã ra ca).
  const table = new Map<string, Map<string, number>>();
  for (const r of rows) {
    if (!r.out_at) continue;
    const m = table.get(r.staff_id) ?? new Map<string, number>();
    m.set(r.day, (m.get(r.day) ?? 0) + (r.out_at - r.in_at));
    table.set(r.staff_id, m);
  }
  const sheet = [...table].map(([staff_id, days]) => {
    const total = [...days.values()].reduce((a, b) => a + b, 0);
    return {
      staff_id,
      name: nameOf(staff_id),
      days: Object.fromEntries([...days].map(([d, ms]) => [d, hoursOf(ms)])),
      work_days: days.size,
      total_hours: hoursOf(total),
    };
  });
  sheet.sort((a, b) => a.name.localeCompare(b.name, 'vi'));

  if (c.req.query('format') === 'csv') {
    const dim = new Date(Date.UTC(Number(month.slice(0, 4)), Number(month.slice(5, 7)), 0)).getUTCDate();
    const dayKeys = Array.from({ length: dim }, (_, i) => `${month}-${String(i + 1).padStart(2, '0')}`);
    const esc = (v: string | number) => (typeof v === 'number' ? String(v) : /[",\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v);
    const lines = [
      ['Nhân viên', ...dayKeys.map((d) => d.slice(8)), 'Số ngày công', 'Tổng giờ'].map(esc).join(','),
      ...sheet.map((r) => [r.name, ...dayKeys.map((d) => r.days[d] ?? ''), r.work_days, r.total_hours].map((v) => esc(v as string | number)).join(',')),
    ];
    return new Response('﻿' + lines.join('\r\n'), {
      headers: { 'Content-Type': 'text/csv; charset=utf-8', 'Content-Disposition': `attachment; filename="cham-cong-${month}.csv"`, 'Cache-Control': 'no-store' },
    });
  }

  // Chấm công hôm nay: NV đang làm (active, chưa khóa).
  const roleName = (id: string) => roles.find((r) => r.id === id)?.name ?? id;
  // Cột "Đơn · Doanh thu": đơn đã bán hôm nay theo người nhận đơn (orders.staff_id) — chỉ người xem được doanh thu (report.revenue).
  const showSales = permLevel(c, 'report.revenue') === 'yes';
  const sales = showSales
    ? await db.all<{ staff_id: string; n: number; total: number }>(sql`SELECT o.staff_id AS staff_id, count(*) AS n, sum(o.total) AS total FROM orders o WHERE ${soldIn(storeId, today, today)} GROUP BY 1`)
    : [];
  const salesOf = (id: string) => {
    if (!showSales) return null;
    const r = sales.find((x) => x.staff_id === id);
    return { orders: Number(r?.n ?? 0), revenue: Number(r?.total ?? 0) };
  };
  return c.json({
    month,
    today,
    me: c.get('session').staff_id,
    staff: staff
      .filter((x) => x.active && !x.locked)
      .map((x) => {
        const mine = todayRows.filter((r) => r.staff_id === x.id);
        const openRow = mine.find((r) => !r.out_at) ?? open.find((r) => r.staff_id === x.id);
        const leave = todayLeaves.find((lv) => lv.staff_id === x.id);
        return { id: x.id, name: x.name, role: roleName(x.role_id), working: !!openRow, open_id: openRow?.id ?? null, entries: mine.map(pubRow), sales: salesOf(x.id), leave: leave ? { id: leave.id, type: leave.type, reason: leave.reason } : null };
      }),
    forgotten: open.map((r) => ({ ...pubRow(r), name: nameOf(r.staff_id) })),
    sheet,
  });
});

// EP-66: Vào ca / Ra ca cho 1 NV — đang có lượt mở thì ra ca, không thì vào ca.
const ClockRequest = z.object({ id: z.string().min(1).max(64), staff_id: z.string().min(1).max(64) });
attendanceRoutes.post('/attendance/clock', requirePerm('staff.clock'), idempotent, async (c) => {
  const req = await body(c, ClockRequest);
  const db = c.get('db');
  const me = c.get('session');
  const storeId = c.get('device').store_id;
  if (req.staff_id === me.staff_id) throw err.forbidden('SELF_CLOCK', 'Không tự chấm công cho mình — nhờ người khác bấm');
  const st = await db.select().from(s.staff).where(and(eq(s.staff.store_id, storeId), eq(s.staff.id, req.staff_id))).get();
  if (!st) throw err.notFound('Không tìm thấy nhân viên');
  if (!st.active || st.locked) throw err.conflict(ErrorCode.CONFLICT, 'Nhân viên đã nghỉ hoặc bị khóa');
  const t = now();
  const openRow = await db.select().from(s.attendance).where(and(eq(s.attendance.store_id, storeId), eq(s.attendance.staff_id, st.id), isNull(s.attendance.out_at))).orderBy(asc(s.attendance.in_at)).get();
  const who = { id: me.staff_id, name: me.staff_name };
  if (openRow) {
    await db.batch([
      db.update(s.attendance).set({ out_at: t, updated_at: t }).where(and(eq(s.attendance.id, openRow.id), isNull(s.attendance.out_at))),
      auditStmt(db, { store_id: storeId, type: AuditType.ATTENDANCE_CLOCK, at: t, staff: who, reason: `Ra ca: ${st.name} ${fmtTime(t)}` }),
    ]);
    return c.json({ action: 'out', entry: pubRow({ ...openRow, out_at: t }), hours: hoursOf(t - openRow.in_at) });
  }
  const row = { id: req.id, store_id: storeId, staff_id: st.id, day: businessDate(t), in_at: t, out_at: null, clocked_by: me.staff_id, edited: false, note: null, created_at: t, updated_at: t };
  await db.batch([
    db.insert(s.attendance).values(row),
    auditStmt(db, { store_id: storeId, type: AuditType.ATTENDANCE_CLOCK, at: t, staff: who, reason: `Vào ca: ${st.name} ${fmtTime(t)}` }),
  ]);
  return c.json({ action: 'in', entry: pubRow(row) }, 201);
});

// EP-67: sửa giờ vào/ra — chỉ lượt của hôm nay hoặc hôm qua, bắt buộc lý do, ghi nhật ký giờ cũ → mới.
const EditRequest = z.object({
  in_at: z.string().datetime().optional(),
  out_at: z.string().datetime().nullable().optional(),
  reason: z.string().trim().min(1, 'Phải ghi lý do').max(200),
});
attendanceRoutes.patch('/attendance/:id', requirePerm('staff.clock'), async (c) => {
  const req = await body(c, EditRequest);
  const db = c.get('db');
  const me = c.get('session');
  const storeId = c.get('device').store_id;
  const a = await db.select().from(s.attendance).where(and(eq(s.attendance.store_id, storeId), eq(s.attendance.id, c.req.param('id')))).get();
  if (!a) throw err.notFound('Không tìm thấy lượt chấm công');
  if (a.staff_id === me.staff_id) throw err.forbidden('SELF_CLOCK', 'Không tự sửa giờ công của mình');
  const t = now();
  const today = businessDate(t);
  const yesterday = businessDate(t - DAY);
  // Lượt quên ra ca từ trước đó vẫn được điền giờ ra (cảnh báo "Quên ra ca").
  const forgotten = !a.out_at && a.day < today;
  if (a.day !== today && a.day !== yesterday && !forgotten) throw err.forbidden(ErrorCode.FORBIDDEN, 'Chỉ sửa được giờ công hôm nay hoặc hôm qua');
  const inAt = req.in_at ? Date.parse(req.in_at) : a.in_at;
  const outAt = req.out_at === undefined ? a.out_at : req.out_at ? Date.parse(req.out_at) : null;
  if (inAt > t || (outAt != null && outAt > t)) throw err.bad('Giờ không được ở tương lai');
  if (outAt != null && outAt <= inAt) throw err.bad('Giờ ra phải sau giờ vào');
  if (outAt != null && outAt - inAt > DAY) throw err.bad('Một lượt không quá 24 giờ');
  const newDay = businessDate(inAt);
  if (newDay !== today && newDay !== yesterday && !(forgotten && newDay === a.day)) throw err.forbidden(ErrorCode.FORBIDDEN, 'Chỉ sửa được giờ công hôm nay hoặc hôm qua');
  const st = await db.select({ name: s.staff.name }).from(s.staff).where(eq(s.staff.id, a.staff_id)).get();
  const span = (i: number, o: number | null) => `${fmtTime(i)}–${o ? fmtTime(o) : '…'}`;
  await db.batch([
    db.update(s.attendance).set({ in_at: inAt, out_at: outAt, day: newDay, edited: true, note: req.reason, updated_at: t }).where(eq(s.attendance.id, a.id)),
    auditStmt(db, {
      store_id: storeId,
      type: AuditType.ATTENDANCE_EDIT,
      at: t,
      staff: { id: me.staff_id, name: me.staff_name },
      reason: `${st?.name ?? a.staff_id} ${a.day}: ${span(a.in_at, a.out_at)} → ${span(inAt, outAt)} — ${req.reason}`,
      data: { attendance_id: a.id, staff_id: a.staff_id, old: { in_at: a.in_at, out_at: a.out_at }, new: { in_at: inAt, out_at: outAt } },
    }),
  ]);
  return c.json({ ok: true, entry: pubRow({ ...a, in_at: inAt, out_at: outAt, day: newDay, edited: true, note: req.reason }) });
});

// EP-70: Ghi nghỉ cho NV — attendance.md v1.2
const LeaveRequest = z.object({
  id: z.string().min(1).max(64),
  staff_id: z.string().min(1).max(64),
  day: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  type: z.enum(['P', 'KP', 'O']),
  reason: z.string().trim().min(1, 'Phải ghi lý do').max(200),
});
const LEAVE_LABEL: Record<string, string> = { P: 'Nghỉ phép', KP: 'Nghỉ không phép', O: 'Nghỉ ốm' };

attendanceRoutes.post('/attendance/leave', requirePerm('staff.clock'), idempotent, async (c) => {
  const req = await body(c, LeaveRequest);
  const db = c.get('db');
  const me = c.get('session');
  const storeId = c.get('device').store_id;
  if (req.staff_id === me.staff_id) throw err.forbidden('SELF_CLOCK', 'Không tự ghi nghỉ cho mình');
  const st = await db.select({ name: s.staff.name, active: s.staff.active, locked: s.staff.locked }).from(s.staff).where(and(eq(s.staff.store_id, storeId), eq(s.staff.id, req.staff_id))).get();
  if (!st) throw err.notFound('Không tìm thấy nhân viên');
  if (!st.active || st.locked) throw err.conflict(ErrorCode.CONFLICT, 'Nhân viên đã nghỉ hoặc bị khóa');
  const t = now();
  const today = businessDate(t);
  const yesterday = businessDate(t - DAY);
  if (req.day !== today && req.day !== yesterday) throw err.forbidden(ErrorCode.FORBIDDEN, 'Chỉ ghi nghỉ được hôm nay hoặc hôm qua');
  const hasAttendance = await db.select({ id: s.attendance.id }).from(s.attendance).where(and(eq(s.attendance.store_id, storeId), eq(s.attendance.staff_id, req.staff_id), eq(s.attendance.day, req.day))).get();
  if (hasAttendance) throw err.conflict(ErrorCode.CONFLICT, 'Ngày này đã có chấm công — không thể ghi nghỉ');
  const hasLeave = await db.select({ id: s.leaves.id }).from(s.leaves).where(and(eq(s.leaves.store_id, storeId), eq(s.leaves.staff_id, req.staff_id), eq(s.leaves.day, req.day), eq(s.leaves.cancelled, false))).get();
  if (hasLeave) throw err.conflict(ErrorCode.CONFLICT, 'Ngày này đã ghi nghỉ');
  const row = { id: req.id, store_id: storeId, staff_id: req.staff_id, day: req.day, type: req.type, reason: req.reason, recorded_by: me.staff_id, cancelled: false, created_at: t, updated_at: t };
  await db.batch([
    db.insert(s.leaves).values(row),
    auditStmt(db, { store_id: storeId, type: AuditType.ATTENDANCE_EDIT, at: t, staff: { id: me.staff_id, name: me.staff_name }, reason: `${LEAVE_LABEL[req.type]}: ${st.name} ngày ${req.day} — ${req.reason}` }),
  ]);
  return c.json({ ok: true, id: req.id }, 201);
});

// EP-71: Hủy ghi nghỉ
attendanceRoutes.delete('/attendance/leave/:id', requirePerm('staff.clock'), async (c) => {
  const db = c.get('db');
  const me = c.get('session');
  const storeId = c.get('device').store_id;
  const lv = await db.select().from(s.leaves).where(and(eq(s.leaves.store_id, storeId), eq(s.leaves.id, c.req.param('id')))).get();
  if (!lv) throw err.notFound('Không tìm thấy ngày nghỉ');
  if (lv.cancelled) throw err.conflict(ErrorCode.CONFLICT, 'Đã hủy rồi');
  const t = now();
  const st = await db.select({ name: s.staff.name }).from(s.staff).where(eq(s.staff.id, lv.staff_id)).get();
  await db.batch([
    db.update(s.leaves).set({ cancelled: true, updated_at: t }).where(eq(s.leaves.id, lv.id)),
    auditStmt(db, { store_id: storeId, type: AuditType.ATTENDANCE_EDIT, at: t, staff: { id: me.staff_id, name: me.staff_name }, reason: `Hủy nghỉ: ${st?.name ?? lv.staff_id} ngày ${lv.day}` }),
  ]);
  return c.json({ ok: true });
});

const owner = requireBase('owner');

// EP-68: Bảng lương tháng — tính từ chấm công + nghỉ phép.
attendanceRoutes.get('/attendance/payroll', owner, async (c) => {
  const db = c.get('db');
  const storeId = c.get('device').store_id;
  const t = now();
  const today = businessDate(t);
  const month = c.req.query('month') ?? today.slice(0, 7);
  if (!/^\d{4}-\d{2}$/.test(month)) throw err.bad('Tháng không hợp lệ (YYYY-MM)');
  const from = `${month}-01`;
  const to = `${month}-31`;
  const [staffRows, rows, leaveRows, booked, store] = await Promise.all([
    db.select({ id: s.staff.id, name: s.staff.name, wage_type: s.staff.wage_type, wage_rate: s.staff.wage_rate, active: s.staff.active })
      .from(s.staff).where(eq(s.staff.store_id, storeId)),
    db.select().from(s.attendance)
      .where(and(eq(s.attendance.store_id, storeId), gte(s.attendance.day, from), lte(s.attendance.day, to)))
      .orderBy(asc(s.attendance.in_at)),
    db.select().from(s.leaves)
      .where(and(eq(s.leaves.store_id, storeId), gte(s.leaves.day, from), lte(s.leaves.day, to), eq(s.leaves.cancelled, false))),
    db.all<{ n: number }>(
      sql`SELECT count(*) AS n FROM book_entries WHERE store_id = ${storeId} AND "group" = 'luong' AND deleted = 0 AND ref_type = 'payroll' AND ref_id = ${month}`,
    ),
    db.select({ paid_leave: s.stores.paid_leave }).from(s.stores).where(eq(s.stores.id, storeId)).get(),
  ]);
  const paidLeave = store?.paid_leave ?? false;
  const payroll = staffRows.filter((st) => st.active).map((st) => {
    const mine = rows.filter((r) => r.staff_id === st.id);
    const myLeaves = leaveRows.filter((r) => r.staff_id === st.id);
    const daysWorked = new Set(mine.map((r) => r.day)).size;
    const totalMs = mine.filter((r) => r.out_at).reduce((a, r) => a + (r.out_at! - r.in_at), 0);
    const totalHours = Math.round(totalMs / 1_800_000) / 2;
    const days: Record<string, number> = {};
    for (const r of mine.filter((x) => x.out_at)) {
      const h = Math.round((r.out_at! - r.in_at) / 1_800_000) / 2;
      days[r.day] = (days[r.day] ?? 0) + h;
    }
    const leavesMap: Record<string, { type: string; reason: string; id: string }> = {};
    for (const lv of myLeaves) leavesMap[lv.day] = { type: lv.type, reason: lv.reason, id: lv.id };
    const paidLeaveDays = paidLeave ? myLeaves.filter((lv) => lv.type === 'P' || lv.type === 'O').length : 0;
    let salary: number | null = null;
    if (st.wage_rate > 0) {
      switch (st.wage_type) {
        case 'hourly': salary = Math.round(totalHours * st.wage_rate); break;
        case 'daily': salary = (daysWorked + paidLeaveDays) * st.wage_rate; break;
        case 'monthly': salary = st.wage_rate; break;
      }
    }
    return {
      staff_id: st.id,
      name: st.name,
      wage_type: st.wage_type,
      wage_rate: st.wage_rate,
      days_worked: daysWorked,
      total_hours: totalHours,
      days,
      leaves: leavesMap,
      paid_leave_days: paidLeaveDays,
      salary,
    };
  });
  const totalSalary = payroll.reduce((a, r) => a + (r.salary ?? 0), 0);
  return c.json({
    month,
    payroll,
    total_salary: totalSalary,
    already_booked: Number(booked[0]?.n ?? 0) > 0,
    paid_leave: paidLeave,
  });
});

// EP-69: Ghi lương vào sổ sách — tạo dòng sổ chi nhóm `luong`.
const PayrollBookReq = z.object({ fund: z.enum(['cash', 'bank']) });
attendanceRoutes.post('/attendance/payroll/book', owner, idempotent, async (c) => {
  const req = await body(c, PayrollBookReq);
  const db = c.get('db');
  const me = c.get('session');
  const storeId = c.get('device').store_id;
  const t = now();
  const today = businessDate(t);
  const month = c.req.query('month') ?? today.slice(0, 7);
  if (!/^\d{4}-\d{2}$/.test(month)) throw err.bad('Tháng không hợp lệ (YYYY-MM)');
  const dup = await db.all<{ n: number }>(
    sql`SELECT count(*) AS n FROM book_entries WHERE store_id = ${storeId} AND "group" = 'luong' AND deleted = 0 AND ref_type = 'payroll' AND ref_id = ${month}`,
  );
  if (Number(dup[0]?.n ?? 0) > 0) throw err.conflict(ErrorCode.CONFLICT, 'Đã ghi lương tháng này');
  const from = `${month}-01`;
  const to = `${month}-31`;
  const [staffRows, rows, bookLeaves, store] = await Promise.all([
    db.select({ id: s.staff.id, name: s.staff.name, wage_type: s.staff.wage_type, wage_rate: s.staff.wage_rate, active: s.staff.active })
      .from(s.staff).where(eq(s.staff.store_id, storeId)),
    db.select().from(s.attendance)
      .where(and(eq(s.attendance.store_id, storeId), gte(s.attendance.day, from), lte(s.attendance.day, to))),
    db.select().from(s.leaves)
      .where(and(eq(s.leaves.store_id, storeId), gte(s.leaves.day, from), lte(s.leaves.day, to), eq(s.leaves.cancelled, false))),
    db.select({ paid_leave: s.stores.paid_leave }).from(s.stores).where(eq(s.stores.id, storeId)).get(),
  ]);
  const paidLeave = store?.paid_leave ?? false;
  let totalSalary = 0;
  let count = 0;
  for (const st of staffRows.filter((x) => x.active && x.wage_rate > 0)) {
    const mine = rows.filter((r) => r.staff_id === st.id);
    const daysWorked = new Set(mine.map((r) => r.day)).size;
    const totalMs = mine.filter((r) => r.out_at).reduce((a, r) => a + (r.out_at! - r.in_at), 0);
    const totalHours = Math.round(totalMs / 1_800_000) / 2;
    const paidLeaveDays = paidLeave ? bookLeaves.filter((lv) => lv.staff_id === st.id && (lv.type === 'P' || lv.type === 'O')).length : 0;
    let salary = 0;
    switch (st.wage_type) {
      case 'hourly': salary = Math.round(totalHours * st.wage_rate); break;
      case 'daily': salary = (daysWorked + paidLeaveDays) * st.wage_rate; break;
      case 'monthly': salary = st.wage_rate; break;
    }
    if (salary > 0) { totalSalary += salary; count++; }
  }
  if (totalSalary === 0) throw err.bad('Không có lương để ghi (kiểm tra cài đặt lương nhân viên)');
  await assertBookOpen(c, today);
  const id = uuidv7(t);
  await db.batch([
    db.insert(s.bookEntries).values({
      id, store_id: storeId, day: today, group: 'luong', direction: 'out', fund: req.fund,
      amount: totalSalary, description: `Lương tháng ${month} — ${count} nhân viên`,
      source: 'auto_saved', period: month, ref_type: 'payroll', ref_id: month,
      staff_id: me.staff_id, created_at: t, updated_at: t,
    }),
    auditStmt(db, { store_id: storeId, type: AuditType.BOOK_EDIT, at: t, staff: { id: me.staff_id, name: me.staff_name }, amount: totalSalary, reason: `Ghi lương tháng ${month} — ${count} NV`, data: { action: 'payroll_book', month, total: totalSalary, count } }),
  ]);
  return c.json({ ok: true, id, amount: totalSalary, count }, 201);
});
