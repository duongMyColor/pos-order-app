/**
 * EP-55 `GET /reports/fraud` — features/fraud-detection.md (24 tình huống, cảnh báo tự động, việc chủ cần làm,
 * mua thử bí mật) + "Kiểm tra sức khỏe quán" (6 chỉ số). Quyền report.fraud (mặc định chỉ Chủ).
 *
 * Mỗi tình huống: status `active` (máy quét được từ dữ liệu) | `prevention` (chỉ phòng bằng quy trình, không có dữ liệu để quét)
 * | `not_available` (cần định mức hoặc dữ liệu "mở rộng sau"); level ok / info / warn / bad; count; rows để xem chi tiết.
 */
import { sql } from 'drizzle-orm';
import { Hono } from 'hono';
import { businessDate, LIMITS, maskPhone, startOfBusinessDay } from '@pos/shared';
import type { AppEnv } from '../env';
import type { DB } from '../db/client';
import { iso, now } from '../lib/http';
import { denyDisplay, requirePerm, requireSession } from '../middleware/auth';
import { AuditType, auditStmt } from '../services/audit';
import { addDays, resolvePeriod, spanDays } from '../services/books-calc';

export const fraudRoutes = new Hono<AppEnv>();
fraudRoutes.use('*', requireSession, denyDisplay);

type Level = 'ok' | 'info' | 'warn' | 'bad';
type Status = 'active' | 'prevention' | 'not_available';
interface Situation {
  no: string;
  group: 'A' | 'B' | 'C' | 'D' | 'E' | 'F' | 'G' | 'H';
  title: string;
  status: Status;
  level: Level;
  count: number;
  summary: string;
  detect: string;
  prevent: string;
  rows: Array<Record<string, unknown>>;
  /** Số tiền liên quan ước tính (₫) — dòng "≈ X₫" trên thẻ Khẩn cấp / Nên xem. */
  money: number;
}

const GROUPS: Record<Situation['group'], string> = {
  A: 'Gian lận tiền mặt',
  B: 'Gian lận kho / thịt',
  C: 'Gian lận nguyên liệu',
  D: 'Gian lận thanh toán điện tử',
  E: 'Gian lận khuyến mãi / điểm',
  F: 'Gian lận chi phí',
  G: 'Gian lận thời gian / nhân sự',
  H: 'Gian lận công nghệ',
};

const worst = (...ls: Level[]): Level => (ls.includes('bad') ? 'bad' : ls.includes('warn') ? 'warn' : ls.includes('info') ? 'info' : 'ok');
const n = (v: unknown) => Number(v ?? 0);
/** Lệch két báo chủ (README Business Rules): mặc định LIMITS.CASH_DIFF_ALERT, chủ đổi ở Cài đặt › Hạn mức (stores.cash_diff_limit). */
const CASH_ALERT = LIMITS.CASH_DIFF_ALERT;
/** Hao hụt: > 5% cần xem, > 10% có vấn đề (phần nghìn). */
const SHRINK_WARN = LIMITS.SHRINK_WARN_PERMILLE;
const SHRINK_BAD = LIMITS.SHRINK_DANGER_PERMILLE;

interface AuditRow {
  id: string;
  business_date: string;
  type: string;
  staff_id: string | null;
  staff_name: string | null;
  approver_id: string | null;
  approver_name: string | null;
  order_id: string | null;
  order_code: string | null;
  amount: number | null;
  reason: string;
  data: string | null;
  created_at: number;
}

const auditPub = (a: AuditRow) => ({
  day: a.business_date,
  at: iso(n(a.created_at)),
  staff: a.staff_name,
  approver: a.approver_name,
  order_code: a.order_code,
  amount: a.amount,
  reason: a.reason,
});
const parse = (s: string | null) => {
  try {
    return s ? (JSON.parse(s) as Record<string, unknown>) : {};
  } catch {
    return {};
  }
};

