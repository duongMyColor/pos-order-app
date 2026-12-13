/**
 * EP-40, EP-41, EP-42, EP-43 — features/shift-cashier.md, expense.md, SEC-09.
 * Két phải có = Tiền đầu ca + Thu tiền mặt + Cọc mặt − Chi từ két − Hoàn tiền mặt.
 */
import { and, desc, eq, gte, inArray, isNull, sql } from 'drizzle-orm';
import { Hono, type Context } from 'hono';
import {
  businessDate,
  ErrorCode,
  numPerm,
  type PermMatrix,
  ShiftCloseRequest,
  ShiftCountRequest,
  ShiftOpenRequest,
  startOfBusinessDay,
  uuidv7,
} from '@pos/shared';
import { z } from 'zod';
import type { AppEnv } from '../env';
import { EXPENSE_CATEGORIES } from '../db/schema';
import { schema } from '../db/client';
import { body, err, iso, now } from '../lib/http';
import { consumeApprover, denyDisplay, permLevel, requirePerm, requireSession } from '../middleware/auth';
import { idempotent } from '../middleware/idempotency';
import { AuditType, auditStmt } from '../services/audit';
import { cashDiffLimit } from '../services/store-settings';
import { approvalInsert } from '../services/approvals';
import { assertBookOpen } from '../services/books-lock';
import { hub } from '../services/hub';
import { buildShift } from '../services/print';

const s = schema;
export const shiftRoutes = new Hono<AppEnv>();
shiftRoutes.use('*', requireSession, denyDisplay);

async function getShift(c: Context<AppEnv>, id: string) {
  const sh = await c.get('db').select().from(s.shifts).where(and(eq(s.shifts.id, id), eq(s.shifts.store_id, c.get('device').store_id))).get();
  if (!sh) throw err.notFound('Không tìm thấy ca');
  return sh;
}

/** Bảng tính két của 1 ca. */
async function cashSummary(c: Context<AppEnv>, sh: typeof s.shifts.$inferSelect) {
  const db = c.get('db');
  const [pay, exp, tables, pend] = await db.batch([
    db
      .select({
        cash_in: sql<number>`coalesce(sum(case when ${s.payments.amount} > 0 and ${s.payments.is_deposit} = 0 then ${s.payments.amount} end), 0)`,
        deposits: sql<number>`coalesce(sum(case when ${s.payments.amount} > 0 and ${s.payments.is_deposit} = 1 then ${s.payments.amount} end), 0)`,
        refunds: sql<number>`coalesce(-sum(case when ${s.payments.amount} < 0 then ${s.payments.amount} end), 0)`,
      })
      .from(s.payments)
      .where(and(eq(s.payments.shift_id, sh.id), eq(s.payments.method, 'cash'))),
    db
      .select({ total: sql<number>`coalesce(sum(${s.expenses.amount}), 0)` })
      .from(s.expenses)
      .where(and(eq(s.expenses.shift_id, sh.id), eq(s.expenses.source, 'cash'), isNull(s.expenses.voided_at), inArray(s.expenses.status, ['done', 'approved']))),
    // shift-cashier.md "Chưa chốt ca được nếu": còn bàn chưa thanh toán, còn phiếu chi chờ duyệt.
    db
      .select({ n: sql<number>`count(*)` })
      .from(s.orders)
      .where(and(eq(s.orders.store_id, sh.store_id), eq(s.orders.type, 'table'), eq(s.orders.status, 'new'))),
    db
      .select({ n: sql<number>`count(*)` })
      .from(s.expenses)
      .where(and(eq(s.expenses.store_id, sh.store_id), eq(s.expenses.status, 'pending'), isNull(s.expenses.voided_at))),
  ]);
  const p = pay[0]!;
  const expenses = exp[0]!.total;
  const expected = sh.opening_cash + p.cash_in + p.deposits - expenses - p.refunds;
  return { opening: sh.opening_cash, cash_in: p.cash_in, deposits: p.deposits, expenses, refunds: p.refunds, expected, open_tables: tables[0]!.n, pending_expenses: pend[0]!.n };
}

