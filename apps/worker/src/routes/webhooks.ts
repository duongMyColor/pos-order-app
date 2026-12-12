/**
 * EP-90 POST /webhooks/sepay — backend/07 PAY-02. Chỉ ĐỐI SOÁT: không tự hoàn tất đơn (PAY-03).
 * Luôn trả 200 nhanh để SePay không gửi lại nhiều lần (trừ sai API key → 401).
 */
import { eq } from 'drizzle-orm';
import { Hono } from 'hono';
import { safeEqual, uuidv7 } from '@pos/shared';
import type { AppEnv } from '../env';
import { schema } from '../db/client';
import { now } from '../lib/http';
import { hub } from '../services/hub';
import { matchBankTransaction } from '../services/reconcile';

const s = schema;
export const webhookRoutes = new Hono<AppEnv>();

interface SepayPayload {
  id: number | string;
  gateway?: string;
  transactionDate?: string;
  accountNumber?: string;
  code?: string | null;
  content?: string;
  transferType?: 'in' | 'out';
  transferAmount?: number;
  referenceCode?: string;
  description?: string;
}

webhookRoutes.post('/webhooks/sepay', async (c) => {
  // 1. API key
  const auth = c.req.header('Authorization') ?? '';
  const expected = `Apikey ${c.env.SEPAY_API_KEY}`;
  if (!c.env.SEPAY_API_KEY || !safeEqual(auth, expected)) {
    console.warn('sepay: sai API key');
    return c.json({ success: false }, 401);
  }
  // 2. Rate limit
  const rl = await c.env.RL_HOOK.limit({ key: 'sepay' });
  if (!rl.success) return c.json({ success: false }, 429);

  let p: SepayPayload;
  try {
    p = await c.req.json<SepayPayload>();
  } catch {
    return c.json({ success: true });
  }
  if (p.transferType !== 'in' || !p.transferAmount || p.id == null) return c.json({ success: true });

  const db = c.get('db');
  const bankRef = String(p.id);
  // 3. Chống trùng theo mã giao dịch ngân hàng.
  const dup = await db.select({ id: s.bankTransactions.id }).from(s.bankTransactions).where(eq(s.bankTransactions.bank_ref, bankRef)).get();
  if (dup) return c.json({ success: true });

  const content = `${p.content ?? ''} ${p.description ?? ''} ${p.code ?? ''}`;
  const code = content.toUpperCase().match(/QQ[0-9A-F]{8}/)?.[0] ?? null;
  // Quán theo số tài khoản nhận; 1 quán thì lấy quán duy nhất.
  const stores = await db.select({ id: s.stores.id, acc: s.stores.bank_account }).from(s.stores).all();
  const store = stores.find((x) => x.acc && x.acc === p.accountNumber) ?? (stores.length === 1 ? stores[0] : undefined);
  if (!store) {
    console.warn('sepay: không xác định được quán', p.accountNumber);
    return c.json({ success: true });
  }
  const t = now();
  const receivedAt = p.transactionDate ? Date.parse(p.transactionDate.replace(' ', 'T') + '+07:00') || t : t;
  const id = uuidv7(t);
  // 4. Lưu giao dịch.
  await db
    .insert(s.bankTransactions)
    .values({
      id,
      store_id: store.id,
      bank_ref: bankRef,
      amount: Math.round(p.transferAmount),
      content: (p.content ?? '').slice(0, 500),
      qr_code: code,
      status: 'unmatched',
      received_at: receivedAt,
      raw: JSON.stringify(p).slice(0, 4000),
      created_at: t,
      updated_at: t,
    })
    .onConflictDoNothing()
    .run();
  // 5. Khớp với khoản QR của đơn (nếu NV đã xác nhận).
  const match = await matchBankTransaction(db, id);
  // 6. Báo POS + Quản lý "Ngân hàng đã báo có".
  c.executionCtx.waitUntil(
    hub
      .broadcast(c.env, store.id, [{ type: 'bank.received', data: { amount: Math.round(p.transferAmount), code, order_id: match?.order_id ?? null } }])
      .catch(() => undefined),
  );
  // 7. Trả 200 nhanh.
  return c.json({ success: true });
});