/** Dữ liệu quét trong kỳ — dùng chung cho 24 tình huống, cảnh báo và 6 chỉ số sức khỏe. */
async function scan(db: DB, storeId: string, from: string, to: string) {
  const S = storeId;
  const histFrom = addDays(from, -60);
  const [audits, shifts, counts, rawCounts, rawBuys, rawLosses, stockIns, discards, ingBuys, ingCounts, qrUnmatched, payDay, orderDay, mixes, expenses, expHist, points, pending, staffRows, rawMeats, products, ingredients, storeRow] =
    await Promise.all([
      db.all<AuditRow>(sql`SELECT * FROM audit_log WHERE store_id = ${S} AND business_date BETWEEN ${from} AND ${to} ORDER BY created_at DESC LIMIT 5000`),
      db.all<Record<string, any>>(sql`SELECT * FROM shifts WHERE store_id = ${S} AND business_date BETWEEN ${addDays(from, -14)} AND ${to} ORDER BY opened_at`),
      db.all<Record<string, any>>(sql`SELECT * FROM stock_counts WHERE store_id = ${S} AND business_date BETWEEN ${addDays(from, -14)} AND ${to} ORDER BY business_date`),
      db.all<Record<string, any>>(sql`SELECT * FROM raw_counts WHERE store_id = ${S} AND business_date BETWEEN ${from} AND ${to}`),
      db.all<Record<string, any>>(sql`SELECT * FROM raw_buys WHERE store_id = ${S} AND business_date BETWEEN ${from} AND ${to} AND void = 0`),
      db.all<Record<string, any>>(sql`SELECT * FROM raw_losses WHERE store_id = ${S} AND business_date BETWEEN ${from} AND ${to}`),
      db.all<{ business_date: string; staff_id: string; product_id: string }>(
        sql`SELECT DISTINCT business_date, staff_id, product_id FROM stock_logs WHERE store_id = ${S} AND business_date BETWEEN ${from} AND ${to} AND type = 'in' AND void = 0`,
      ),
      db.all<Record<string, any>>(sql`SELECT * FROM stock_logs WHERE store_id = ${S} AND business_date BETWEEN ${from} AND ${to} AND type = 'out' AND void = 0 ORDER BY created_at`),
      db.all<Record<string, any>>(sql`SELECT * FROM ingredient_purchases WHERE store_id = ${S} AND business_date BETWEEN ${histFrom} AND ${to} AND void = 0 ORDER BY created_at`),
      db.all<Record<string, any>>(sql`SELECT * FROM ingredient_counts WHERE store_id = ${S} AND business_date BETWEEN ${from} AND ${to}`),
      db.all<Record<string, any>>(
        sql`SELECT p.*, o.code AS order_code FROM payments p JOIN orders o ON o.id = p.order_id
            WHERE p.store_id = ${S} AND p.method = 'qr' AND p.qr_unmatched = 1 AND p.bank_ref IS NULL AND p.is_refund = 0 AND p.business_date BETWEEN ${addDays(from, -30)} AND ${to}`,
      ),
      db.all<{ day: string; method: string; total: number }>(
        sql`SELECT business_date AS day, method, sum(amount) AS total FROM payments WHERE store_id = ${S} AND is_refund = 0 AND business_date BETWEEN ${addDays(from, -28)} AND ${to} GROUP BY 1, 2`,
      ),
      db.all<{ day: string; staff_id: string; n: number; voided: number }>(
        sql`SELECT business_date AS day, staff_id, count(*) AS n, count(CASE WHEN status = 'void' THEN 1 END) AS voided FROM orders
            WHERE store_id = ${S} AND business_date BETWEEN ${from} AND ${to} AND NOT (type = 'table' AND status = 'new') GROUP BY 1, 2`,
      ),
      db.all<{ staff_id: string; n: number }>(
        sql`SELECT staff_id, count(*) AS n FROM orders WHERE store_id = ${S} AND business_date BETWEEN ${from} AND ${to} AND method = 'mix' AND status <> 'void' GROUP BY 1`,
      ),
      db.all<Record<string, any>>(
        sql`SELECT * FROM expenses WHERE store_id = ${S} AND business_date BETWEEN ${from} AND ${to} AND voided_at IS NULL AND status IN ('done', 'approved', 'pending') ORDER BY created_at`,
      ),
      db.all<{ category: string; avg: number; n: number }>(
        sql`SELECT category, avg(amount) AS avg, count(*) AS n FROM expenses WHERE store_id = ${S} AND business_date BETWEEN ${addDays(from, -30)} AND ${addDays(from, -1)}
            AND voided_at IS NULL AND status IN ('done', 'approved') AND ref_type IS NULL GROUP BY 1`,
      ),
      db.all<{ customer_id: string; phone: string; name: string | null; n: number; pts: number }>(
        sql`SELECT pl.customer_id, c.phone, c.name, count(*) AS n, sum(pl.points) AS pts FROM point_logs pl JOIN customers c ON c.id = pl.customer_id
            WHERE pl.store_id = ${S} AND pl.type = 'earn' AND pl.points > 0 AND pl.created_at >= ${Date.parse(`${from}T00:00:00Z`) - 25_200_000}
              AND pl.created_at < ${Date.parse(`${addDays(to, 1)}T00:00:00Z`) - 25_200_000}
            GROUP BY 1 ORDER BY n DESC LIMIT 10`,
      ),
      db.all<{ n: number; owner_n: number }>(
        sql`SELECT count(*) AS n, count(CASE WHEN approver_base = 'owner' THEN 1 END) AS owner_n FROM approval_requests WHERE store_id = ${S} AND status = 'pending'`,
      ),
      db.all<{ id: string; name: string }>(sql`SELECT id, name FROM staff WHERE store_id = ${S}`),
      db.all<{ id: string; name: string }>(sql`SELECT id, name FROM raw_meats WHERE store_id = ${S}`),
      db.all<{ id: string; name: string; cost: number }>(sql`SELECT id, name, cost FROM finished_products WHERE store_id = ${S}`),
      db.all<{ id: string; name: string; unit: string }>(sql`SELECT id, name, unit FROM ingredients WHERE store_id = ${S}`),
      db.all<{ v: number | null }>(sql`SELECT cash_diff_limit AS v FROM stores WHERE id = ${S}`),
    ]);
  // Đối chiếu của chủ: đơn app chủ báo "Không có trên app" + mua thử không có đơn khớp (trong kỳ).
  const fromAt = startOfBusinessDay(from);
  const toAt = startOfBusinessDay(addDays(to, 1));
  const [appMissing, mysteryMiss] = await Promise.all([
    db.all<Record<string, any>>(
      sql`SELECT o.id, o.code, o.source, o.app_code, o.total, o.created_at, o.business_date, o.app_checked_at, s.name AS staff_name FROM orders o LEFT JOIN staff s ON s.id = o.staff_id
          WHERE o.store_id = ${S} AND o.app_check = 'missing' AND o.app_checked_at >= ${fromAt} AND o.app_checked_at < ${toAt} ORDER BY o.app_checked_at DESC LIMIT 100`,
    ),
    db.all<Record<string, any>>(
      sql`SELECT * FROM mystery_buys WHERE store_id = ${S} AND business_date BETWEEN ${from} AND ${to} AND order_code IS NULL ORDER BY created_at DESC LIMIT 100`,
    ),
  ]);
  return { appMissing, mysteryMiss, audits, shifts, counts, rawCounts, rawBuys, rawLosses, stockIns, discards, ingBuys, ingCounts, qrUnmatched, payDay, orderDay, mixes, expenses, expHist, points, pending: pending[0] ?? { n: 0, owner_n: 0 }, staffRows, rawMeats, products, ingredients, cashLimit: storeRow[0]?.v ?? CASH_ALERT };
}

type Scan = Awaited<ReturnType<typeof scan>>;