const shiftPub = (x: typeof s.shifts.$inferSelect, full: boolean) => ({
  id: x.id,
  name: x.name,
  business_date: x.business_date,
  cashier_id: x.cashier_id,
  opening_cash: x.opening_cash,
  opened_at: iso(x.opened_at),
  staff_counted: x.staff_counted_cash != null,
  closed_at: x.closed_at ? iso(x.closed_at) : null,
  ...(full
    ? { staff_counted_cash: x.staff_counted_cash, expected_cash: x.expected_cash, counted_cash: x.counted_cash, diff: x.diff, keep_cash: x.keep_cash, hand_over: x.hand_over, received: x.received, received_at: x.received_at ? iso(x.received_at) : null, note: x.note }
    : {}),
});

/** Chỉ người có quyền chốt ca (cash.close = yes) mới xem số máy tính (NV "không thấy số máy tính"). */
const canSeeCash = (c: Context<AppEnv>) => permLevel(c, 'cash.close') === 'yes';

// EP-43
shiftRoutes.get('/shifts', async (c) => {
  const rows = await c.get('db').select().from(s.shifts).where(eq(s.shifts.store_id, c.get('device').store_id)).orderBy(desc(s.shifts.opened_at)).limit(60).all();
  const full = canSeeCash(c);
  return c.json({ items: rows.map((x) => shiftPub(x, full)), next_cursor: null });
});

shiftRoutes.get('/shifts/current', async (c) => {
  const sh = await c.get('db').select().from(s.shifts).where(and(eq(s.shifts.store_id, c.get('device').store_id), isNull(s.shifts.closed_at))).orderBy(desc(s.shifts.opened_at)).get();
  if (!sh) return c.json({ shift: null });
  const full = canSeeCash(c);
  return c.json({ shift: shiftPub(sh, full), cash: full ? await cashSummary(c, sh) : null });
});

// EP-40 (12-api-catalog v0.4): chỉ QL/Chủ mở ca — shift-cashier.md "Ai: Quản lý".
shiftRoutes.post('/shifts/open', requirePerm('cash.close'), idempotent, async (c) => {
  const req = await body(c, ShiftOpenRequest);
  const db = c.get('db');
  const storeId = c.get('device').store_id;
  const open = await db.select({ id: s.shifts.id }).from(s.shifts).where(and(eq(s.shifts.store_id, storeId), isNull(s.shifts.closed_at))).get();
  if (open) throw err.conflict(ErrorCode.SHIFT_ALREADY_OPEN, 'Đang có ca chưa chốt');
  const cashier = await db.select().from(s.staff).where(and(eq(s.staff.id, req.cashier_id), eq(s.staff.store_id, storeId))).get();
  if (!cashier) throw err.notFound('Không tìm thấy NV order');
  const me = c.get('session');
  const t = now();
  await db.batch([
    db.insert(s.shifts).values({
      id: req.id,
      store_id: storeId,
      business_date: businessDate(t),
      name: req.name,
      cashier_id: req.cashier_id,
      opened_by: me.staff_id,
      opening_cash: req.opening_cash,
      opened_at: t,
      created_at: t,
      updated_at: t,
    }),
    auditStmt(db, { store_id: storeId, type: AuditType.SHIFT_OPEN, at: t, staff: { id: me.staff_id, name: me.staff_name }, amount: req.opening_cash, reason: `${req.name} · ${cashier.name}` }),
  ]);
  return c.json({ shift: { id: req.id, name: req.name, opened_at: iso(t) } }, 201);
});

