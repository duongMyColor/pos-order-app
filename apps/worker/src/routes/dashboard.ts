/**
 * KPI Tổng quan dành cho Chủ — ui/management-panel.md "Tổng quan" (KPI bổ sung chỉ Chủ: lãi ròng ước tính,
 * giá vốn %, chi phí ngày, so sánh hôm qua / tuần trước) + fraud-detection.md "Kiểm tra sức khỏe quán".
 * Bổ sung cho EP-52 `/reports/dashboard` (không thay đổi API đó).
 */
import { sql } from 'drizzle-orm';
import { Hono } from 'hono';
import { businessDate } from '@pos/shared';
import type { AppEnv } from '../env';
import { iso, now } from '../lib/http';
import { denyDisplay, requireBase, requireSession } from '../middleware/auth';
import { addDays, computePL, isDay, loadStore, soldIn } from '../services/books-calc';
import { healthCheck } from './fraud';
import { cashDiffLimit } from '../services/store-settings';

export const dashboardRoutes = new Hono<AppEnv>();
dashboardRoutes.use('*', requireSession, denyDisplay);

const n = (v: unknown) => Number(v ?? 0);
const VN = 25_200_000;

dashboardRoutes.get('/reports/owner-kpis', requireBase('owner'), async (c) => {
  const db = c.get('db');
  const storeId = c.get('device').store_id;
  const t = now();
  const today = businessDate(t);
  const day = isDay(c.req.query('date')) && c.req.query('date')! <= today ? c.req.query('date')! : today;
  const yesterday = addDays(day, -1);
  const lastWeek = addDays(day, -7);
  const st = await loadStore(db, storeId);
  const cashLimit = await cashDiffLimit(db, storeId);
  const dayStart = Date.parse(`${day}T00:00:00Z`) - VN;
  const dayEnd = dayStart + 86_400_000;

  const [plToday, plYesterday, plLastWeek, channels, sources, pays, hours, top, approvals, tables, preorders, shifts, counts, prods, health] = await Promise.all([
    computePL(db, st, day, day),
    computePL(db, st, yesterday, yesterday),
    computePL(db, st, lastWeek, lastWeek),
    db.all<{ channel: string; n: number; total: number }>(sql`SELECT o.channel AS channel, count(*) AS n, sum(o.total) AS total FROM orders o WHERE ${soldIn(storeId, day, day)} GROUP BY 1`),
    db.all<{ source: string; n: number; total: number }>(
      sql`SELECT coalesce(o.source, '') AS source, count(*) AS n, sum(o.total) AS total FROM orders o WHERE ${soldIn(storeId, day, day)} AND o.type = 'delivery' GROUP BY 1`,
    ),
    db.all<{ method: string; total: number }>(sql`SELECT method, sum(amount) AS total FROM payments WHERE store_id = ${storeId} AND business_date = ${day} GROUP BY 1`),
    db.all<{ h: number; total: number; n: number }>(
      sql`SELECT CAST(strftime('%H', (coalesce(o.closed_at, o.created_at) + ${VN}) / 1000, 'unixepoch') AS INTEGER) AS h, sum(o.total) AS total, count(*) AS n
          FROM orders o WHERE ${soldIn(storeId, day, day)} GROUP BY 1 ORDER BY 1`,
    ),
    db.all<{ name: string; qty: number; revenue: number }>(
      sql`SELECT max(oi.item_name) AS name, sum(oi.qty) AS qty, sum(oi.qty * oi.unit_price) AS revenue FROM order_items oi JOIN orders o ON o.id = oi.order_id
          WHERE ${soldIn(storeId, day, day)} AND oi.status <> 'void' GROUP BY oi.item_id ORDER BY revenue DESC LIMIT 8`,
    ),
    db.all<{ n: number; owner_n: number }>(
      sql`SELECT count(*) AS n, count(CASE WHEN approver_base = 'owner' THEN 1 END) AS owner_n FROM approval_requests WHERE store_id = ${storeId} AND status = 'pending'`,
    ),
    db.all<{ id: string; table_id: string; name: string | null; total: number; created_at: number }>(
      sql`SELECT o.id, o.table_id, t.name, o.total, o.created_at FROM orders o LEFT JOIN tables t ON t.store_id = o.store_id AND t.id = o.table_id
          WHERE o.store_id = ${storeId} AND o.type = 'table' AND o.status = 'new' ORDER BY o.created_at`,
    ),
    db.all<{ code: string; customer_name: string | null; pickup_at: number; status: string; total: number; deposit: number | null }>(
      sql`SELECT code, customer_name, pickup_at, status, total, deposit FROM orders
          WHERE store_id = ${storeId} AND type = 'preorder' AND pickup_at >= ${dayStart} AND pickup_at < ${dayEnd} ORDER BY pickup_at`,
    ),
    db.all<Record<string, any>>(
      sql`SELECT sh.*, s.name AS cashier_name FROM shifts sh LEFT JOIN staff s ON s.id = sh.cashier_id
          WHERE sh.store_id = ${storeId} AND (sh.business_date = ${day} OR sh.closed_at IS NULL OR (sh.received = 0 AND coalesce(sh.hand_over, 0) > 0 AND sh.business_date >= ${addDays(day, -7)}))
          ORDER BY sh.opened_at`,
    ),
    db.all<{ product_id: string; variance: number; variance_pct: number; in_qty: number; discard_qty: number }>(
      sql`SELECT product_id, variance, variance_pct, in_qty, discard_qty FROM stock_counts WHERE store_id = ${storeId} AND business_date = ${day}`,
    ),
    db.all<{ id: string; name: string; qty: number; sold: number; discard: number; meal: number }>(sql`SELECT id, name, qty, sold, discard, meal FROM finished_products WHERE store_id = ${storeId}`),
    healthCheck(db, storeId, day, day),
  ]);

  const by = Object.fromEntries(pays.map((p) => [p.method, n(p.total)]));
  const cash = (by.cash ?? 0) + (by.cod ?? 0);
  const bank = (by.qr ?? 0) + (by.mix ?? 0);
  const pct = (a: number, b: number) => (b === 0 ? null : Math.round(((a - b) * 1000) / Math.abs(b)));
  const dayCost = (p: typeof plToday) => p.cogs + p.opex_total + p.app_fee;
  const prodName = new Map(prods.map((p) => [p.id, p.name]));
  const shrinkIn = counts.reduce((a, x) => a + n(x.in_qty), 0);

  return c.json({
    date: day,
    revenue: plToday.revenue,
    orders: plToday.orders,
    channels: Object.fromEntries(channels.map((x) => [x.channel, { orders: n(x.n), revenue: n(x.total) }])),
    delivery_sources: sources.map((x) => ({ source: x.source, orders: n(x.n), revenue: n(x.total) })),
    funds: { cash, bank, app: by.app ?? 0 },
    hourly: Array.from({ length: 24 }, (_, h) => ({ h, revenue: n(hours.find((x) => n(x.h) === h)?.total), orders: n(hours.find((x) => n(x.h) === h)?.n) })),
    top_items: top.map((x) => ({ name: x.name, qty: n(x.qty), revenue: n(x.revenue) })),
    approvals: { pending: n(approvals[0]?.n), owner: n(approvals[0]?.owner_n) },
    open_tables: tables.map((x) => ({ id: x.id, table: x.name ?? x.table_id, total: n(x.total), minutes: Math.round((t - n(x.created_at)) / 60_000) })),
    preorders: preorders.map((x) => ({ code: x.code, name: x.customer_name, pickup_at: iso(n(x.pickup_at)), status: x.status, total: n(x.total), deposit: n(x.deposit) })),
    cash_diff_limit: cashLimit,
    shifts: shifts.map((x) => ({
      id: x.id,
      name: x.name,
      day: x.business_date,
      cashier: x.cashier_name,
      open: x.closed_at == null,
      diff: x.diff,
      hand_over: x.hand_over,
      received: Boolean(x.received),
      alert: x.diff != null && Math.abs(n(x.diff)) > cashLimit ? 'cash_diff' : x.closed_at != null && n(x.hand_over) > 0 && !x.received ? 'not_received' : null,
    })),
    shrink: {
      closed: counts.length > 0,
      pct: shrinkIn > 0 ? Math.round((counts.reduce((a, x) => a + n(x.variance), 0) * 1000) / shrinkIn) : null,
      rows: counts.map((x) => ({ product: prodName.get(x.product_id) ?? x.product_id, variance_g: n(x.variance), pct: n(x.variance_pct), discard_g: n(x.discard_qty) })),
    },
    profit: {
      net_est: plToday.profit_after_tax,
      gross: plToday.gross,
      cogs_pct: plToday.net_revenue > 0 ? Math.round((plToday.cogs * 1000) / plToday.net_revenue) : null,
      day_cost: dayCost(plToday),
      vs_yesterday: { revenue: pct(plToday.revenue, plYesterday.revenue), profit: pct(plToday.profit_after_tax, plYesterday.profit_after_tax), prev_revenue: plYesterday.revenue },
      vs_last_week: { revenue: pct(plToday.revenue, plLastWeek.revenue), profit: pct(plToday.profit_after_tax, plLastWeek.profit_after_tax), prev_revenue: plLastWeek.revenue },
      estimated: plToday.estimated,
      // Thẻ "Lãi lỗ hôm nay" (management-panel.md v0.2 › Tổng quan Chủ, CMP-M-24).
      pl: {
        revenue: plToday.revenue,
        app_fee: plToday.app_fee,
        other_income: plToday.other_income + plToday.adj_in,
        net_revenue: plToday.net_revenue,
        cogs_meat: plToday.cogs_meat,
        cogs_ingredients: plToday.cogs_ingredients,
        cogs_waste: plToday.cogs_waste,
        opex_vanhanh: plToday.opex.vanhanh + plToday.opex.khac + plToday.opex.fund_diff + plToday.opex.adj_out,
        fixed: plToday.opex.luong + plToday.opex.matbang + plToday.opex.diennuoc + plToday.opex.depreciation,
        tax: plToday.tax,
        profit_after_tax: plToday.profit_after_tax,
      },
    },
    health,
  });
});