function evaluate(d: Scan, from: string, to: string) {
  const staff = new Map(d.staffRows.map((x) => [x.id, x.name]));
  const prod = new Map(d.products.map((x) => [x.id, x.name]));
  const costKg = new Map(d.products.map((x) => [x.id, n(x.cost)]));
  const gramMoney = (pid: unknown, grams: unknown) => Math.round((Math.max(0, n(grams)) * (costKg.get(String(pid)) ?? 0)) / 1000);
  const sum = <T,>(xs: T[], f: (x: T) => number) => xs.reduce((a, x) => a + (Number.isFinite(f(x)) ? f(x) : 0), 0);
  const raw = new Map(d.rawMeats.map((x) => [x.id, x.name]));
  const ing = new Map(d.ingredients.map((x) => [x.id, x.name]));
  const inPeriod = (day: string) => day >= from && day <= to;
  const A = (t: string) => d.audits.filter((a) => a.type === t);
  const nm = (id: unknown) => (id ? staff.get(String(id)) ?? String(id) : '');

  // ---- dữ liệu dẫn xuất dùng chung
  const billVoids = A(AuditType.BILL_VOID);
  const selfApproved = d.audits.filter((a) => a.approver_id && a.approver_id === a.staff_id && [AuditType.BILL_VOID, AuditType.ITEM_VOID, AuditType.STOCK_DISCARD, AuditType.REPRINT, AuditType.PREORDER_CANCEL].includes(a.type as never));
  const voidsByStaffDay = new Map<string, AuditRow[]>();
  for (const a of billVoids) {
    const k = `${a.business_date}|${a.staff_id}`;
    voidsByStaffDay.set(k, [...(voidsByStaffDay.get(k) ?? []), a]);
  }
  const voidHeavy = [...voidsByStaffDay].filter(([, v]) => v.length > 3).map(([k, v]) => ({ day: k.split('|')[0], staff: v[0]?.staff_name, count: v.length }));
  const ordersPerDay = new Map<string, { n: number; voided: number }>();
  for (const r of d.orderDay) {
    const x = ordersPerDay.get(r.day) ?? { n: 0, voided: 0 };
    x.n += n(r.n);
    x.voided += n(r.voided);
    ordersPerDay.set(r.day, x);
  }
  const highVoidRate = [...ordersPerDay].filter(([, v]) => v.n >= 20 && v.voided * 20 > v.n).map(([day, v]) => ({ day, orders: v.n, voided: v.voided, rate: Math.round((v.voided * 1000) / v.n) }));
  const wasteCash = billVoids.filter((a) => {
    const x = parse(a.data);
    return x.stock_mode === 'waste' && x.refund_mode === 'cash';
  });
  // 2 NV cùng liên quan nhiều lần hủy: cặp người hủy + người duyệt.
  const pairs = new Map<string, number>();
  for (const a of [...billVoids, ...A(AuditType.ITEM_VOID)]) {
    if (!a.approver_id || a.approver_id === a.staff_id) continue;
    const k = [a.staff_name ?? '', a.approver_name ?? ''].join(' + ');
    pairs.set(k, (pairs.get(k) ?? 0) + 1);
  }
  const hotPairs = [...pairs].filter(([, c]) => c >= 3).map(([pair, count]) => ({ pair, count }));

  const closed = d.shifts.filter((s) => s.closed_at != null);
  const closedIn = closed.filter((s) => inPeriod(s.business_date));
  const shortShifts = closedIn.filter((s) => n(s.diff) < 0);
  // 1 NV thiếu két nhiều ca liên tiếp.
  const streaks: Array<{ staff: string; shifts: number }> = [];
  const byCashier = new Map<string, Array<Record<string, any>>>();
  for (const s of closed) byCashier.set(s.cashier_id, [...(byCashier.get(s.cashier_id) ?? []), s]);
  for (const [cid, list] of byCashier) {
    let run = 0;
    let best = 0;
    for (const s of list) {
      run = n(s.diff) < 0 ? run + 1 : 0;
      best = Math.max(best, run);
    }
    if (best >= 2) streaks.push({ staff: nm(cid), shifts: best });
  }
  const shiftRow = (s: Record<string, any>) => ({ day: s.business_date, shift: s.name, cashier: nm(s.cashier_id), expected: s.expected_cash, counted: s.counted_cash, staff_counted: s.staff_counted_cash, diff: s.diff, note: s.note });

  const countsIn = d.counts.filter((c) => inPeriod(c.business_date));
  const shrinkRows = countsIn
    .filter((c) => n(c.variance_pct) > SHRINK_WARN)
    .map((c) => ({ day: c.business_date, product: prod.get(c.product_id) ?? c.product_id, variance_g: c.variance, pct: c.variance_pct, in_g: c.in_qty, note: c.note, money: gramMoney(c.product_id, c.variance) }));
  const shrinkMoney = sum(shrinkRows, (r) => r.money);
  // Đối chiếu của chủ (management-panel.md › Tiền & Két mục 4): đơn app không có trên app, mua thử không có đơn.
  const appMissRows = d.appMissing.map((o) => ({ day: o.business_date, at: iso(n(o.created_at)), order_code: o.code, source: o.source, amount: n(o.total), staff: o.staff_name, issue: 'Đơn app không có trên app' }));
  const mysteryRows = d.mysteryMiss.map((m) => ({ day: m.business_date, time: m.buy_time, amount: n(m.amount), note: m.note, staff: m.cashier_name, issue: 'Mua thử không có đơn' }));
  // Hao hụt = 0% nhiều ngày liên tiếp (≥ 3 ngày có nhập lò) — đáng ngờ.
  const zeroRuns: Array<{ product: string; days: number }> = [];
  const byProd = new Map<string, Array<Record<string, any>>>();
  for (const c of d.counts) byProd.set(c.product_id, [...(byProd.get(c.product_id) ?? []), c]);
  for (const [pid, list] of byProd) {
    let run = 0;
    let best = 0;
    for (const c of list) {
      if (n(c.in_qty) <= 0) continue;
      run = n(c.variance) === 0 ? run + 1 : 0;
      best = Math.max(best, run);
    }
    if (best >= 3) zeroRuns.push({ product: prod.get(pid) ?? pid, days: best });
  }

  const rawShort = d.rawCounts.filter((r) => n(r.counted) < n(r.expected)).map((r) => ({ day: r.business_date, item: raw.get(r.raw_id) ?? r.raw_id, expected: r.expected, counted: r.counted, missing: n(r.expected) - n(r.counted), staff: nm(r.staff_id) }));
  const rawFlag = d.rawBuys.filter((r) => r.flag && !r.farm_checked).map((r) => ({ day: r.business_date, supplier: r.supplier, con: r.con, amount: r.amount, staff: nm(r.staff_id), flag: parse(r.flag) }));
  const rawCash = d.rawBuys.filter((r) => r.payment === 'cash').map((r) => ({ day: r.business_date, supplier: r.supplier, item: raw.get(r.raw_id) ?? r.raw_id, con: r.con, amount: r.amount, staff: nm(r.staff_id) }));
  // Người mua thịt sống = người nhập lò cùng ngày.
  const sameHands = d.rawBuys
    .filter((r) => d.stockIns.some((s) => s.business_date === r.business_date && s.staff_id === r.staff_id))
    .map((r) => ({ day: r.business_date, staff: nm(r.staff_id), item: raw.get(r.raw_id) ?? r.raw_id, con: r.con }));

  const discByDay = new Map<string, Array<Record<string, any>>>();
  for (const x of d.discards) discByDay.set(x.business_date, [...(discByDay.get(x.business_date) ?? []), x]);
  const heavyDiscard = [...discByDay].filter(([, v]) => v.length > 2).map(([day, v]) => ({ day, count: v.length, grams: v.reduce((a, x) => a + n(x.qty), 0), staff: [...new Set(v.map((x) => nm(x.staff_id)))].join(', ') }));

  // Giá NL đột biến: đơn giá > 120% bình quân 60 ngày trước đó của cùng mặt hàng.
  const priceSpikes: Array<Record<string, unknown>> = [];
  for (const p of d.ingBuys.filter((x) => inPeriod(x.business_date))) {
    const hist = d.ingBuys.filter((h) => h.ingredient_id === p.ingredient_id && n(h.created_at) < n(p.created_at));
    if (hist.length < 2) continue;
    const avg = hist.reduce((a, h) => a + n(h.unit_price), 0) / hist.length;
    if (avg > 0 && n(p.unit_price) > avg * 1.2) {
      priceSpikes.push({ day: p.business_date, item: ing.get(p.ingredient_id) ?? p.ingredient_id, supplier: p.supplier, unit_price: p.unit_price, avg_price: Math.round(avg), pct: Math.round(((n(p.unit_price) - avg) * 1000) / avg), staff: nm(p.staff_id), photo: p.photo });
    }
  }
  const ingCountDiff = d.ingCounts
    .filter((x) => n(x.system_qty) > 0 && Math.abs(n(x.diff)) * 10 > n(x.system_qty))
    .map((x) => ({ day: x.business_date, item: ing.get(x.ingredient_id) ?? x.ingredient_id, system: x.system_qty, actual: x.actual_qty, diff: x.diff, pct: Math.round((n(x.diff) * 1000) / n(x.system_qty)), staff: nm(x.staff_id) }));

  // QR thấp bất thường: tỷ lệ QR trong kỳ < 1/2 tỷ lệ QR 28 ngày trước đó.
  const share = (a: string, b: string) => {
    const rows = d.payDay.filter((x) => x.day >= a && x.day <= b);
    const tot = rows.reduce((s, x) => s + n(x.total), 0);
    const qr = rows.filter((x) => x.method === 'qr' || x.method === 'mix').reduce((s, x) => s + n(x.total), 0);
    return tot > 0 ? Math.round((qr * 1000) / tot) : null;
  };
  const qrNow = share(from, to);
  const qrBefore = share(addDays(from, -28), addDays(from, -1));
  const qrLow = qrNow != null && qrBefore != null && qrBefore > 0 && qrNow * 2 < qrBefore;

  const expIn = d.expenses;
  const noPhoto = expIn.filter((e) => !e.photo && !e.ref_type).map((e) => ({ day: e.business_date, staff: nm(e.staff_id), category: e.category, description: e.description, amount: e.amount, status: e.status }));
  const expBy = new Map<string, number>();
  for (const e of expIn.filter((x) => !x.ref_type)) expBy.set(`${e.business_date}|${e.staff_id}`, (expBy.get(`${e.business_date}|${e.staff_id}`) ?? 0) + 1);
  const expFrequent = [...expBy].filter(([, c]) => c > 3).map(([k, c]) => ({ day: k.split('|')[0], staff: nm(k.split('|')[1]), count: c }));
  const expHigh = expIn
    .filter((e) => !e.ref_type)
    .flatMap((e) => {
      const h = d.expHist.find((x) => x.category === e.category);
      if (!h || n(h.n) < 3 || n(h.avg) <= 0 || n(e.amount) <= n(h.avg) * 2) return [];
      return [{ day: e.business_date, staff: nm(e.staff_id), category: e.category, description: e.description, amount: e.amount, avg: Math.round(n(h.avg)), photo: e.photo }];
    });
  const overLimit = expIn.filter((e) => e.approval_id).map((e) => ({ day: e.business_date, staff: nm(e.staff_id), description: e.description, amount: e.amount, status: e.status }));

  const reprints = A(AuditType.REPRINT);
  const reprintByOrder = new Map<string, AuditRow[]>();
  for (const r of reprints) if (r.order_id) reprintByOrder.set(r.order_id, [...(reprintByOrder.get(r.order_id) ?? []), r]);
  const multiReprint = [...reprintByOrder].filter(([, v]) => v.length >= 2).map(([, v]) => ({ order_code: v[0]?.order_code, count: v.length, staff: [...new Set(v.map((x) => x.staff_name))].join(', ') }));

  const dataEdits = d.audits.filter((a) =>
    ([AuditType.PRICE_EDIT, AuditType.MENU_EDIT, AuditType.ROLE_EDIT, AuditType.PIN_RESET, AuditType.SETTINGS, AuditType.STOCK_EDIT, AuditType.STOCK_VOID, AuditType.BOOK_UNLOCK, AuditType.RAW_VOID, AuditType.ING_VOID] as string[]).includes(a.type),
  );

  const S = (x: Omit<Situation, 'count' | 'money'> & { count?: number; money?: number }): Situation => ({ ...x, count: x.count ?? x.rows.length, money: Math.round(x.money ?? 0) });

  const situations: Situation[] = [
    S({
      no: '1', group: 'A', title: 'Bán không ghi hóa đơn', status: 'active',
      // Đơn app không có trên app / mua thử không có đơn: hiện riêng từng thẻ ở Tổng quan (owner_findings), ở đây chỉ đếm + liệt kê.
      level: shrinkRows.some((r) => n(r.pct) > SHRINK_BAD) ? 'bad' : shrinkRows.length ? 'warn' : appMissRows.length || mysteryRows.length ? 'info' : 'ok',
      count: shrinkRows.length + appMissRows.length + mysteryRows.length,
      summary: [
        shrinkRows.length ? `${shrinkRows.length} lần chốt kho lệch > 5% (thịt hết nhanh hơn doanh thu)` : 'Kho thịt khớp doanh thu',
        appMissRows.length ? `${appMissRows.length} đơn app không có trên app` : '',
        mysteryRows.length ? `${mysteryRows.length} lần mua thử không có đơn` : '',
      ].filter(Boolean).join(' · '),
      detect: 'Thịt quay hết nhanh hơn doanh thu. Chênh lệch kho lớn. Đơn ghi là đơn app nhưng không có trên app. Mua thử không có đơn', prevent: 'Mọi thịt chặt phải có đơn. Khách thấy màn hình. Chủ so đơn Grab/Shopee với app, mua thử bí mật',
      rows: [...shrinkRows, ...appMissRows, ...mysteryRows], money: shrinkMoney,
    }),
    S({
      no: '2', group: 'A', title: 'Ghi sai số tiền', status: 'active',
      level: A(AuditType.PRICE_MISMATCH).length ? 'warn' : 'ok',
      summary: A(AuditType.PRICE_MISMATCH).length ? `${A(AuditType.PRICE_MISMATCH).length} đơn offline lệch giá với máy chủ` : 'Giá do POS tự tính, không có đơn lệch giá',
      detect: 'Menu giá cố định, POS tự tính. Máy đối chiếu giá đơn offline khi đồng bộ', prevent: 'Giá trong hệ thống, chỉ chủ sửa. Khách thấy giá trên màn hình', rows: A(AuditType.PRICE_MISMATCH).map(auditPub),
    }),
    S({
      no: '3', group: 'A', title: 'Hủy hóa đơn sau thu tiền', status: 'active',
      level: selfApproved.some((a) => a.type === AuditType.BILL_VOID) ? 'bad' : voidHeavy.length || highVoidRate.length ? 'warn' : billVoids.length ? 'info' : 'ok',
      count: billVoids.length, money: sum(billVoids, (a) => n(a.amount)),
      summary: `${billVoids.length} lần hủy HĐ${voidHeavy.length ? ` · ${voidHeavy.length} lần NV hủy > 3 HĐ/ngày` : ''}${highVoidRate.length ? ` · ${highVoidRate.length} ngày tỷ lệ hủy > 5%` : ''}`,
      detect: 'Nhật ký hủy HĐ. Tần suất hủy cao bất thường. Lệch két', prevent: 'Hủy HĐ đã thu cần PIN QL + chặn tự duyệt. Báo chủ realtime',
      rows: billVoids.map((a) => ({ ...auditPub(a), self_approved: a.approver_id != null && a.approver_id === a.staff_id })),
    }),
    S({
      no: '4', group: 'A', title: 'Thối dư cho khách quen (chia nhau)', status: 'active',
      level: shortShifts.some((s) => -n(s.diff) > d.cashLimit) ? 'bad' : shortShifts.length ? 'warn' : 'ok',
      summary: shortShifts.length ? `${shortShifts.length} ca thiếu két, tổng ${shortShifts.reduce((a, s) => a + n(s.diff), 0)}₫` : 'Không ca nào thiếu két',
      detect: 'Két thiếu cuối ca', prevent: 'Đối soát két mỗi ca. Lệch > 20k báo chủ', rows: shortShifts.map(shiftRow), money: sum(shortShifts, (s) => Math.abs(n(s.diff))),
    }),
    (() => {
      const mismatch = closedIn.filter((s) => s.staff_counted_cash != null && s.counted_cash != null && n(s.staff_counted_cash) !== n(s.counted_cash));
      const notRecv = closedIn.filter((s) => n(s.hand_over) > 0 && !s.received && now() - n(s.closed_at) > 86_400_000);
      return S({
        no: '5', group: 'A', title: 'Không nộp hết tiền cuối ca', status: 'active',
        level: notRecv.length ? 'bad' : mismatch.length ? 'warn' : 'ok',
        count: mismatch.length + notRecv.length,
        money: sum(notRecv, (s) => n(s.hand_over)) + sum(mismatch, (s) => Math.abs(n(s.staff_counted_cash) - n(s.counted_cash))),
        summary: `${mismatch.length} ca số NV đếm ≠ QL đếm · ${notRecv.length} ca nộp tiền quá 24h chưa xác nhận đã nhận`,
        detect: 'Két phải có = máy tính tự động. So với số đếm', prevent: 'NV đếm trước (không thấy số máy tính), QL đếm sau',
        rows: [...mismatch.map((s) => ({ ...shiftRow(s), issue: 'NV đếm ≠ QL đếm' })), ...notRecv.map((s) => ({ ...shiftRow(s), hand_over: s.hand_over, issue: 'Chưa xác nhận đã nhận tiền nộp' }))],
      });
    })(),
    S({
      no: '6', group: 'B', title: 'Khai khống số thịt sống mua', status: 'active',
      level: rawShort.length || rawFlag.length ? 'bad' : sameHands.length ? 'warn' : 'ok',
      count: rawShort.length + rawFlag.length + sameHands.length,
      summary: `${rawShort.length} lần đếm tủ thiếu · ${rawFlag.length} phiếu lệch hóa đơn trại · ${sameHands.length} lần người mua = người nhập lò`,
      detect: 'Đếm tủ lạnh ≠ Mua − Quay. Đối chiếu phiếu farm hàng tuần', prevent: 'Bắt buộc chụp ảnh phiếu giao. Người mua ≠ Người quay',
      rows: [...rawShort.map((r) => ({ ...r, issue: 'Đếm tủ thiếu' })), ...rawFlag.map((r) => ({ ...r, issue: 'Lệch hóa đơn trại' })), ...sameHands.map((r) => ({ ...r, issue: '1 người làm cả 2 đầu' }))],
    }),
    S({
      no: '7', group: 'B', title: 'Ăn bớt thịt quay', status: 'active',
      level: shrinkRows.some((r) => n(r.pct) > SHRINK_BAD) ? 'bad' : shrinkRows.length || zeroRuns.length ? 'warn' : 'ok',
      count: shrinkRows.length + zeroRuns.length,
      summary: `${shrinkRows.filter((r) => n(r.pct) > SHRINK_BAD).length} lần hao hụt > 10% · ${zeroRuns.length} mặt hàng hao hụt 0% nhiều ngày (đáng ngờ)`,
      detect: 'Nhập lò − Bán − Bỏ ≠ Tồn. Hao hụt > 10%', prevent: 'Chốt kho cuối ngày bắt buộc. Ngưỡng chênh lệch cảnh báo',
      rows: [...shrinkRows, ...zeroRuns.map((z) => ({ ...z, issue: 'Hao hụt 0% liên tiếp' }))], money: shrinkMoney,
    }),
    S({
      no: '8', group: 'B', title: 'Báo hỏng / bỏ khống', status: 'active',
      level: wasteCash.length ? 'bad' : heavyDiscard.length ? 'warn' : d.discards.length ? 'info' : 'ok',
      count: d.discards.length + wasteCash.length,
      money: sum(d.discards, (x) => gramMoney(x.product_id, x.qty)) + sum(wasteCash, (a) => n(a.amount)),
      summary: `${d.discards.length} phiếu bỏ/hỏng · ${heavyDiscard.length} ngày báo hỏng > 2 lần · ${wasteCash.length} lần hàng bỏ + hoàn tiền mặt`,
      detect: 'Tần suất báo hỏng cao bất thường. Trend 7 ngày', prevent: 'Báo hỏng cần PIN QL duyệt. Hàng bỏ + hoàn tiền mặt → cần chủ duyệt',
      rows: [
        ...d.discards.map((x) => ({ day: x.business_date, at: iso(n(x.created_at)), product: prod.get(x.product_id) ?? x.product_id, grams: x.qty, reason: x.reason, staff: nm(x.staff_id), approver: nm(x.approved_by) })),
        ...wasteCash.map((a) => ({ ...auditPub(a), issue: 'Hàng bỏ + hoàn tiền mặt' })),
      ],
    }),
    S({
      no: '9', group: 'B', title: 'Bán thịt sống ra ngoài', status: 'active',
      level: rawShort.length ? 'bad' : d.rawLosses.length > 2 ? 'warn' : 'ok',
      count: rawShort.length + d.rawLosses.length,
      summary: `${rawShort.length} lần đếm tủ thiếu con · ${d.rawLosses.length} lần ghi chết/hỏng`,
      detect: 'Đếm tủ lạnh thiếu', prevent: 'Đếm tủ hàng ngày. Chỉ NV quay tiếp cận tủ',
      rows: [...rawShort, ...d.rawLosses.map((r) => ({ day: r.business_date, item: raw.get(r.raw_id) ?? r.raw_id, con: r.con, reason: r.reason, staff: nm(r.staff_id), issue: 'Chết/hỏng' }))],
    }),
    S({
      no: '10', group: 'C', title: 'Khai khống giá mua nguyên liệu', status: 'active',
      level: priceSpikes.length ? 'warn' : 'ok',
      summary: priceSpikes.length ? `${priceSpikes.length} phiếu nhập giá cao hơn > 20% bình quân 60 ngày` : 'Không có giá nhập đột biến',
      detect: 'So sánh giá mua qua thời gian. Giá đột biến', prevent: 'Chụp ảnh hóa đơn mua. Chủ kiểm tra giá định kỳ', rows: priceSpikes,
    }),
    S({
      no: '11', group: 'C', title: 'Khai khống số lượng nguyên liệu', status: 'active',
      level: ingCountDiff.some((x) => Math.abs(n(x.pct)) > 200) ? 'bad' : ingCountDiff.length ? 'warn' : 'ok',
      summary: ingCountDiff.length ? `${ingCountDiff.length} mặt hàng kiểm kê lệch > 10% (so theo định mức: mở rộng sau)` : 'Kiểm kê không lệch lớn (so theo định mức: mở rộng sau)',
      detect: 'Kiểm kê tuần: chênh lệch kiểm kê lớn bất thường (so theo định mức: mở rộng sau)', prevent: 'Kiểm kê vật lý hàng tuần', rows: ingCountDiff,
    }),
    S({
      no: '12', group: 'C', title: 'Lấy nguyên liệu về nhà', status: 'not_available', level: 'info', count: 0,
      summary: 'Cần định mức (RECIPE) để so tiêu hao với doanh số — mở rộng sau',
      detect: 'Tiêu hao giữa 2 lần kiểm kê tăng bất thường so với doanh số (so định mức: mở rộng sau)', prevent: 'Kiểm kê tuần. So sánh tiêu hao vs doanh số', rows: [],
    }),
    S({
      no: '13', group: 'D', title: 'Giả QR đã thanh toán', status: 'active',
      level: d.qrUnmatched.length ? 'bad' : 'ok', money: sum(d.qrUnmatched, (p) => n(p.amount)),
      summary: d.qrUnmatched.length ? `${d.qrUnmatched.length} khoản QR đã xác nhận nhưng chưa thấy tiền về ngân hàng` : 'Mọi QR đã khớp ngân hàng',
      detect: 'Webhook SePay đối soát: QR đã xác nhận mà 30 phút chưa có tiền khớp', prevent: 'NV bấm "Đã nhận đủ" (không nhận ảnh chụp)',
      rows: d.qrUnmatched.map((p) => ({ day: p.business_date, at: iso(n(p.created_at)), order_code: p.order_code, amount: p.amount, staff: nm(p.staff_id), qr_code: p.qr_code })),
    }),
    S({
      no: '14', group: 'D', title: 'Chuyển vào tài khoản cá nhân', status: 'active',
      level: qrLow ? 'warn' : 'ok', count: qrLow ? 1 : 0,
      summary: qrNow == null ? 'Chưa có doanh thu trong kỳ' : `Tỷ lệ QR kỳ này ${(qrNow / 10).toFixed(1)}%${qrBefore != null ? ` · 28 ngày trước ${(qrBefore / 10).toFixed(1)}%` : ''}${qrLow ? ' — thấp bất thường' : ''}`,
      detect: 'Doanh thu QR thấp bất thường', prevent: 'QR cố định trong hệ thống. Chỉ chủ cài TK ngân hàng',
      rows: [{ qr_share_now: qrNow, qr_share_before: qrBefore }],
    }),
    S({
      no: '15', group: 'E', title: 'Tự tạo khuyến mãi cho bạn bè', status: 'prevention', level: 'ok', count: 0,
      summary: 'Chỉ chủ tạo KM. Không có nút giảm giá thủ công', detect: '—', prevent: 'Chỉ chủ tạo KM. Không có giảm giá thủ công', rows: [],
    }),
    S({
      no: '16', group: 'E', title: 'Tích điểm SĐT nhân viên', status: 'active',
      level: A(AuditType.STAFF_PHONE).length ? 'warn' : 'ok',
      summary: A(AuditType.STAFF_PHONE).length ? `${A(AuditType.STAFF_PHONE).length} lần thử tích điểm SĐT NV (đã chặn)` : 'Không có lần thử',
      detect: 'Log "Tích điểm SĐT nhân viên"', prevent: 'Hệ thống chặn SĐT NV. Ghi nhật ký mọi lần thử', rows: A(AuditType.STAFF_PHONE).map(auditPub),
    }),
    (() => {
      const days = spanDays(from, to);
      const heavy = d.points.filter((p) => n(p.n) >= Math.max(5, days));
      return S({
        no: '17', group: 'E', title: 'Tích điểm vào SĐT người thân', status: 'active',
        level: heavy.length ? 'warn' : d.points.length ? 'info' : 'ok', count: heavy.length,
        summary: heavy.length ? `${heavy.length} SĐT tích điểm ≥ 1 lần/ngày trong kỳ` : 'Xem top SĐT tích điểm (chủ review hàng tuần)',
        detect: '1 SĐT tích điểm quá nhiều. Pattern bất thường', prevent: 'Báo cáo top SĐT tích điểm. Chủ review hàng tuần',
        rows: d.points.map((p) => ({ phone: maskPhone(p.phone), name: p.name, times: n(p.n), points: n(p.pts) })),
      });
    })(),
    S({
      no: '18', group: 'F', title: 'Phiếu chi khống', status: 'active',
      level: noPhoto.length || expFrequent.length ? 'warn' : 'ok',
      count: noPhoto.length + expFrequent.length, money: sum(noPhoto, (x) => n(x.amount)),
      summary: `${noPhoto.length} phiếu chi không có ảnh hóa đơn · ${expFrequent.length} lần 1 người chi > 3 phiếu/ngày · ${overLimit.length} phiếu vượt hạn mức`,
      detect: 'Tần suất chi cao. Không có hóa đơn', prevent: 'Hạn mức chi/lần, /ngày. NV bắt buộc ảnh hóa đơn. QL duyệt chi lớn',
      rows: [...noPhoto.map((x) => ({ ...x, issue: 'Không có ảnh' })), ...expFrequent.map((x) => ({ ...x, issue: 'Chi nhiều lần/ngày' })), ...overLimit.map((x) => ({ ...x, issue: 'Vượt hạn mức' }))],
    }),
    S({
      no: '19', group: 'F', title: 'Chi cao hơn thực tế', status: 'active',
      level: expHigh.length ? 'warn' : 'ok', money: sum(expHigh, (x) => n(x.amount) - n(x.avg)),
      summary: expHigh.length ? `${expHigh.length} khoản chi > 2 lần bình quân 30 ngày cùng danh mục` : 'Không có khoản chi bất thường',
      detect: 'So sánh giá với lịch sử', prevent: 'Ảnh hóa đơn. Chủ spot-check', rows: expHigh,
    }),
    S({
      no: '20', group: 'G', title: 'Chấm công khống', status: 'not_available', level: 'info', count: 0,
      summary: 'Chưa có dữ liệu chấm công để so với log đăng nhập POS',
      detect: 'Không có log đăng nhập POS', prevent: 'PIN đăng nhập = chấm công', rows: [],
    }),
    S({
      no: '21', group: 'G', title: 'Cho người ngoài vào bếp', status: 'prevention', level: 'ok', count: 0,
      summary: 'Phòng bằng camera và quy định', detect: '—', prevent: 'Camera. Quy định rõ', rows: [],
    }),
    S({
      no: '22', group: 'H', title: 'Sửa dữ liệu', status: 'active',
      level: dataEdits.some((a) => a.type === AuditType.BOOK_UNLOCK) ? 'warn' : dataEdits.length ? 'info' : 'ok',
      summary: dataEdits.length ? `${dataEdits.length} lần sửa giá / phân quyền / PIN / phiếu kho / mở khóa sổ` : 'Không có thao tác sửa dữ liệu',
      detect: 'Nhật ký: sửa giá, phân quyền, đặt lại PIN, sửa/hủy phiếu kho, mở khóa sổ', prevent: 'Chỉ chủ có admin. Phân quyền chặt',
      rows: dataEdits.map((a) => ({ ...auditPub(a), type: a.type })),
    }),
    S({
      no: '23', group: 'H', title: 'Dùng máy riêng', status: 'active',
      level: A(AuditType.DEVICE_PAIR).length ? 'info' : 'ok',
      summary: A(AuditType.DEVICE_PAIR).length ? `${A(AuditType.DEVICE_PAIR).length} thiết bị mới được ghép` : 'Không ghép thiết bị mới',
      detect: 'Nhật ký ghép thiết bị (mã ghép do QL/Chủ tạo)', prevent: 'Chỉ chủ có admin. Thu hồi thiết bị lạ', rows: A(AuditType.DEVICE_PAIR).map(auditPub),
    }),
    S({
      no: '24', group: 'H', title: 'Chụp dữ liệu', status: 'prevention', level: 'ok', count: 0,
      summary: 'Phòng bằng phân quyền chặt và camera', detect: '—', prevent: 'Phân quyền chặt (NV không thấy giá vốn, lãi lỗ). Camera', rows: [],
    }),
  ];

  // ---- Cảnh báo tự động (Dashboard Gian lận)
  const alerts: Array<{ level: 'bad' | 'warn'; title: string; count: number; ref: string }> = [];
  const push = (level: 'bad' | 'warn', title: string, count: number, ref: string) => count > 0 && alerts.push({ level, title, count, ref });
  push('bad', `Lệch két > ${d.cashLimit.toLocaleString('vi-VN')}₫`, closedIn.filter((s) => Math.abs(n(s.diff)) > d.cashLimit).length, '4');
  push('bad', 'Lệch kho > ngưỡng (hao hụt > 10%)', shrinkRows.filter((r) => n(r.pct) > SHRINK_BAD).length, '7');
  push('bad', 'Tự duyệt cho mình', selfApproved.length, '3');
  push('bad', 'Hàng bỏ + hoàn tiền mặt', wasteCash.length, '8');
  push('warn', 'Hủy HĐ > 3 lần/ngày/NV', voidHeavy.length, '3');
  push('warn', 'Báo hỏng > 2 lần/ngày', heavyDiscard.length, '8');
  push('warn', 'Tích điểm SĐT NV', A(AuditType.STAFF_PHONE).length, '16');
  push('warn', '1 NV thiếu két nhiều ca liên tiếp', streaks.length, '4');
  push('warn', 'Hao hụt = 0% nhiều ngày (đáng ngờ)', zeroRuns.length, '7');
  push('warn', 'Mua thịt sống bằng tiền mặt (không ghi nợ)', rawCash.length, '6');
  push('warn', 'In lại HĐ nhiều lần', multiReprint.length, '3');
  push('warn', '2 NV cùng liên quan nhiều lần hủy', hotPairs.length, '3');

  // ---- Lưu ý (notices) từ các nguồn quét khác
  const notices = {
    cash_drawer_open: A(AuditType.CASH_OPEN).map(auditPub),
    reprints: reprints.map(auditPub),
    multi_reprint: multiReprint,
    staff_pairs: hotPairs,
    mix_payments: d.mixes.map((m) => ({ staff: nm(m.staff_id), count: n(m.n) })),
    pin_resets: A(AuditType.PIN_RESET).map(auditPub),
    stock_edits: d.audits.filter((a) => a.type === AuditType.STOCK_EDIT || a.type === AuditType.STOCK_VOID).map((a) => ({ ...auditPub(a), type: a.type, data: parse(a.data) })),
    raw_cash: rawCash,
    cash_streaks: streaks,
    high_void_days: highVoidRate,
  };

  // ---- Trend 7 ngày: lệch két theo NV, hao hụt theo ngày, báo hỏng theo ngày
  const trendDays = Array.from({ length: 7 }, (_, i) => addDays(to, i - 6));
  const trends = {
    days: trendDays,
    cash_by_staff: [...byCashier].map(([cid, list]) => ({ staff: nm(cid), values: trendDays.map((day) => list.filter((s) => s.business_date === day).reduce((a, s) => a + n(s.diff), 0)) })),
    shrink_by_day: trendDays.map((day) => {
      const r = d.counts.filter((c) => c.business_date === day);
      const inq = r.reduce((a, c) => a + n(c.in_qty), 0);
      return inq > 0 ? Math.round((r.reduce((a, c) => a + n(c.variance), 0) * 1000) / inq) : null;
    }),
    discards_by_day: trendDays.map((day) => (discByDay.get(day) ?? []).length),
  };

  // ---- Thẻ phát hiện từng sự việc (Tổng quan của Chủ, theo prototype): đơn app không có thật, mua thử không có đơn.
  const hm = (ms: number) => new Date(ms + 25_200_000).toISOString().slice(11, 16);
  const ownerFindings = [
    ...d.appMissing.map((o) => ({
      id: `app:${o.code}`, level: 'bad' as const, group: 'A' as const, money: n(o.total), who: o.staff_name ?? '',
      title: `Đơn ${o.source ?? 'app'} #${o.code} (${n(o.total).toLocaleString('vi-VN')}₫) không có trên app`,
      why: 'Khách mua tại quầy trả tiền mặt nhưng bị ghi là đơn app để máy không đòi tiền vào két.',
      todo: `Hỏi ${o.staff_name ?? 'người bán'} đơn này của ai. Xem camera lúc ${hm(n(o.created_at))}.`,
    })),
    ...d.mysteryMiss.map((m) => ({
      id: `mt:${m.id}`, level: 'bad' as const, group: 'A' as const, money: n(m.amount), who: m.cashier_name ?? '',
      title: `Mua thử lúc ${m.buy_time}, trả ${n(m.amount).toLocaleString('vi-VN')}₫: không có đơn nào trên máy`,
      why: 'Khách đã trả tiền mà máy không có đơn là bán ngoài máy.',
      todo: `Hỏi ${m.cashier_name || 'người đứng quầy'}. Xem camera lúc ${m.buy_time}.`,
    })),
  ];

  return { situations, alerts, notices, trends, ownerFindings, shortShifts, shrinkRows, rawShort, billVoids, selfApproved, noPhoto, expHigh };
}

