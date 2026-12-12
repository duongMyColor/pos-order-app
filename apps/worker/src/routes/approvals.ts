/**
 * EP-50 Hàng đợi duyệt (features/approval-workflow.md "Hàng đợi duyệt", ui/management-panel.md "Chờ duyệt").
 */
import { and, asc, desc, eq, inArray } from 'drizzle-orm';
import { Hono } from 'hono';
import { z } from 'zod';
import type { AppEnv } from '../env';
import { schema } from '../db/client';
import { body, err, iso, now } from '../lib/http';
import { denyDisplay, permLevel, requireSession } from '../middleware/auth';
import { AuditType, auditStmt } from '../services/audit';
import { approvalEffects, canResolve } from '../services/approvals';
import { hub } from '../services/hub';

const s = schema;
export const approvalRoutes = new Hono<AppEnv>();
approvalRoutes.use('*', requireSession, denyDisplay);

const pub = (a: typeof s.approvalRequests.$inferSelect) => ({
  id: a.id,
  type: a.type,
  ref_id: a.ref_id,
  payload: JSON.parse(a.payload),
  amount: a.amount,
  reason: a.reason,
  requested_by: a.requested_by,
  requested_name: a.requested_name,
  approver_base: a.approver_base,
  status: a.status,
  decided_name: a.decided_name,
  decided_at: a.decided_at ? iso(a.decided_at) : null,
  decision_reason: a.decision_reason,
  expires_at: iso(a.expires_at),
  created_at: iso(a.created_at),
});

// Chờ duyệt: cũ nhất trước. ?status=pending (mặc định) | done. NV chỉ thấy yêu cầu của mình.
approvalRoutes.get('/approvals', async (c) => {
  const me = c.get('session');
  const storeId = c.get('device').store_id;
  const done = c.req.query('status') === 'done';
  const mine = me.base !== 'owner' && permLevel(c, 'cash.approve') === 'no';
  const rows = await c
    .get('db')
    .select()
    .from(s.approvalRequests)
    .where(
      and(
        eq(s.approvalRequests.store_id, storeId),
        done ? inArray(s.approvalRequests.status, ['approved', 'rejected', 'expired']) : eq(s.approvalRequests.status, 'pending'),
        mine ? eq(s.approvalRequests.requested_by, me.staff_id) : undefined,
      ),
    )
    .orderBy(done ? desc(s.approvalRequests.updated_at) : asc(s.approvalRequests.created_at))
    .limit(200)
    .all();
  const t = now();
  return c.json({
    items: rows.map((a) => ({ ...pub(a), can_resolve: a.status === 'pending' && a.expires_at > t && canResolve(a, me, permLevel(c, 'cash.approve') !== 'no') === null })),
  });
});

const ResolveRequest = z.object({ decision: z.enum(['approve', 'reject']), reason: z.string().max(200).optional() });
approvalRoutes.post('/approvals/:id/resolve', async (c) => {
  const req = await body(c, ResolveRequest);
  const db = c.get('db');
  const me = c.get('session');
  const storeId = c.get('device').store_id;
  const a = await db.select().from(s.approvalRequests).where(and(eq(s.approvalRequests.id, c.req.param('id')), eq(s.approvalRequests.store_id, storeId))).get();
  if (!a) throw err.notFound('Không tìm thấy yêu cầu');
  const t = now();
  if (a.status !== 'pending') throw err.conflict('APPROVAL_DONE', 'Yêu cầu đã được xử lý');
  if (a.expires_at <= t) throw err.conflict('APPROVAL_EXPIRED', 'Yêu cầu đã hết hạn (quá 24h). NV gửi lại nếu vẫn cần');
  const block = canResolve(a, me, permLevel(c, 'cash.approve') !== 'no');
  if (block) throw err.forbidden('SELF_BLOCK', block);
  // Từ chối: bắt buộc ghi lý do.
  if (req.decision === 'reject' && !req.reason?.trim()) throw err.bad('Từ chối phải ghi lý do');
  const status = req.decision === 'approve' ? 'approved' : 'rejected';
  const fx = await approvalEffects(db, a, status, me.staff_id, req.reason?.trim() || null, t);
  const res = await db.batch([
    db
      .update(s.approvalRequests)
      .set({ status, decided_by: me.staff_id, decided_name: me.staff_name, decided_at: t, decision_reason: req.reason?.trim() || null, updated_at: t })
      .where(and(eq(s.approvalRequests.id, a.id), eq(s.approvalRequests.status, 'pending'))),
    ...fx.stmts,
    auditStmt(db, {
      store_id: storeId,
      type: AuditType.APPROVE,
      at: t,
      staff: { id: a.requested_by, name: a.requested_name },
      approver: { id: me.staff_id, name: me.staff_name },
      amount: a.amount,
      reason: `${status === 'approved' ? 'Duyệt' : 'Từ chối'} ${a.type}: ${a.reason}${req.reason ? ` — ${req.reason}` : ''}`,
      data: { request_id: a.id, decision: status },
    }),
  ] as [any, ...any[]]);
  if (!(res[0] as { meta: { changes: number } }).meta.changes) throw err.conflict('APPROVAL_DONE', 'Yêu cầu đã được xử lý');
  const events: any[] = [{ type: 'approval.resolved', data: { request_id: a.id, status, by: me.staff_name, requested_by: a.requested_by } }];
  if (fx.stockChanged.length) {
    const prods = await db.select().from(s.finishedProducts).where(eq(s.finishedProducts.store_id, storeId)).all();
    for (const x of fx.stockChanged) {
      const p = prods.find((y) => y.id === x.product_id);
      if (p) events.push({ type: 'stock.changed', data: { product_id: p.id, qty: p.qty, off: p.off } });
    }
  }
  c.executionCtx.waitUntil(hub.broadcast(c.env, storeId, events).catch(() => undefined));
  return c.json({ ok: true, status });
});