// NV gửi số đếm (không thấy số máy tính).
shiftRoutes.post('/shifts/:id/count', requirePerm('pos.sell'), async (c) => {
  const req = await body(c, ShiftCountRequest);
  const sh = await getShift(c, c.req.param('id'));
  if (sh.closed_at) throw err.conflict(ErrorCode.CONFLICT, 'Ca đã chốt');
  const db = c.get('db');
  const me = c.get('session');
  const t = now();
  await db.batch([
    db.update(s.shifts).set({ staff_counted_cash: req.counted_cash, staff_counted_at: t, staff_note: req.note ?? null, updated_at: t }).where(eq(s.shifts.id, sh.id)),
    auditStmt(db, { store_id: sh.store_id, type: AuditType.SHIFT_COUNT, at: t, staff: { id: me.staff_id, name: me.staff_name }, amount: req.counted_cash, reason: req.note ?? '' }),
  ]);
  return c.json({ ok: true, message: 'Đã gửi số đếm. Quản lý sẽ đối soát và xác nhận chốt ca' });
});

// EP-41: QL đối soát + chốt ca.
shiftRoutes.post('/shifts/:id/close', requirePerm('cash.close'), idempotent, async (c) => {
  const req = await body(c, ShiftCloseRequest);
  const sh = await getShift(c, c.req.param('id'));
  if (sh.closed_at) throw err.conflict(ErrorCode.CONFLICT, 'Ca đã chốt');
  const sum = await cashSummary(c, sh);
  if (sum.open_tables > 0) throw err.conflict(ErrorCode.SHIFT_BLOCKED, `Còn ${sum.open_tables} bàn chưa thanh toán`);
  if (sum.pending_expenses > 0) throw err.conflict(ErrorCode.SHIFT_BLOCKED, `Còn ${sum.pending_expenses} phiếu chi chờ duyệt`);
  const diff = req.counted_cash - sum.expected;
  if (diff !== 0 && !req.note?.trim()) throw err.rule(ErrorCode.VALIDATION, 'Két lệch, phải ghi lý do');
  if (req.keep_cash > req.counted_cash) throw err.rule(ErrorCode.VALIDATION, 'Để lại két không được lớn hơn tiền đếm');
  const handOver = req.counted_cash - req.keep_cash;
  const db = c.get('db');
  const cashLimit = await cashDiffLimit(db, sh.store_id);
  const me = c.get('session');
  const t = now();
  const cashier = await db.select({ name: s.staff.name }).from(s.staff).where(eq(s.staff.id, sh.cashier_id)).get();
  const payload = buildShift({
    name: sh.name,
    cashier: cashier?.name ?? '',
    from: sh.opened_at,
    to: t,
    opening: sum.opening,
    cash_in: sum.cash_in,
    deposits: sum.deposits,
    expenses: sum.expenses,
    refunds: sum.refunds,
    expected: sum.expected,
    staff_counted: sh.staff_counted_cash,
    counted: req.counted_cash,
    diff,
    note: req.note ?? null,
    keep: req.keep_cash,
    hand_over: handOver,
  });
  const jobId = uuidv7(t);
  await db.batch([
    db
      .update(s.shifts)
      .set({ expected_cash: sum.expected, counted_cash: req.counted_cash, diff, keep_cash: req.keep_cash, hand_over: handOver, note: req.note ?? null, closed_by: me.staff_id, closed_at: t, updated_at: t })
      .where(and(eq(s.shifts.id, sh.id), isNull(s.shifts.closed_at))),
    db.insert(s.printJobs).values({ id: jobId, store_id: sh.store_id, type: 'shift', status: 'pending', payload, created_at: t, updated_at: t }),
    auditStmt(db, {
      store_id: sh.store_id,
      type: AuditType.SHIFT_CLOSE,
      at: t,
      staff: { id: me.staff_id, name: me.staff_name },
      approver: c.get('approver'),
      amount: diff,
      reason: req.note ?? '',
      // Lệch quá mức chấp nhận (Cài đặt › Hạn mức, mặc định 20.000₫) → báo chủ (Tổng quan đọc cờ này).
      data: { ...sum, counted: req.counted_cash, keep: req.keep_cash, hand_over: handOver, alert: Math.abs(diff) > cashLimit },
    }),
  ]);
  c.executionCtx.waitUntil(hub.pushPrint(c.env, sh.store_id, [{ job_id: jobId, order_id: null, payload }]).catch(() => undefined));
  return c.json({ ok: true, expected: sum.expected, diff, hand_over: handOver, alert: Math.abs(diff) > cashLimit });
});