/** "Hôm nay quán có ổn không?" — 6 chỉ số (fraud-detection.md "Kiểm tra sức khỏe quán"). */
export async function healthCheck(db: DB, storeId: string, from: string, to: string) {
  const d = await scan(db, storeId, from, to);
  const e = evaluate(d, from, to);
  const inP = (day: string) => day >= from && day <= to;
  const closedIn = d.shifts.filter((s) => s.closed_at != null && inP(s.business_date));
  const cashDiff = closedIn.reduce((a, s) => a + n(s.diff), 0);
  const countsIn = d.counts.filter((c) => inP(c.business_date));
  const inq = countsIn.reduce((a, c) => a + n(c.in_qty), 0);
  const shrinkPct = inq > 0 ? Math.round((countsIn.reduce((a, c) => a + n(c.variance), 0) * 1000) / inq) : null;
  const clears = d.audits.filter((a) => a.type === AuditType.CART_CLEAR).length;
  const voids = e.billVoids.length;
  const ownerPending = n(d.pending.owner_n);
  const items: Array<{ key: string; label: string; level: Level; value: string; ref: string; money?: number }> = [
    {
      key: 'ket', label: 'Két tiền', ref: '4',
      level: closedIn.some((s) => Math.abs(n(s.diff)) > d.cashLimit) ? 'bad' : closedIn.some((s) => n(s.diff) !== 0) ? 'warn' : 'ok',
      value: closedIn.length ? `Lệch ${cashDiff.toLocaleString('vi-VN')}₫ (${closedIn.length} ca)` : 'Chưa chốt ca nào',
      money: closedIn.reduce((a, s) => a + Math.abs(n(s.diff)), 0),
    },
    {
      key: 'kho', label: 'Kho thịt', ref: '7',
      level: shrinkPct == null ? 'info' : shrinkPct > SHRINK_BAD ? 'bad' : shrinkPct > SHRINK_WARN ? 'warn' : 'ok',
      value: shrinkPct == null ? 'Chưa chốt kho' : `Hao hụt ${(shrinkPct / 10).toFixed(1)}%`,
    },
    {
      key: 'song', label: 'Thịt sống', ref: '9',
      level: e.rawShort.length ? 'bad' : d.rawCounts.length ? 'ok' : 'info',
      value: e.rawShort.length ? `Thiếu ${e.rawShort.reduce((a, r) => a + n(r.missing), 0)} con` : d.rawCounts.length ? 'Đếm tủ đủ' : 'Chưa đếm tủ',
    },
    {
      key: 'huy', label: 'Hủy/Xóa', ref: '3',
      level: e.selfApproved.length ? 'bad' : voids > 3 ? 'warn' : 'ok',
      value: `${voids} hủy HĐ · ${clears} xóa đơn`,
      money: e.billVoids.reduce((a, x) => a + n(x.amount), 0),
    },
    {
      key: 'chi', label: 'Sổ chi', ref: '18',
      level: e.expHigh.length || e.noPhoto.length ? 'warn' : 'ok',
      value: e.expHigh.length || e.noPhoto.length ? `${e.expHigh.length + e.noPhoto.length} khoản cần xem` : 'Không có khoản bất thường',
      money: [...e.expHigh, ...e.noPhoto].reduce((a, x) => a + n(x.amount), 0),
    },
    {
      key: 'duyet', label: 'Chờ duyệt', ref: 'duyet',
      level: ownerPending ? 'warn' : 'ok',
      value: ownerPending ? `${ownerPending} yêu cầu chờ chủ` : n(d.pending.n) ? `${n(d.pending.n)} yêu cầu chờ QL` : 'Không có',
    },
  ];
  return { items, overall: worst(...items.map((i) => i.level)), alerts: e.alerts };
}