// EP-42: ghi khoản chi (expense.md). Vượt hạn mức → "Chờ duyệt" từ xa (approval-workflow.md), không chặn tại quầy.
const ExpenseRequest = z.object({
  id: z.string().min(1).max(64),
  category: z.enum(EXPENSE_CATEGORIES),
  description: z.string().min(1).max(200),
  amount: z.number().int().min(1).max(1_000_000_000),
  source: z.enum(['cash', 'bank']),
  /** Khóa ảnh R2 (EP-36) — bắt buộc cho NV order. */
  photo: z.string().max(200).nullable().optional(),
  /** Chi chuyển khoản: người nhận. */
  recipient: z.string().max(100).nullable().optional(),
});
shiftRoutes.post('/expenses', requirePerm('cash.expense'), idempotent, async (c) => {
  const req = await body(c, ExpenseRequest);
  const db = c.get('db');
  const storeId = c.get('device').store_id;
  const me = c.get('session');
  const t = now();
  const day = businessDate(t);
  await assertBookOpen(c, day);
  if (me.base === 'staff' && !req.photo) throw err.rule(ErrorCode.VALIDATION, 'Phải chụp ảnh hóa đơn mới chi được');
  // Chi chuyển khoản: QL / Chủ nhập, có người nhận.
  if (req.source === 'bank') {
    if (me.base === 'staff') throw err.forbidden(ErrorCode.FORBIDDEN, 'NV order chỉ chi tiền mặt từ két');
    if (!req.recipient?.trim()) throw err.bad('Chi chuyển khoản: nhập người nhận');
  }
  const shift = await db.select().from(s.shifts).where(and(eq(s.shifts.store_id, storeId), isNull(s.shifts.closed_at))).orderBy(desc(s.shifts.opened_at)).get();
  if (req.source === 'cash' && !shift) throw err.conflict(ErrorCode.SHIFT_NOT_OPEN, 'Chưa mở ca');
  const [{ spent } = { spent: 0 }] = await db
    .select({ spent: sql<number>`coalesce(sum(${s.expenses.amount}), 0)` })
    .from(s.expenses)
    .where(and(eq(s.expenses.store_id, storeId), eq(s.expenses.staff_id, me.staff_id), eq(s.expenses.business_date, day), isNull(s.expenses.voided_at), inArray(s.expenses.status, ['done', 'approved', 'pending']), gte(s.expenses.created_at, startOfBusinessDay(day))))
    .all();
  const perTime = numPerm(me.perms, 'cash.expLimit', me.base);
  const perDay = numPerm(me.perms, 'cash.dayLimit', me.base);
  const over = me.base !== 'owner' && (req.amount > perTime || spent + req.amount > perDay);
  const who = { id: me.staff_id, name: me.staff_name };
  const stmts: any[] = [
    db.insert(s.expenses).values({
      id: req.id,
      store_id: storeId,
      business_date: day,
      shift_id: req.source === 'cash' ? shift?.id ?? null : null,
      category: req.category,
      description: req.description,
      amount: req.amount,
      source: req.source,
      photo: req.photo ?? null,
      recipient: req.recipient?.trim() || null,
      staff_id: me.staff_id,
      status: over ? 'pending' : 'done',
      created_at: t,
      updated_at: t,
    }),
    auditStmt(db, { store_id: storeId, type: AuditType.EXPENSE, at: t, staff: who, amount: req.amount, reason: `${req.category}: ${req.description}${over ? ' (chờ duyệt)' : ''}` }),
  ];
  let approvalId: string | null = null;
  if (over) {
    // NV vượt → QL duyệt; QL vượt (QL không tự duyệt chi cho mình) → Chủ duyệt.
    const ap = approvalInsert(db, {
      store_id: storeId,
      type: 'expense',
      ref_id: req.id,
      payload: { category: req.category, description: req.description, source: req.source, photo: req.photo ?? null, recipient: req.recipient ?? null },
      amount: req.amount,
      reason: `Chi vượt hạn mức: ${req.description}`,
      by: who,
      approver_base: me.base === 'manager' ? 'owner' : 'manager',
      t,
    });
    approvalId = ap.id;
    stmts.push(ap.stmt, db.update(s.expenses).set({ approval_id: ap.id }).where(eq(s.expenses.id, req.id)));
  }
  await db.batch(stmts as [any, ...any[]]);
  if (approvalId) {
    c.executionCtx.waitUntil(hub.broadcast(c.env, storeId, [{ type: 'approval.requested', data: { request_id: approvalId, type: 'expense', amount: req.amount, by: me.staff_name } }]).catch(() => undefined));
  }
  return c.json({ ok: true, status: over ? 'pending' : 'done', approval_id: approvalId, message: over ? 'Vượt hạn mức — đã gửi yêu cầu duyệt' : 'Đã chi' }, 201);
});