// EP-55
fraudRoutes.get('/reports/fraud', requirePerm('report.fraud'), async (c) => {
  const db = c.get('db');
  const storeId = c.get('device').store_id;
  const today = businessDate(now());
  const p = resolvePeriod({ period: c.req.query('period') ?? '7d', from: c.req.query('from'), to: c.req.query('to') }, today);
  const d = await scan(db, storeId, p.from, p.to);
  const e = evaluate(d, p.from, p.to);

  // Việc chủ cần làm (fcTasks): xác nhận cọc QR, xác nhận đơn app, mua thử bí mật.
  const [depositQr, appOrders, lastMystery] = await Promise.all([
    db.all<Record<string, any>>(
      sql`SELECT p.amount, p.created_at, o.code, o.customer_name, o.pickup_at FROM payments p JOIN orders o ON o.id = p.order_id
          WHERE p.store_id = ${storeId} AND p.is_deposit = 1 AND p.method = 'qr' AND p.bank_ref IS NULL AND p.is_refund = 0 AND o.status <> 'void'
          ORDER BY p.created_at DESC LIMIT 50`,
    ),
    db.all<Record<string, any>>(
      sql`SELECT code, source, app_code, total, created_at FROM orders WHERE store_id = ${storeId} AND type = 'delivery' AND status <> 'void' AND app_check IS NULL AND business_date = ${today} ORDER BY created_at DESC LIMIT 100`,
    ),
    db.all<{ at: number }>(sql`SELECT max(created_at) AS at FROM audit_log WHERE store_id = ${storeId} AND type = 'fraud.mystery'`),
  ]);
  const lastAt = n(lastMystery[0]?.at);
  const tasks = [
    ...depositQr.map((x) => ({ kind: 'deposit_qr', title: `Xác nhận cọc QR đơn #${x.code}`, detail: `${x.customer_name ?? ''} · ${n(x.amount).toLocaleString('vi-VN')}₫ — kiểm tra ngân hàng`, at: iso(n(x.created_at)) })),
    ...appOrders.map((x) => ({ kind: 'app_order', title: `Xác nhận đơn ${x.source} #${x.app_code ?? x.code}`, detail: `${n(x.total).toLocaleString('vi-VN')}₫ — đối chiếu với app`, at: iso(n(x.created_at)) })),
    ...(!lastAt || now() - lastAt > 7 * 86_400_000 ? [{ kind: 'mystery', title: 'Mua thử bí mật', detail: 'Nhắc định kỳ: tự mua thử để kiểm tra NV ghi đơn đúng', at: null }] : []),
  ];

  const active = e.situations.filter((x) => x.status === 'active');
  return c.json({
    period: p,
    groups: GROUPS,
    summary: {
      bad: active.filter((x) => x.level === 'bad').length,
      warn: active.filter((x) => x.level === 'warn').length,
      ok: active.filter((x) => x.level === 'ok' || x.level === 'info').length,
      prevention: e.situations.filter((x) => x.status === 'prevention').length,
      not_available: e.situations.filter((x) => x.status === 'not_available').length,
    },
    situations: e.situations.map((x) => ({ ...x, rows: x.rows.slice(0, 200) })),
    alerts: e.alerts,
    notices: e.notices,
    trends: e.trends,
    tasks,
    owner_findings: e.ownerFindings,
  });
});

// Mua thử bí mật: giờ mua (HH:MM) + số tiền → tìm đơn khớp trong ±10 phút.
fraudRoutes.get('/reports/fraud/mystery', requirePerm('report.fraud'), async (c) => {
  const db = c.get('db');
  const storeId = c.get('device').store_id;
  const day = /^\d{4}-\d{2}-\d{2}$/.test(c.req.query('date') ?? '') ? c.req.query('date')! : businessDate(now());
  const time = c.req.query('time') ?? '';
  const amount = Number(c.req.query('amount'));
  if (!/^\d{1,2}:\d{2}$/.test(time) || !Number.isFinite(amount) || amount <= 0) {
    return c.json({ error: { code: 'VALIDATION', message: 'Nhập giờ mua (HH:MM) và số tiền đã trả' } }, 400);
  }
  const [hh, mm] = time.split(':').map(Number) as [number, number];
  const at = Date.parse(`${day}T${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}:00Z`) - 25_200_000;
  const win = 10 * 60_000;
  const rows = await db.all<Record<string, any>>(
    sql`SELECT o.id, o.code, o.total, o.status, o.method, o.created_at, o.staff_id, s.name AS staff_name FROM orders o LEFT JOIN staff s ON s.id = o.staff_id
        WHERE o.store_id = ${storeId} AND o.created_at BETWEEN ${at - win} AND ${at + win} ORDER BY abs(o.created_at - ${at})`,
  );
  const matches = rows.filter((r) => n(r.total) === amount);
  // Ghi lại lần mua thử (để nhắc định kỳ trong "Việc chủ cần làm").
  const me = c.get('session');
  await auditStmt(db, {
    store_id: storeId, type: 'fraud.mystery', at: now(), staff: { id: me.staff_id, name: me.staff_name }, amount,
    reason: `Mua thử ${day} ${time}: ${matches.length ? `khớp #${matches[0]!.code}` : 'không tìm thấy đơn'}`,
  }).run();
  return c.json({
    status: matches.length ? 'ok' : 'not_found',
    message: matches.length ? 'Khớp — NV ghi đơn đúng' : 'Không tìm thấy đơn khớp — NV có thể bán không ghi',
    matches: matches.map((r) => ({ code: r.code, total: r.total, status: r.status, method: r.method, at: iso(n(r.created_at)), staff: r.staff_name })),
    nearby: rows.slice(0, 10).map((r) => ({ code: r.code, total: r.total, status: r.status, at: iso(n(r.created_at)), staff: r.staff_name })),
  });
});