/**
 * Nhãn cảnh báo Sổ chi (management-panel.md › Sổ chi hôm nay; theo prototype `expFlags`), chỉ khoản tiền két do người ghi tay:
 * - `near_limit` "Sát hạn mức": số tiền từ 95% đến 100% hạn mức chi mỗi lần (cash.expLimit) của vai trò người ghi.
 * - `split` "Có thể chia nhỏ": cùng người ghi có khoản tiền két khác cùng loại trong vòng 60 phút, cộng lại vượt hạn mức.
 * Chủ (không giới hạn) và vai trò hạn mức 0 không gắn nhãn.
 */
export function expenseFlags(
  rows: Array<{ id: string; staff_id: string; category: string; amount: number; source: string; ref_type: string | null; voided_at: number | null; status: string; created_at: number }>,
  limitOf: (staffId: string) => number,
): Map<string, Array<'near_limit' | 'split'>> {
  const out = new Map<string, Array<'near_limit' | 'split'>>();
  const live = rows.filter((e) => e.source === 'cash' && !e.ref_type && e.voided_at == null && e.status !== 'rejected');
  for (const e of live) {
    const L = limitOf(e.staff_id);
    if (!(L > 0) || L >= Number.MAX_SAFE_INTEGER) continue;
    const f: Array<'near_limit' | 'split'> = [];
    if (e.amount >= L * 0.95 && e.amount <= L) f.push('near_limit');
    const near = live.filter((x) => x !== e && x.staff_id === e.staff_id && x.category === e.category && Math.abs(x.created_at - e.created_at) <= 60 * 60_000);
    if (near.length && near.reduce((a, x) => a + x.amount, e.amount) > L) f.push('split');
    if (f.length) out.set(e.id, f);
  }
  return out;
}

shiftRoutes.get('/expenses', async (c) => {
  const db = c.get('db');
  const storeId = c.get('device').store_id;
  const day = c.req.query('date') ?? businessDate(now());
  const me = c.get('session');
  // NV order chỉ xem phiếu chi của mình.
  const own = me.base === 'staff' ? eq(s.expenses.staff_id, me.staff_id) : undefined;
  const rows = await db.select().from(s.expenses).where(and(eq(s.expenses.store_id, storeId), eq(s.expenses.business_date, day), own)).orderBy(desc(s.expenses.created_at)).all();
  const [staff, roles] = await Promise.all([
    db.select({ id: s.staff.id, name: s.staff.name, role_id: s.staff.role_id }).from(s.staff).where(eq(s.staff.store_id, storeId)).all(),
    db.select({ id: s.roles.id, base: s.roles.base, permissions: s.roles.permissions }).from(s.roles).where(eq(s.roles.store_id, storeId)).all(),
  ]);
  const flags = expenseFlags(rows, (staffId) => {
    const st = staff.find((y) => y.id === staffId);
    const r = roles.find((y) => y.id === st?.role_id);
    if (!r) return 0;
    try {
      return numPerm(JSON.parse(r.permissions) as PermMatrix, 'cash.expLimit', r.base);
    } catch {
      return 0;
    }
  });
  return c.json({
    items: rows.map((x) => ({
      ...x,
      staff_name: staff.find((y) => y.id === x.staff_id)?.name ?? '',
      flags: flags.get(x.id) ?? [],
      created_at: iso(x.created_at),
      updated_at: iso(x.updated_at),
      voided_at: x.voided_at ? iso(x.voided_at) : null,
    })),
    next_cursor: null,
  });
});

// Xóa phiếu chi (expense.md: QL/Chủ, cash.expDelete). Phiếu máy tự ghi (thịt sống, NL) hủy ở phiếu gốc.
const ExpenseDelete = z.object({ reason: z.string().min(1).max(200) });
shiftRoutes.post('/expenses/:id/delete', requirePerm('cash.expDelete'), async (c) => {
  const { reason } = await body(c, ExpenseDelete);
  const db = c.get('db');
  const me = c.get('session');
  const storeId = c.get('device').store_id;
  const x = await db.select().from(s.expenses).where(and(eq(s.expenses.id, c.req.param('id')), eq(s.expenses.store_id, storeId))).get();
  if (!x) throw err.notFound('Không tìm thấy phiếu chi');
  if (x.voided_at) throw err.conflict(ErrorCode.CONFLICT, 'Phiếu đã xóa');
  if (x.ref_type) throw err.conflict(ErrorCode.CONFLICT, 'Phiếu do máy tự ghi — hủy ở phiếu gốc (thịt sống / nguyên liệu)');
  await assertBookOpen(c, x.business_date);
  if (x.shift_id) {
    const sh = await db.select({ closed_at: s.shifts.closed_at }).from(s.shifts).where(eq(s.shifts.id, x.shift_id)).get();
    if (sh?.closed_at) throw err.conflict(ErrorCode.CONFLICT, 'Ca đã chốt, không xóa được phiếu chi tiền mặt');
  }
  const t = now();
  const stmts: any[] = [
    db.update(s.expenses).set({ voided_at: t, voided_by: me.staff_id, void_reason: reason, updated_at: t }).where(eq(s.expenses.id, x.id)),
    auditStmt(db, { store_id: storeId, type: AuditType.EXPENSE_DELETE, at: t, staff: { id: me.staff_id, name: me.staff_name }, amount: x.amount, reason: `${x.category}: ${x.description} — ${reason}` }),
  ];
  if (x.approval_id && x.status === 'pending') {
    stmts.push(
      db
        .update(s.approvalRequests)
        .set({ status: 'rejected', decided_by: me.staff_id, decided_name: me.staff_name, decided_at: t, decision_reason: `Phiếu chi đã xóa: ${reason}`, updated_at: t })
        .where(and(eq(s.approvalRequests.id, x.approval_id), eq(s.approvalRequests.status, 'pending'))),
    );
  }
  await db.batch(stmts as [any, ...any[]]);
  if (x.approval_id && x.status === 'pending') {
    c.executionCtx.waitUntil(hub.broadcast(c.env, storeId, [{ type: 'approval.resolved', data: { request_id: x.approval_id, status: 'rejected', by: me.staff_name, requested_by: x.staff_id } }]).catch(() => undefined));
  }
  return c.json({ ok: true });
});

// Biên bản ca: Chủ bấm "Đã nhận" khi đã cầm tiền nộp (shift-cashier.md).
shiftRoutes.post('/shifts/:id/received', async (c) => {
  const me = c.get('session');
  if (me.base !== 'owner') throw err.forbidden(ErrorCode.FORBIDDEN, 'Chỉ Chủ xác nhận đã nhận tiền');
  const sh = await getShift(c, c.req.param('id'));
  if (!sh.closed_at) throw err.conflict(ErrorCode.CONFLICT, 'Ca chưa chốt');
  if (sh.received_at) return c.json({ ok: true });
  const t = now();
  await c.get('db').update(s.shifts).set({ received: true, received_by: me.staff_id, received_at: t, updated_at: t }).where(eq(s.shifts.id, sh.id)).run();
  return c.json({ ok: true });
});
