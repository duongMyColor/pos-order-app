/**
 * EP-53 `GET /reports/books/*` và EP-54 `POST /books/lock` — features/bookkeeping.md, procedures/owner.md,
 * features/shift-cashier.md "Chốt ngày". Sổ sách chỉ Chủ xem (bookkeeping.md "Tổng quan").
 * Riêng "Chốt ngày" (checklist + khóa ngày): Quản lý / Chủ (shift-cashier.md "Ai: Quản lý / Chủ").
 */
import { and, eq, isNull, sql } from 'drizzle-orm';
import { Hono, type Context } from 'hono';
import { businessDate, ErrorCode, uuidv7 } from '@pos/shared';
import { z } from 'zod';
import type { AppEnv } from '../env';
import { schema } from '../db/client';
import { body, err, iso, now } from '../lib/http';
import { denyDisplay, permLevel, requireBase, requireSession } from '../middleware/auth';
import { idempotent } from '../middleware/idempotency';
import { AuditType, auditStmt } from '../services/audit';
import { assertBookOpen } from '../services/books-lock';
import {
  addDays,
  appReceivables,
  computePL,
  dailyGross,
  fundBalances,
  isDay,
  isMonth,
  listLines,
  loadStore,
  lockState,
  monthEnd,
  monthStart,
  prevMonth,
  previousPeriod,
  REVDAY,
  resolvePeriod,
  soldIn,
  spanDays,
  type BookLine,
  type PL,
  type StoreBooks,
} from '../services/books-calc';

const s = schema;
export const bookRoutes = new Hono<AppEnv>();
bookRoutes.use('*', requireSession, denyDisplay);
const owner = requireBase('owner');

const today = () => businessDate(now());
const ctx = (c: Context<AppEnv>) => ({ db: c.get('db'), storeId: c.get('device').store_id, me: c.get('session') });
const who = (c: Context<AppEnv>) => ({ id: c.get('session').staff_id, name: c.get('session').staff_name });

/** Tên 23 nhóm bút toán (BK_G). */
export const GROUP_LABEL: Record<string, string> = {
  ban: 'Bán hàng',
  thukhac: 'Thu khác',
  coc: 'Tiền cọc',
  appve: 'App trả tiền về',
  von: 'Góp vốn',
  phiapp: 'Phí app Grab/Shopee',
  hoantien: 'Hoàn tiền khách',
  giamgia: 'Giảm giá KM + điểm',
  nguyenlieu: 'Nguyên liệu, thịt, hàng hóa',
  vanhanh: 'Vận hành (than, gas, đá…)',
  luong: 'Lương nhân viên',
  matbang: 'Thuê mặt bằng',
  diennuoc: 'Điện, nước, internet',
  khac: 'Chi khác',
  thue: 'Nộp thuế',
  trano: 'Trả nợ NCC',
  rutvon: 'Rút vốn',
  taisan: 'Mua tài sản',
  thanhlytaisan: 'Thanh lý tài sản',
  chuyenquy: 'Chuyển quỹ',
  chenhquy: 'Chênh lệch quỹ khi chốt ca',
  boithuong: 'NV bồi thường',
  dieuchinh: 'Điều chỉnh',
};
/** Form thêm khoản (bookkeeping.md mục 2). `boithuong` là thu (shift-cashier.md "NV bồi thường"). */
const MANUAL_IN = ['thukhac', 'von', 'appve', 'boithuong', 'thanhlytaisan'] as const;
const MANUAL_OUT = ['luong', 'matbang', 'diennuoc', 'khac', 'vanhanh', 'thue', 'rutvon', 'thanhlytaisan'] as const;
const PERIOD_GROUPS = ['luong', 'matbang', 'diennuoc'];
const FUND_LABEL: Record<string, string> = { cash: 'Tiền mặt', bank: 'Ngân hàng', app: 'Trên app', none: 'Không ảnh hưởng quỹ' };

async function staffNames(c: Context<AppEnv>) {
  const rows = await c.get('db').select({ id: s.staff.id, name: s.staff.name }).from(s.staff).where(eq(s.staff.store_id, c.get('device').store_id)).all();
  return new Map(rows.map((r) => [r.id, r.name]));
}

const periodOf = (c: Context<AppEnv>) => resolvePeriod({ period: c.req.query('period'), from: c.req.query('from'), to: c.req.query('to') }, today());

/** % thay đổi so với kỳ trước, phần nghìn (null nếu kỳ trước = 0). */
const pct = (cur: number, prev: number) => (prev === 0 ? null : Math.round(((cur - prev) * 1000) / Math.abs(prev)));

/** Phần nghìn → "4,5%". */
const pctLabel = (permille: number) => `${(permille / 10).toLocaleString('vi-VN', { maximumFractionDigits: 1 })}%`;

function plRows(cur: PL, prev: PL, taxRate: number) {
  const rows: Array<{ key: string; label: string; value: number; prev: number; pct: number | null; kind: 'line' | 'total' | 'minus'; note?: string }> = [];
  const add = (key: string, label: string, v: (p: PL) => number, kind: 'line' | 'total' | 'minus' = 'line', note?: string) =>
    rows.push({ key, label, value: v(cur), prev: v(prev), pct: pct(v(cur), v(prev)), kind, note });
  // Ghi chú ngắn cạnh dòng chi phí cố định: thực chi / phân bổ (tháng chưa ghi thực chi thì máy tạm phân bổ theo ngày).
  const est = (k: string) => [cur.actual.includes(k) ? 'thực chi' : '', cur.estimated.includes(k) ? 'phân bổ' : ''].filter(Boolean).join(' + ') || undefined;
  add('revenue', 'Doanh thu bán hàng', (p) => p.revenue);
  add('giamgia', 'Giảm giá KM + điểm', (p) => p.giamgia, 'minus');
  add('hoantien', 'Hoàn tiền khách', (p) => p.hoantien, 'minus');
  add('app_fee', 'Phí app Grab, Shopee', (p) => p.app_fee, 'minus');
  add('other_income', 'Thu khác', (p) => p.other_income);
  add('adj_in', 'Điều chỉnh (thu)', (p) => p.adj_in);
  add('net_revenue', 'Doanh thu thuần', (p) => p.net_revenue, 'total');
  add('cogs', 'Giá vốn (tiền hàng đã bán)', (p) => p.cogs, 'minus');
  add('gross', 'Lãi gộp', (p) => p.gross, 'total');
  add('vanhanh', 'Vận hành (than, gas, đá…)', (p) => p.opex.vanhanh, 'minus');
  add('luong', 'Lương nhân viên', (p) => p.opex.luong, 'minus', est('luong'));
  add('matbang', 'Thuê mặt bằng', (p) => p.opex.matbang, 'minus', est('matbang'));
  add('diennuoc', 'Điện, nước, internet', (p) => p.opex.diennuoc, 'minus', est('diennuoc'));
  add('khac', 'Chi khác', (p) => p.opex.khac, 'minus', est('khac'));
  add('depreciation', 'Khấu hao tài sản', (p) => p.opex.depreciation, 'minus', 'từ Thiết lập › Tài sản');
  add('fund_diff', 'Thừa/thiếu quỹ khi chốt ca', (p) => p.opex.fund_diff, 'minus');
  add('adj_out', 'Điều chỉnh (chi)', (p) => p.opex.adj_out, 'minus');
  add('profit_before_tax', 'Lãi trước thuế', (p) => p.profit_before_tax, 'total');
  add('tax', cur.exempt ? 'Thuế ước tính (Miễn thuế — DT < 1 tỷ)' : `Thuế ước tính ${pctLabel(taxRate)}`, (p) => p.tax, 'minus');
  add('profit_after_tax', 'Lãi sau thuế', (p) => p.profit_after_tax, 'total');
  return rows;
}

// ================================================================ Tổng quan nhanh + thiết lập lần đầu
bookRoutes.get('/reports/books/summary', owner, async (c) => {
  const { db, storeId } = ctx(c);
  const st = await loadStore(db, storeId);
  const d = today();
  const [pl, bal, app, rawDebt, ingDebt, checks, assetsN, assetsOk] = await Promise.all([
    computePL(db, st, monthStart(d.slice(0, 7)), d),
    fundBalances(db, st, d),
    appReceivables(db, st),
    db.all<{ n: number; total: number }>(sql`SELECT count(*) AS n, coalesce(sum(amount), 0) AS total FROM raw_buys WHERE store_id = ${storeId} AND payment = 'debt' AND paid = 0 AND void = 0`),
    db.all<{ n: number; total: number }>(
      sql`SELECT count(DISTINCT batch_id) AS n, coalesce(sum(total), 0) AS total FROM ingredient_purchases WHERE store_id = ${storeId} AND payment = 'debt' AND paid = 0 AND void = 0`,
    ),
    db.all<{ fund: string }>(sql`SELECT DISTINCT fund FROM fund_checks WHERE store_id = ${storeId} AND day = ${d}`),
    db.all<{ n: number }>(sql`SELECT count(*) AS n FROM assets WHERE store_id = ${storeId}`),
    // "✓ Danh sách đã đủ" (tab Tài sản) — ghi nhật ký 1 lần, đọc lại từ nhật ký (không thêm cột).
    db.all<{ n: number }>(sql`SELECT count(*) AS n FROM audit_log WHERE store_id = ${storeId} AND type = ${AuditType.BOOK_EDIT} AND data LIKE '%"action":"assets_ok"%'`),
  ]);
  const funds = new Set(checks.map((x) => x.fund));
  const fixedSet = st.fixed.rent + st.fixed.salary + st.fixed.util + st.fixed.other > 0;
  return c.json({
    profit_after_tax_month: pl.profit_after_tax,
    revenue_month: pl.revenue,
    cash_on_hand: { cash: bal.cash, bank: bal.bank, total: bal.cash + bal.bank },
    debts: { count: Number(rawDebt[0]?.n ?? 0) + Number(ingDebt[0]?.n ?? 0), total: Number(rawDebt[0]?.total ?? 0) + Number(ingDebt[0]?.total ?? 0) },
    app_owes: app.reduce((a, x) => a + Math.max(0, x.outstanding), 0),
    fund_check_tonight: { cash: funds.has('cash'), bank: funds.has('bank'), done: funds.has('cash') && funds.has('bank') },
    setup: {
      opening: st.opening_cash != null || st.opening_bank != null,
      fixed_cost: fixedSet,
      tax: st.tax_vat + st.tax_pit > 0,
      assets: Number(assetsN[0]?.n ?? 0) > 0 || Number(assetsOk[0]?.n ?? 0) > 0,
    },
  });
});

// ================================================================ 1. Kết quả kinh doanh
bookRoutes.get('/reports/books/pl', owner, async (c) => {
  const { db, storeId } = ctx(c);
  const st = await loadStore(db, storeId);
  const p = periodOf(c);
  const pp = previousPeriod(p);
  const [cur, prev, byDay, payDay, items, itemMeat, prods, countsDay, rawDay, lk, gDay] = await Promise.all([
    computePL(db, st, p.from, p.to),
    computePL(db, st, pp.from, pp.to),
    db.all<{ day: string; n: number; total: number }>(
      sql`SELECT ${sql.raw(`(CASE WHEN o.type = 'preorder' AND o.closed_at IS NOT NULL THEN date((o.closed_at + 25200000) / 1000, 'unixepoch') ELSE o.business_date END)`)} AS day,
          count(*) AS n, sum(o.total) AS total FROM orders o WHERE ${soldIn(storeId, p.from, p.to)} GROUP BY 1`,
    ),
    db.all<{ day: string; method: string; total: number }>(
      sql`SELECT business_date AS day, method, sum(amount) AS total FROM payments WHERE store_id = ${storeId} AND business_date BETWEEN ${p.from} AND ${p.to} GROUP BY 1, 2`,
    ),
    db.all<{ item_id: string; name: string; qty: number; rev: number }>(
      sql`SELECT oi.item_id AS item_id, max(oi.item_name) AS name, sum(oi.qty) AS qty, sum(oi.qty * oi.unit_price) AS rev
          FROM order_items oi JOIN orders o ON o.id = oi.order_id WHERE ${soldIn(storeId, p.from, p.to)} AND oi.status <> 'void' GROUP BY oi.item_id`,
    ),
    db.all<{ item_id: string; pid: string; grams: number }>(
      sql`SELECT oi.item_id AS item_id, us.product_id AS pid, sum(oi.qty * us.grams) AS grams
          FROM order_items oi JOIN orders o ON o.id = oi.order_id JOIN unit_stock us ON us.store_id = oi.store_id AND us.unit_id = oi.unit_id
          WHERE ${soldIn(storeId, p.from, p.to)} AND oi.status <> 'void' GROUP BY 1, 2`,
    ),
    db.select({ id: s.finishedProducts.id, cost: s.finishedProducts.cost, per_con: s.finishedProducts.per_con, name: s.finishedProducts.name }).from(s.finishedProducts).where(eq(s.finishedProducts.store_id, storeId)).all(),
    db.all<{ day: string; shrink: number; inq: number }>(
      sql`SELECT business_date AS day, sum(variance) AS shrink, sum(in_qty) AS inq FROM stock_counts WHERE store_id = ${storeId} AND business_date BETWEEN ${p.from} AND ${p.to} GROUP BY 1`,
    ),
    db.all<{ day: string; missing: number }>(
      sql`SELECT business_date AS day, sum(CASE WHEN counted < expected THEN expected - counted ELSE 0 END) AS missing FROM raw_counts
          WHERE store_id = ${storeId} AND business_date BETWEEN ${p.from} AND ${p.to} GROUP BY 1`,
    ),
    lockState(db, st),
    dailyGross(db, st, p.from, p.to),
  ]);

  // Lãi gộp theo món: giá vốn = gram thịt trừ kho khi bán × giá vốn/kg của thành phẩm.
  // Món không trừ kho thịt (cơm thêm, rau, đồ uống…) chưa có giá vốn riêng trong dữ liệu → cost = null (hiện "—").
  const cost = new Map(prods.map((x) => [x.id, x.cost]));
  // Thành phẩm chưa có giá vốn/kg (cost = 0) → giá vốn món chưa biết, không coi là 0 (tránh "lãi 100%").
  const itemCost = new Map<string, number | null>();
  for (const r of itemMeat) {
    const k = cost.get(r.pid) ?? 0;
    const prev = itemCost.has(r.item_id) ? itemCost.get(r.item_id)! : 0;
    itemCost.set(r.item_id, prev == null || !k ? null : prev + Math.round((Number(r.grams) * k) / 1000));
  }
  const itemRows = items.map((i) => {
    const cst = itemCost.get(i.item_id) ?? null;
    const rev = Number(i.rev);
    const gross = cst == null ? null : rev - cst;
    return { item_id: i.item_id, name: i.name, qty: Number(i.qty), revenue: rev, cost: cst, gross, margin: gross == null || !rev ? null : Math.round((gross * 1000) / rev) };
  });
  const totalItemGross = itemRows.reduce((a, x) => a + Math.max(0, x.gross ?? 0), 0);
  itemRows.sort((a, b) => (a.gross == null) !== (b.gross == null) ? (a.gross == null ? 1 : -1) : (b.gross ?? 0) - (a.gross ?? 0) || b.revenue - a.revenue);

  // Theo ngày: chỉ những ngày có bán / có chốt kho / đã khóa sổ (ngày trống không liệt kê).
  const days: Array<Record<string, unknown>> = [];
  const nDays = Math.min(spanDays(p.from, p.to), 62);
  for (let i = 0; i < nDays; i++) {
    const d = addDays(p.to, -i);
    if (d < p.from) break;
    const o = byDay.find((x) => x.day === d);
    const pm = (m: string[]) => payDay.filter((x) => x.day === d && m.includes(x.method)).reduce((a, x) => a + Number(x.total), 0);
    const ct = countsDay.find((x) => x.day === d);
    const rw = rawDay.find((x) => x.day === d);
    const gd = gDay.get(d);
    if (!o && !ct && !rw && !gd?.cogs && !lk.isLocked(d)) continue;
    days.push({
      day: d,
      revenue: Number(o?.total ?? 0),
      orders: Number(o?.n ?? 0),
      cash: pm(['cash', 'cod']),
      qr: pm(['qr', 'mix']),
      app: pm(['app']),
      cogs: gd?.cogs ?? 0,
      gross: gd?.gross ?? 0,
      shrink_g: ct ? Number(ct.shrink) : null,
      shrink_pct: ct && Number(ct.inq) > 0 ? Math.round((Number(ct.shrink) * 1000) / Number(ct.inq)) : null,
      raw_missing: Number(rw?.missing ?? 0),
      locked: lk.isLocked(d),
    });
  }

  // Điểm hòa vốn: (cố định/30 + khấu hao/30 + vận hành TB/ngày) ÷ tỷ lệ lãi gộp.
  const fixedMonth = st.fixed.rent + st.fixed.salary + st.fixed.util + st.fixed.other;
  const depMonth = cur.days ? (cur.opex.depreciation / cur.days) * 30 : 0;
  const daily = fixedMonth / 30 + depMonth / 30 + (cur.days ? cur.opex.vanhanh / cur.days : 0);
  const ratio = cur.net_revenue > 0 ? cur.gross / cur.net_revenue : 0;
  const breakeven = ratio > 0 ? Math.round(daily / ratio) : null;
  // ≈ Y con vịt: doanh thu bình quân 1 con của thành phẩm có per_con (vịt) trong kỳ.
  const duck = prods.find((x) => x.per_con && /vịt/i.test(x.name)) ?? prods.find((x) => x.per_con);
  const duckSold = duck ? cur.meat_by_product.find((x) => x.product_id === duck.id)?.sold_g ?? 0 : 0;
  const duckRev = duck ? itemRows.filter((r) => (itemMeat.some((m) => m.item_id === r.item_id && m.pid === duck.id))).reduce((a, r) => a + r.revenue, 0) : 0;
  const revPerCon = duck?.per_con && duckSold > 0 ? (duckRev / duckSold) * duck.per_con : 0;

  // Kiểm tra chéo giá vốn: theo tiền mua vs máy tính theo món bán (≤3% khớp, 3–6% cần xem, >6% có vấn đề).
  const byPurchase = cur.purchases.raw + cur.purchases.meat_expense + cur.purchases.ingredients;
  const crossDiff = cur.cogs ? Math.round((Math.abs(byPurchase - cur.cogs) * 1000) / cur.cogs) : null;

  return c.json({
    period: p,
    prev_period: pp,
    rows: plRows(cur, prev, st.tax_vat + st.tax_pit),
    pl: cur,
    breakeven: breakeven == null ? null : { per_day: breakeven, ducks: revPerCon > 0 ? Math.ceil(breakeven / revPerCon) : null, gross_ratio: Math.round(ratio * 1000) },
    channels: cur.channels,
    cogs_breakdown: cur.cogs_breakdown,
    tax_rate: st.tax_vat + st.tax_pit,
    cost_check: {
      by_purchase: byPurchase,
      by_sales: cur.cogs,
      diff_permille: crossDiff,
      status: crossDiff == null ? 'na' : crossDiff <= 30 ? 'ok' : crossDiff <= 60 ? 'warn' : 'bad',
      note: 'Theo tiền mua chưa trừ chênh lệch tồn đầu/tồn cuối (chưa lưu giá trị tồn theo ngày)',
    },
    items: itemRows.slice(0, 30).map((r) => ({ ...r, share: r.gross == null || !totalItemGross ? null : Math.round((Math.max(0, r.gross) * 1000) / totalItemGross) })),
    days,
  });
});

// ================================================================ 1b. Food cost % + Báo cáo chi NVL + Tổng hợp NCC
bookRoutes.get('/reports/books/food-cost', owner, async (c) => {
  const { db, storeId } = ctx(c);
  const st = await loadStore(db, storeId);
  const p = periodOf(c);
  const pp = previousPeriod(p);
  const threshold = await db.all<{ v: number }>(sql`SELECT food_cost_threshold AS v FROM stores WHERE id = ${storeId}`);
  const thresholdPm = Number(threshold[0]?.v ?? 400);
  const [cur, prev] = await Promise.all([computePL(db, st, p.from, p.to), computePL(db, st, pp.from, pp.to)]);
  const pctCur = cur.net_revenue > 0 ? Math.round((cur.cogs * 1000) / cur.net_revenue) : 0;
  const pctPrev = prev.net_revenue > 0 ? Math.round((prev.cogs * 1000) / prev.net_revenue) : 0;
  const status = pctCur <= thresholdPm ? 'good' : pctCur <= thresholdPm + 100 ? 'warn' : 'bad';
  return c.json({
    period: p,
    cogs: cur.cogs,
    net_revenue: cur.net_revenue,
    food_cost_permille: pctCur,
    prev_permille: pctPrev,
    threshold_permille: thresholdPm,
    status,
    label: status === 'good' ? 'Tốt' : status === 'warn' ? 'Cần xem lại' : 'Vượt ngưỡng!',
  });
});

bookRoutes.get('/reports/books/daily-nvl', owner, async (c) => {
  const { db, storeId } = ctx(c);
  const st = await loadStore(db, storeId);
  const p = periodOf(c);
  const pp = previousPeriod(p);
  const [rawByDay, ingByDay, opexByDay, revByDay, prevRaw, prevIng, prevOpex, prevRev] = await Promise.all([
    db.all<{ day: string; total: number }>(sql`SELECT business_date AS day, coalesce(sum(amount), 0) AS total FROM raw_buys WHERE store_id = ${storeId} AND business_date BETWEEN ${p.from} AND ${p.to} AND void = 0 GROUP BY 1`),
    db.all<{ day: string; total: number }>(sql`SELECT business_date AS day, coalesce(sum(total), 0) AS total FROM ingredient_purchases WHERE store_id = ${storeId} AND business_date BETWEEN ${p.from} AND ${p.to} AND void = 0 GROUP BY 1`),
    db.all<{ day: string; total: number }>(sql`SELECT business_date AS day, coalesce(sum(amount), 0) AS total FROM expenses WHERE store_id = ${storeId} AND business_date BETWEEN ${p.from} AND ${p.to} AND status IN ('done', 'approved') AND voided_at IS NULL AND category IN ('than', 'da') GROUP BY 1`),
    db.all<{ day: string; total: number }>(sql`SELECT ${REVDAY} AS day, coalesce(sum(o.total), 0) AS total FROM orders o WHERE ${soldIn(storeId, p.from, p.to)} GROUP BY 1`),
    db.all<{ total: number }>(sql`SELECT coalesce(sum(amount), 0) AS total FROM raw_buys WHERE store_id = ${storeId} AND business_date BETWEEN ${pp.from} AND ${pp.to} AND void = 0`),
    db.all<{ total: number }>(sql`SELECT coalesce(sum(total), 0) AS total FROM ingredient_purchases WHERE store_id = ${storeId} AND business_date BETWEEN ${pp.from} AND ${pp.to} AND void = 0`),
    db.all<{ total: number }>(sql`SELECT coalesce(sum(amount), 0) AS total FROM expenses WHERE store_id = ${storeId} AND business_date BETWEEN ${pp.from} AND ${pp.to} AND status IN ('done', 'approved') AND voided_at IS NULL AND category IN ('than', 'da')`),
    db.all<{ total: number }>(sql`SELECT coalesce(sum(o.total), 0) AS total FROM orders o WHERE ${soldIn(storeId, pp.from, pp.to)}`),
  ]);
  const allDays = new Set([...rawByDay.map((r) => r.day), ...ingByDay.map((r) => r.day), ...opexByDay.map((r) => r.day), ...revByDay.map((r) => r.day)]);
  const rows = [...allDays].sort().map((day) => {
    const raw = Number(rawByDay.find((r) => r.day === day)?.total ?? 0);
    const ing = Number(ingByDay.find((r) => r.day === day)?.total ?? 0);
    const opex = Number(opexByDay.find((r) => r.day === day)?.total ?? 0);
    const totalNvl = raw + ing + opex;
    const rev = Number(revByDay.find((r) => r.day === day)?.total ?? 0);
    return { day, raw, ingredients: ing, operations: opex, total_nvl: totalNvl, revenue: rev, nvl_pct: rev > 0 ? Math.round((totalNvl * 1000) / rev) : 0 };
  });
  const totalNvl = rows.reduce((a, r) => a + r.total_nvl, 0);
  const totalRev = rows.reduce((a, r) => a + r.revenue, 0);
  const prevTotal = Number(prevRaw[0]?.total ?? 0) + Number(prevIng[0]?.total ?? 0) + Number(prevOpex[0]?.total ?? 0);
  return c.json({
    period: p, rows, total_nvl: totalNvl, total_revenue: totalRev,
    avg_nvl: rows.length ? Math.round(totalNvl / rows.length) : 0,
    nvl_pct: totalRev > 0 ? Math.round((totalNvl * 1000) / totalRev) : 0,
    prev_total: prevTotal, prev_revenue: Number(prevRev[0]?.total ?? 0),
    prev_nvl_pct: Number(prevRev[0]?.total ?? 0) > 0 ? Math.round((prevTotal * 1000) / Number(prevRev[0]?.total ?? 0)) : 0,
  });
});

bookRoutes.get('/reports/books/suppliers', owner, async (c) => {
  const { db, storeId } = ctx(c);
  const st = await loadStore(db, storeId);
  const p = periodOf(c);
  const pp = previousPeriod(p);
  const [rawRows, ingRows, prevRawRows, prevIngRows] = await Promise.all([
    db.all<{ supplier: string; count: number; total: number }>(sql`SELECT supplier, count(*) AS count, coalesce(sum(amount), 0) AS total FROM raw_buys WHERE store_id = ${storeId} AND business_date BETWEEN ${p.from} AND ${p.to} AND void = 0 GROUP BY supplier`),
    db.all<{ supplier: string; count: number; total: number }>(sql`SELECT supplier, count(DISTINCT batch_id) AS count, coalesce(sum(total), 0) AS total FROM ingredient_purchases WHERE store_id = ${storeId} AND business_date BETWEEN ${p.from} AND ${p.to} AND void = 0 GROUP BY supplier`),
    db.all<{ supplier: string; total: number }>(sql`SELECT supplier, coalesce(sum(amount), 0) AS total FROM raw_buys WHERE store_id = ${storeId} AND business_date BETWEEN ${pp.from} AND ${pp.to} AND void = 0 GROUP BY supplier`),
    db.all<{ supplier: string; total: number }>(sql`SELECT supplier, coalesce(sum(total), 0) AS total FROM ingredient_purchases WHERE store_id = ${storeId} AND business_date BETWEEN ${pp.from} AND ${pp.to} AND void = 0 GROUP BY supplier`),
  ]);
  const suppliers = new Map<string, { count: number; total: number }>();
  for (const r of rawRows) { const v = suppliers.get(r.supplier) ?? { count: 0, total: 0 }; v.count += Number(r.count); v.total += Number(r.total); suppliers.set(r.supplier, v); }
  for (const r of ingRows) { const v = suppliers.get(r.supplier) ?? { count: 0, total: 0 }; v.count += Number(r.count); v.total += Number(r.total); suppliers.set(r.supplier, v); }
  const prevMap = new Map<string, number>();
  for (const r of prevRawRows) prevMap.set(r.supplier, (prevMap.get(r.supplier) ?? 0) + Number(r.total));
  for (const r of prevIngRows) prevMap.set(r.supplier, (prevMap.get(r.supplier) ?? 0) + Number(r.total));
  const grandTotal = [...suppliers.values()].reduce((a, v) => a + v.total, 0);
  const rows = [...suppliers.entries()]
    .map(([supplier, v]) => {
      const prevTotal = prevMap.get(supplier) ?? 0;
      return { supplier, count: v.count, total: v.total, avg_per: v.count > 0 ? Math.round(v.total / v.count) : 0, share: grandTotal > 0 ? Math.round((v.total * 1000) / grandTotal) : 0, prev_total: prevTotal, change_pct: prevTotal > 0 ? Math.round(((v.total - prevTotal) * 1000) / prevTotal) : null };
    })
    .sort((a, b) => b.total - a.total);
  return c.json({ period: p, rows, grand_total: grandTotal });
});

// ================================================================ 2. Sổ thu chi
bookRoutes.get('/reports/books/ledger', owner, async (c) => {
  const { db, storeId } = ctx(c);
  const st = await loadStore(db, storeId);
  const p = periodOf(c);
  const [lines, names, lk, comps] = await Promise.all([
    listLines(db, st, p.from, p.to),
    staffNames(c),
    lockState(db, st),
    db.all<{ ref_id: string }>(sql`SELECT DISTINCT ref_id FROM book_entries WHERE store_id = ${storeId} AND ref_type = 'shift_comp' AND deleted = 0`),
  ]);
  const compSet = new Set(comps.map((x) => x.ref_id));
  // `group` có thể nhiều nhóm, cách nhau dấu phẩy (VD "chenhquy,boithuong" cho dòng Thừa/thiếu quỹ).
  const groups = (c.req.query('group') ?? '').split(',').filter(Boolean);
  const kind = c.req.query('kind') ?? 'all';
  const q = (c.req.query('q') ?? '').trim().toLowerCase();
  const filtered = lines.filter(
    (l) =>
      (!groups.length || groups.includes(l.grp)) &&
      (kind === 'all' || (kind === 'auto' ? l.src === 'auto' || l.src === 'auto_saved' : l.src === 'manual' || l.src === 'adj' || l.src === 'transfer')) &&
      (!q || l.descr.toLowerCase().includes(q) || (l.doc ?? '').toLowerCase().includes(q)),
  );
  const live = filtered.filter((l) => !l.deleted);
  const tin = live.filter((l) => l.dir === 'in' && l.fund !== 'none').reduce((a, l) => a + l.amount, 0);
  const tout = live.filter((l) => l.dir === 'out' && l.fund !== 'none').reduce((a, l) => a + l.amount, 0);
  return c.json({
    period: p,
    totals: { count: live.length, in: tin, out: tout, net: tin - tout },
    items: (() => {
      const refs = assignBkRefs(lines);
      return filtered.map((l) => pubLine(l, names, lk.isLocked(l.day), compSet, refs.get(l.id)));
    })(),
    truncated: lines.length >= 3000,
  });
});

/** Sinh số chứng từ: THU/CHI/CQ/DC-YYYYMMDD-NNN. Gán trước khi gọi pubLine. */
function bkRefPrefix(l: BookLine): string {
  if (l.grp === 'chuyenquy') return 'CQ';
  if (l.grp === 'dieuchinh' || l.src === 'adj') return 'DC';
  return l.dir === 'in' ? 'THU' : 'CHI';
}
function assignBkRefs(lines: BookLine[]): Map<string, string> {
  const refs = new Map<string, string>();
  const counters = new Map<string, number>();
  const sorted = [...lines].sort((a, b) => a.day === b.day ? Number(a.at) - Number(b.at) : a.day < b.day ? -1 : 1);
  for (const l of sorted) {
    const prefix = bkRefPrefix(l);
    const dayStr = l.day.replace(/-/g, '');
    const key = `${prefix}-${dayStr}`;
    const n = (counters.get(key) ?? 0) + 1;
    counters.set(key, n);
    refs.set(l.id, `${key}-${String(n).padStart(3, '0')}`);
  }
  return refs;
}

function pubLine(l: BookLine, names: Map<string, string>, locked: boolean, comps?: Set<string>, bkRef?: string) {
  const stored = l.src !== 'auto';
  // Thiếu quỹ khi chốt ca → Chủ bấm "NV bồi thường" (shift-cashier.md "Bồi thường"); mỗi ca chỉ 1 lần.
  const shortShift = l.grp === 'chenhquy' && l.dir === 'out' && l.ref_type === 'shift' && l.ref_id ? l.ref_id : null;
  return {
    id: l.id,
    bk_ref: bkRef ?? null,
    day: l.day,
    at: iso(Number(l.at)),
    group: l.grp,
    group_label: GROUP_LABEL[l.grp] ?? l.grp,
    direction: l.dir,
    fund: l.fund,
    amount: l.amount,
    description: l.descr,
    doc: l.doc,
    source: l.src,
    staff: l.staff_id ? names.get(l.staff_id) ?? '' : '',
    period: l.period,
    pair_id: l.pair_id,
    edited: Boolean(l.edited),
    deleted: Boolean(l.deleted),
    locked,
    // Thao tác: ngày chưa khóa → Sửa/Xóa (dòng nhập tay); chuyển quỹ chỉ Xóa; dòng auto không sửa/xóa.
    can_edit: stored && !locked && !l.deleted && (l.src === 'manual' || l.src === 'adj'),
    can_delete: stored && !locked && !l.deleted && (l.src === 'manual' || l.src === 'adj' || l.src === 'transfer'),
    can_adjust: locked && !l.deleted && stored,
    photo: l.photo ?? null,
    ref_type: l.ref_type,
    /** Dòng thiếu quỹ: id ca để ghi "NV bồi thường"; `compensated` = đã ghi rồi. */
    shift_id: shortShift,
    compensated: shortShift ? Boolean(comps?.has(shortShift)) : false,
  };
}

const EntryBase = z.object({
  day: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  group: z.enum([...MANUAL_IN, ...MANUAL_OUT, 'dieuchinh']),
  /** Chỉ dùng với nhóm `dieuchinh` (cả hai chiều). */
  direction: z.enum(['in', 'out']).optional(),
  fund: z.enum(['cash', 'bank', 'none']),
  amount: z.number().int().min(1).max(10_000_000_000),
  description: z.string().trim().min(1).max(200),
  doc: z.string().trim().max(200).nullable().optional(),
  /** Tháng của chi phí `YYYY-MM` (lương, mặt bằng, điện nước). */
  period: z.string().regex(/^\d{4}-\d{2}$/).nullable().optional(),
  /** `appve`: app nào trả (GrabFood / ShopeeFood). */
  app_source: z.string().max(40).nullable().optional(),
});
/** `comp_shift`: "NV bồi thường" cho dòng thiếu quỹ của ca này (shift-cashier.md "Bồi thường"). */
const EntryCreate = EntryBase.extend({ id: z.string().min(1).max(64), comp_shift: z.string().min(1).max(64).optional() });

function normalizeEntry(e: z.infer<typeof EntryBase>) {
  const direction = e.group === 'dieuchinh' ? e.direction : (MANUAL_IN as readonly string[]).includes(e.group) ? 'in' : 'out';
  if (!direction) throw err.bad('Dòng điều chỉnh: chọn thu hay chi');
  if (e.fund === 'none' && e.group !== 'dieuchinh') throw err.bad('Chọn quỹ: Tiền mặt hoặc Ngân hàng');
  if (e.group === 'appve' && e.fund !== 'bank') throw err.bad('App trả tiền về: ghi vào quỹ Ngân hàng');
  if (e.group === 'appve' && !e.app_source?.trim()) throw err.bad('Chọn app đã trả (GrabFood / ShopeeFood)');
  if (e.day > today()) throw err.rule(ErrorCode.VALIDATION, 'Không ghi ngày tương lai');
  return {
    direction: direction as 'in' | 'out',
    period: PERIOD_GROUPS.includes(e.group) ? e.period ?? null : null,
    ref_type: (e.group === 'appve' ? 'app_settle' : null) as string | null,
    ref_id: (e.group === 'appve' ? e.app_source!.trim() : null) as string | null,
  };
}

bookRoutes.post('/books/entries', owner, idempotent, async (c) => {
  const req = await body(c, EntryCreate);
  const { db, storeId, me } = ctx(c);
  const n = normalizeEntry(req);
  await assertBookOpen(c, req.day);
  if (req.comp_shift) {
    if (req.group !== 'boithuong' || req.fund !== 'cash') throw err.bad('NV bồi thường: nhóm "NV bồi thường", quỹ Tiền mặt');
    const sh = await db.select({ id: s.shifts.id, diff: s.shifts.diff }).from(s.shifts).where(and(eq(s.shifts.id, req.comp_shift), eq(s.shifts.store_id, storeId))).get();
    if (!sh || Number(sh.diff ?? 0) >= 0) throw err.bad('Ca này không thiếu quỹ');
    const dup = await db.all<{ n: number }>(sql`SELECT count(*) AS n FROM book_entries WHERE store_id = ${storeId} AND ref_type = 'shift_comp' AND ref_id = ${req.comp_shift} AND deleted = 0`);
    if (Number(dup[0]?.n ?? 0) > 0) throw err.conflict(ErrorCode.CONFLICT, 'Đã ghi NV bồi thường cho ca này');
    n.ref_type = 'shift_comp';
    n.ref_id = req.comp_shift;
  }
  const t = now();
  await db.batch([
    db.insert(s.bookEntries).values({
      id: req.id,
      store_id: storeId,
      day: req.day,
      group: req.group,
      direction: n.direction,
      fund: req.fund,
      amount: req.amount,
      description: req.description,
      doc: req.doc || null,
      source: req.group === 'dieuchinh' ? 'adj' : 'manual',
      period: n.period,
      ref_type: n.ref_type,
      ref_id: n.ref_id,
      staff_id: me.staff_id,
      created_at: t,
      updated_at: t,
    }),
    auditStmt(db, { store_id: storeId, type: AuditType.BOOK_EDIT, at: t, staff: who(c), amount: req.amount, reason: `Thêm ${GROUP_LABEL[req.group]}: ${req.description}`, data: { action: 'create', id: req.id, day: req.day, group: req.group, fund: req.fund } }),
  ]);
  return c.json({ ok: true, id: req.id }, 201);
});

async function getEntry(c: Context<AppEnv>, id: string) {
  const e = await c.get('db').select().from(s.bookEntries).where(and(eq(s.bookEntries.id, id), eq(s.bookEntries.store_id, c.get('device').store_id))).get();
  if (!e) throw err.notFound('Không tìm thấy dòng sổ (dòng máy ghi không sửa/xóa được)');
  if (e.deleted) throw err.conflict(ErrorCode.CONFLICT, 'Dòng đã xóa');
  return e;
}

const EntryEdit = EntryBase.extend({ reason: z.string().trim().min(1).max(200) });
bookRoutes.post('/books/entries/:id/edit', owner, async (c) => {
  const req = await body(c, EntryEdit);
  const { db, storeId } = ctx(c);
  const e = await getEntry(c, c.req.param('id'));
  if (e.source === 'transfer') throw err.conflict(ErrorCode.CONFLICT, 'Dòng chuyển quỹ không sửa — xóa rồi tạo lại');
  if (e.source !== 'manual' && e.source !== 'adj') throw err.conflict(ErrorCode.CONFLICT, 'Dòng máy ghi không sửa được');
  if ((e.group === 'dieuchinh') !== (req.group === 'dieuchinh')) throw err.bad('Không đổi dòng thường thành dòng điều chỉnh');
  const n = normalizeEntry(req);
  await assertBookOpen(c, e.day);
  await assertBookOpen(c, req.day);
  const t = now();
  const before = { day: e.day, group: e.group, direction: e.direction, fund: e.fund, amount: e.amount, description: e.description, doc: e.doc, period: e.period };
  const after = { day: req.day, group: req.group, direction: n.direction, fund: req.fund, amount: req.amount, description: req.description, doc: req.doc || null, period: n.period };
  await db.batch([
    db
      .update(s.bookEntries)
      // Dòng "NV bồi thường" giữ liên kết với ca khi sửa.
      .set({ ...after, ref_type: e.ref_type === 'shift_comp' && req.group === 'boithuong' ? e.ref_type : n.ref_type, ref_id: e.ref_type === 'shift_comp' && req.group === 'boithuong' ? e.ref_id : n.ref_id, edited: true, updated_at: t })
      .where(and(eq(s.bookEntries.id, e.id), eq(s.bookEntries.deleted, false))),
    auditStmt(db, { store_id: storeId, type: AuditType.BOOK_EDIT, at: t, staff: who(c), amount: req.amount, reason: req.reason, data: { action: 'edit', id: e.id, before, after } }),
  ]);
  return c.json({ ok: true });
});

const ReasonReq = z.object({ reason: z.string().trim().min(1).max(200) });
bookRoutes.post('/books/entries/:id/delete', owner, async (c) => {
  const { reason } = await body(c, ReasonReq);
  const { db, storeId } = ctx(c);
  const e = await getEntry(c, c.req.param('id'));
  if (e.source !== 'manual' && e.source !== 'adj' && e.source !== 'transfer') throw err.conflict(ErrorCode.CONFLICT, 'Dòng máy ghi không xóa được');
  await assertBookOpen(c, e.day);
  const t = now();
  // Chuyển quỹ: xóa cả cặp.
  const target = e.pair_id ? and(eq(s.bookEntries.store_id, storeId), eq(s.bookEntries.pair_id, e.pair_id)) : eq(s.bookEntries.id, e.id);
  await db.batch([
    db.update(s.bookEntries).set({ deleted: true, updated_at: t }).where(target!),
    auditStmt(db, { store_id: storeId, type: AuditType.BOOK_EDIT, at: t, staff: who(c), amount: e.amount, reason, data: { action: 'delete', id: e.id, pair_id: e.pair_id, day: e.day, group: e.group, description: e.description } }),
  ]);
  return c.json({ ok: true });
});

// ⇄ Chuyển quỹ: 2 dòng (1 chi + 1 thu) cùng pair_id. Không ghi ngày tương lai, không ghi ngày đã khóa.
const TransferReq = z.object({
  id: z.string().min(1).max(64),
  from: z.enum(['cash', 'bank']),
  amount: z.number().int().min(1).max(10_000_000_000),
  day: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  description: z.string().trim().max(200).optional(),
});
bookRoutes.post('/books/transfers', owner, idempotent, async (c) => {
  const req = await body(c, TransferReq);
  const { db, storeId, me } = ctx(c);
  if (req.day > today()) throw err.rule(ErrorCode.VALIDATION, 'Không ghi ngày tương lai');
  if (req.amount > 5_000_000 && me.base !== 'owner') throw err.forbidden(ErrorCode.FORBIDDEN, 'Chuyển quỹ > 5.000.000₫ cần Chủ xác nhận');
  await assertBookOpen(c, req.day);
  const to = req.from === 'cash' ? 'bank' : 'cash';
  const desc = req.description?.trim() || `Chuyển ${FUND_LABEL[req.from]} → ${FUND_LABEL[to]}`;
  const t = now();
  const base = { store_id: storeId, day: req.day, group: 'chuyenquy' as const, amount: req.amount, description: desc, source: 'transfer' as const, pair_id: req.id, staff_id: me.staff_id, created_at: t, updated_at: t };
  await db.batch([
    db.insert(s.bookEntries).values({ ...base, id: uuidv7(t), direction: 'out', fund: req.from }),
    db.insert(s.bookEntries).values({ ...base, id: uuidv7(t + 1), direction: 'in', fund: to }),
    auditStmt(db, { store_id: storeId, type: AuditType.BOOK_EDIT, at: t, staff: who(c), amount: req.amount, reason: desc, data: { action: 'transfer', pair_id: req.id, from: req.from, to, day: req.day } }),
  ]);
  return c.json({ ok: true, pair_id: req.id }, 201);
});

// ================================================================ 3. Sổ quỹ + đối chiếu mỗi tối
bookRoutes.get('/reports/books/fund', owner, async (c) => {
  const { db, storeId } = ctx(c);
  const st = await loadStore(db, storeId);
  const fund = c.req.query('fund') === 'bank' ? 'bank' : 'cash';
  const p = periodOf(c);
  const d = today();
  const [open, close, nowBal, lines, names, checks] = await Promise.all([
    fundBalances(db, st, addDays(p.from, -1)),
    fundBalances(db, st, p.to),
    fundBalances(db, st, d),
    listLines(db, st, p.from, p.to),
    staffNames(c),
    db.select().from(s.fundChecks).where(and(eq(s.fundChecks.store_id, storeId), eq(s.fundChecks.fund, fund))).orderBy(sql`${s.fundChecks.created_at} desc`).limit(20).all(),
  ]);
  const mine = lines.filter((l) => l.fund === fund && !l.deleted);
  const tin = mine.filter((l) => l.dir === 'in').reduce((a, l) => a + l.amount, 0);
  const tout = mine.filter((l) => l.dir === 'out').reduce((a, l) => a + l.amount, 0);
  const cashWarnings: Array<{ level: 'warn' | 'info'; message: string }> = [];
  if (fund === 'cash') {
    if (nowBal.cash < 500_000) cashWarnings.push({ level: 'warn', message: 'Két sắp hết tiền lẻ' });
    if (nowBal.cash > 5_000_000) cashWarnings.push({ level: 'info', message: 'Nên nộp ngân hàng' });
  }
  return c.json({
    fund,
    period: p,
    opening: open[fund],
    in: tin,
    out: tout,
    closing: close[fund],
    expected_today: nowBal[fund],
    warnings: cashWarnings,
    lines: mine.map((l) => ({ id: l.id, day: l.day, at: iso(Number(l.at)), group: l.grp, group_label: GROUP_LABEL[l.grp] ?? l.grp, direction: l.dir, amount: l.amount, description: l.descr, staff: l.staff_id ? names.get(l.staff_id) ?? '' : '' })),
    checks: checks.map((x) => ({ id: x.id, day: x.day, expected: x.expected, actual: x.actual, diff: x.diff, staff: names.get(x.staff_id) ?? '', at: iso(x.created_at) })),
  });
});

const FundCheckReq = z.object({ fund: z.enum(['cash', 'bank']), actual: z.number().int().min(-10_000_000_000).max(10_000_000_000) });
bookRoutes.post('/books/fund-checks', owner, idempotent, async (c) => {
  const req = await body(c, FundCheckReq);
  const { db, storeId, me } = ctx(c);
  const st = await loadStore(db, storeId);
  const d = today();
  const bal = await fundBalances(db, st, d);
  const expected = bal[req.fund];
  const diff = req.actual - expected;
  const t = now();
  await db.insert(s.fundChecks).values({ id: uuidv7(t), store_id: storeId, day: d, fund: req.fund, expected, actual: req.actual, diff, staff_id: me.staff_id, created_at: t, updated_at: t }).run();
  return c.json({ ok: true, expected, actual: req.actual, diff, status: diff === 0 ? 'match' : 'diff' }, 201);
});

// ================================================================ 4. Công nợ
bookRoutes.get('/reports/books/debts', owner, async (c) => {
  const { db, storeId } = ctx(c);
  const st = await loadStore(db, storeId);
  const [raw, ing, app, names, rawNames, lastApp] = await Promise.all([
    db.select().from(s.rawBuys).where(and(eq(s.rawBuys.store_id, storeId), eq(s.rawBuys.payment, 'debt'), eq(s.rawBuys.paid, false), eq(s.rawBuys.void, false))).orderBy(s.rawBuys.business_date).all(),
    db.all<{ batch_id: string; day: string; supplier: string; total: number; lines: number; staff_id: string; photo: string | null }>(
      sql`SELECT batch_id, min(business_date) AS day, max(supplier) AS supplier, sum(total) AS total, count(*) AS lines, max(staff_id) AS staff_id, max(photo) AS photo
          FROM ingredient_purchases WHERE store_id = ${storeId} AND payment = 'debt' AND paid = 0 AND void = 0 GROUP BY batch_id ORDER BY day`,
    ),
    appReceivables(db, st),
    staffNames(c),
    db.select({ id: s.rawMeats.id, name: s.rawMeats.name }).from(s.rawMeats).where(eq(s.rawMeats.store_id, storeId)).all(),
    db.all<{ day: string | null }>(sql`SELECT max(day) AS day FROM book_entries WHERE store_id = ${storeId} AND "group" = 'appve' AND deleted = 0`),
  ]);
  const rn = new Map(rawNames.map((r) => [r.id, r.name]));
  const d = today();
  const allDebts = [
    ...raw.map((r) => ({ supplier: r.supplier, day: r.business_date, amount: r.amount })),
    ...ing.map((r) => ({ supplier: r.supplier, day: r.day, amount: Number(r.total) })),
  ];
  const agingBySupplier = new Map<string, { lt7: number; lt14: number; lt30: number; gt30: number; total: number }>();
  for (const debt of allDebts) {
    const age = Math.floor((Date.parse(`${d}T00:00:00Z`) - Date.parse(`${debt.day}T00:00:00Z`)) / 86_400_000);
    const row = agingBySupplier.get(debt.supplier) ?? { lt7: 0, lt14: 0, lt30: 0, gt30: 0, total: 0 };
    if (age < 7) row.lt7 += debt.amount;
    else if (age < 14) row.lt14 += debt.amount;
    else if (age < 30) row.lt30 += debt.amount;
    else row.gt30 += debt.amount;
    row.total += debt.amount;
    agingBySupplier.set(debt.supplier, row);
  }
  const aging = [...agingBySupplier.entries()].map(([supplier, v]) => ({ supplier, ...v })).sort((a, b) => b.total - a.total);
  return c.json({
    farm: raw.map((r) => ({
      kind: 'raw',
      id: r.id,
      day: r.business_date,
      supplier: r.supplier,
      item: `${rn.get(r.raw_id) ?? r.raw_id} · ${r.con} con`,
      amount: r.amount,
      staff: names.get(r.staff_id) ?? '',
      photo: r.photo,
      flagged: Boolean(r.flag) && !r.farm_checked,
    })),
    ingredients: ing.map((r) => ({ kind: 'ingredient', id: r.batch_id, day: r.day, supplier: r.supplier, item: `${r.lines} mặt hàng`, amount: Number(r.total), staff: names.get(r.staff_id) ?? '', photo: r.photo, flagged: false })),
    aging,
    apps: app,
    total_owed: raw.reduce((a, r) => a + r.amount, 0) + ing.reduce((a, r) => a + Number(r.total), 0),
    app_owes: app.reduce((a, x) => a + Math.max(0, x.outstanding), 0),
    last_app_paid: lastApp[0]?.day ?? null,
  });
});

// Trả nợ NCC: chọn Chuyển khoản hoặc Tiền két → máy ghi Sổ chi hôm nay (ingredients.md "Trả nợ nhà cung cấp").
const DebtPayReq = z.object({ kind: z.enum(['raw', 'ingredient']), id: z.string().min(1).max(64), method: z.enum(['bank', 'cash']) });
bookRoutes.post('/books/debts/pay', owner, idempotent, async (c) => {
  const req = await body(c, DebtPayReq);
  const { db, storeId, me } = ctx(c);
  const t = now();
  const d = businessDate(t);
  await assertBookOpen(c, d);
  let amount = 0;
  let supplier = '';
  let category: 'nhapthit' | 'nhapphu' = 'nhapthit';
  const stmts: any[] = [];
  if (req.kind === 'raw') {
    const r = await db.select().from(s.rawBuys).where(and(eq(s.rawBuys.id, req.id), eq(s.rawBuys.store_id, storeId))).get();
    if (!r || r.void) throw err.notFound('Không tìm thấy phiếu mua thịt sống');
    if (r.payment !== 'debt' || r.paid) throw err.conflict(ErrorCode.CONFLICT, 'Phiếu không còn nợ');
    // raw-meat.md: lệch với hóa đơn trại → chưa cho trả.
    if (r.flag && !r.farm_checked) throw err.rule(ErrorCode.VALIDATION, 'Phiếu đang lệch với hóa đơn trại — đối chiếu trước khi trả');
    amount = r.amount;
    supplier = r.supplier;
    stmts.push(db.update(s.rawBuys).set({ paid: true, paid_at: t, updated_at: t }).where(and(eq(s.rawBuys.id, r.id), eq(s.rawBuys.paid, false))));
  } else {
    const rows = await db.select().from(s.ingredientPurchases).where(and(eq(s.ingredientPurchases.store_id, storeId), eq(s.ingredientPurchases.batch_id, req.id), eq(s.ingredientPurchases.void, false))).all();
    const open = rows.filter((r) => r.payment === 'debt' && !r.paid);
    if (!open.length) throw err.conflict(ErrorCode.CONFLICT, 'Phiếu không còn nợ');
    amount = open.reduce((a, r) => a + r.total, 0);
    supplier = open[0]!.supplier;
    category = 'nhapphu';
    stmts.push(
      db
        .update(s.ingredientPurchases)
        .set({ paid: true, paid_at: t, updated_at: t })
        .where(and(eq(s.ingredientPurchases.store_id, storeId), eq(s.ingredientPurchases.batch_id, req.id), eq(s.ingredientPurchases.payment, 'debt'), eq(s.ingredientPurchases.paid, false))),
    );
  }
  // Tiền két → phải có ca đang mở để trừ vào két (shift-cashier.md công thức két).
  let shiftId: string | null = null;
  if (req.method === 'cash') {
    const sh = await db.select({ id: s.shifts.id }).from(s.shifts).where(and(eq(s.shifts.store_id, storeId), isNull(s.shifts.closed_at))).get();
    if (!sh) throw err.conflict(ErrorCode.SHIFT_NOT_OPEN, 'Chưa mở ca, chưa trả bằng tiền két được');
    shiftId = sh.id;
  }
  const expId = uuidv7(t);
  stmts.push(
    db.insert(s.expenses).values({
      id: expId,
      store_id: storeId,
      business_date: d,
      shift_id: shiftId,
      category,
      description: `Trả nợ ${supplier}`,
      amount,
      source: req.method,
      recipient: req.method === 'bank' ? supplier : null,
      staff_id: me.staff_id,
      status: 'done',
      ref_type: 'debt_pay',
      ref_id: req.id,
      created_at: t,
      updated_at: t,
    }),
    auditStmt(db, { store_id: storeId, type: AuditType.DEBT_PAY, at: t, staff: who(c), amount, reason: `Trả nợ ${supplier} (${req.method === 'bank' ? 'chuyển khoản' : 'tiền két'})`, data: { kind: req.kind, id: req.id } }),
  );
  await db.batch(stmts as [any, ...any[]]);
  return c.json({ ok: true, amount, expense_id: expId }, 201);
});

// "Ghi app đã trả": số tiền + mã đối soát + app trừ thêm → dòng "App trả tiền về" vào quỹ Ngân hàng.
const AppSettleReq = z.object({
  id: z.string().min(1).max(64),
  source: z.string().trim().min(1).max(40),
  amount: z.number().int().min(0).max(10_000_000_000),
  doc: z.string().trim().max(100).optional(),
  extra_fee: z.number().int().min(0).max(10_000_000_000).optional(),
});
bookRoutes.post('/books/app-settle', owner, idempotent, async (c) => {
  const req = await body(c, AppSettleReq);
  const { db, storeId, me } = ctx(c);
  if (!req.amount && !req.extra_fee) throw err.bad('Nhập số tiền app đã trả');
  const t = now();
  const d = businessDate(t);
  await assertBookOpen(c, d);
  const base = { store_id: storeId, day: d, source: 'auto_saved' as const, ref_type: 'app_settle', ref_id: req.source, doc: req.doc || null, staff_id: me.staff_id, created_at: t, updated_at: t };
  const stmts: any[] = [];
  if (req.amount) stmts.push(db.insert(s.bookEntries).values({ ...base, id: req.id, group: 'appve', direction: 'in', fund: 'bank', amount: req.amount, description: `${req.source} trả tiền về` }));
  if (req.extra_fee) stmts.push(db.insert(s.bookEntries).values({ ...base, id: uuidv7(t + 1), group: 'phiapp', direction: 'out', fund: 'none', amount: req.extra_fee, description: `${req.source} trừ thêm` }));
  stmts.push(auditStmt(db, { store_id: storeId, type: AuditType.BOOK_EDIT, at: t, staff: who(c), amount: req.amount, reason: `Ghi app đã trả: ${req.source}${req.doc ? ` · ${req.doc}` : ''}`, data: { action: 'app_settle', ...req } }));
  await db.batch(stmts as [any, ...any[]]);
  return c.json({ ok: true }, 201);
});

// "App đã trả hết kỳ": số còn lại nhỏ (≤ 5% doanh thu app) ghi là phí app.
const AppCloseReq = z.object({ id: z.string().min(1).max(64), source: z.string().trim().min(1).max(40) });
bookRoutes.post('/books/app-settle-all', owner, idempotent, async (c) => {
  const req = await body(c, AppCloseReq);
  const { db, storeId, me } = ctx(c);
  const st = await loadStore(db, storeId);
  const t = now();
  const d = businessDate(t);
  await assertBookOpen(c, d);
  const app = (await appReceivables(db, st)).find((x) => x.source === req.source);
  if (!app || app.outstanding <= 0) throw err.conflict(ErrorCode.CONFLICT, `${req.source} không còn nợ quán`);
  if (app.outstanding * 20 > app.sales) throw err.rule(ErrorCode.VALIDATION, 'Số còn lại lớn hơn 5% doanh thu app — kiểm tra lại các lần app trả trước khi chốt');
  await db.batch([
    db.insert(s.bookEntries).values({
      id: req.id, store_id: storeId, day: d, group: 'phiapp', direction: 'out', fund: 'none', amount: app.outstanding, description: `${req.source} trả hết kỳ — phần còn lại ghi phí app`,
      source: 'auto_saved', ref_type: 'app_settle', ref_id: req.source, staff_id: me.staff_id, created_at: t, updated_at: t,
    }),
    auditStmt(db, { store_id: storeId, type: AuditType.BOOK_EDIT, at: t, staff: who(c), amount: app.outstanding, reason: `App đã trả hết kỳ: ${req.source}`, data: { action: 'app_settle_all', source: req.source } }),
  ]);
  return c.json({ ok: true, fee: app.outstanding }, 201);
});

// ================================================================ 5. Thuế + xuất sổ
bookRoutes.get('/reports/books/tax', owner, async (c) => {
  const { db, storeId } = ctx(c);
  const st = await loadStore(db, storeId);
  const d = today();
  const year = /^\d{4}$/.test(c.req.query('year') ?? '') ? c.req.query('year')! : d.slice(0, 4);
  const to = year === d.slice(0, 4) ? d : `${year}-12-31`;
  const rows = await db.all<{ m: string; total: number; app: number }>(
    sql`SELECT substr(${sql.raw(`(CASE WHEN o.type = 'preorder' AND o.closed_at IS NOT NULL THEN date((o.closed_at + 25200000) / 1000, 'unixepoch') ELSE o.business_date END)`)}, 1, 7) AS m,
        sum(o.total) AS total, sum(CASE WHEN o.type = 'delivery' THEN o.total ELSE 0 END) AS app
        FROM orders o WHERE ${soldIn(storeId, `${year}-01-01`, to)} GROUP BY 1 ORDER BY 1`,
  );
  const rate = st.tax_vat + st.tax_pit;
  let ytd = 0;
  const months = rows.map((r) => {
    const taxRev = Number(r.total) - (st.tax_ex_app ? Number(r.app) : 0);
    ytd += taxRev;
    return { month: r.m, revenue: Number(r.total), app_revenue: Number(r.app), taxable: taxRev, tax: Math.round((taxRev * rate) / 1000) };
  });
  // Dưới ngưỡng miễn thuế → tất cả tháng thuế = 0
  const over = ytd >= st.tax_threshold;
  if (!over) for (const m of months) { m.taxable = 0; m.tax = 0; }
  // Dự báo cả năm = doanh thu bình quân/ngày (từ ngày có số liệu đầu tiên trong năm) × số ngày còn lại tính từ ngày đó đến hết năm.
  const y0 = `${year}-01-01`;
  const yEnd = `${year}-12-31`;
  const first = await db.all<{ day: string | null }>(sql`SELECT min(${REVDAY}) AS day FROM orders o WHERE ${soldIn(storeId, y0, to)}`);
  const startCand = [first[0]?.day, st.books_start].filter((x): x is string => !!x && x >= y0 && x <= to).sort()[0] ?? null;
  const elapsed = startCand ? spanDays(startCand, to) : 0;
  const avgDay = elapsed ? Math.round(ytd / elapsed) : 0;
  const forecast = startCand ? Math.round(avgDay * spanDays(startCand, yEnd)) : 0;
  return c.json({
    data_from: startCand,
    avg_per_day: avgDay,
    forecast,
    forecast_over: forecast > st.tax_threshold,
    settings: { vat: st.tax_vat, pit: st.tax_pit, rate, threshold: st.tax_threshold, ex_app: st.tax_ex_app },
    year,
    ytd_revenue: ytd,
    over_threshold: over,
    exempt: !over,
    suggested_forms: over ? ['S2b', 'S2c', 'purchase_list', 'asset_book'] : ['S1a'],
    months,
    total_tax: months.reduce((a, m) => a + m.tax, 0),
  });
});

const csvCell = (v: unknown) => {
  const t = v == null ? '' : String(v);
  return /[",\n\r;]/.test(t) ? `"${t.replace(/"/g, '""')}"` : t;
};
const csv = (rows: unknown[][]) => `﻿${rows.map((r) => r.map(csvCell).join(',')).join('\r\n')}\r\n`;
const vnDate = (d: string) => `${d.slice(8, 10)}/${d.slice(5, 7)}/${d.slice(0, 4)}`;
const REVENUE_GROUPS = new Set(['ban']);
const COST_GROUPS = new Set(['phiapp', 'nguyenlieu', 'vanhanh', 'luong', 'matbang', 'diennuoc', 'khac']);

// Xuất CSV có BOM (mở Excel không lỗi tiếng Việt). form = S1a | S2b | S2c | ledger | pl.
bookRoutes.get('/reports/books/export', owner, async (c) => {
  const { db, storeId } = ctx(c);
  const st = await loadStore(db, storeId);
  const p = periodOf(c);
  const form = c.req.query('form') ?? 'S1a';
  const head = (title: string) => [[title], [`Hộ kinh doanh: ${st.name}`], [`Kỳ: ${vnDate(p.from)} – ${vnDate(p.to)}`], []];
  let rows: unknown[][];
  const dailyRevenue = async () =>
    db.all<{ day: string; total: number; app: number; n: number }>(
      sql`SELECT ${sql.raw(`(CASE WHEN o.type = 'preorder' AND o.closed_at IS NOT NULL THEN date((o.closed_at + 25200000) / 1000, 'unixepoch') ELSE o.business_date END)`)} AS day,
          sum(o.total) AS total, sum(CASE WHEN o.type = 'delivery' THEN o.total ELSE 0 END) AS app, count(*) AS n
          FROM orders o WHERE ${soldIn(storeId, p.from, p.to)} GROUP BY 1 ORDER BY 1`,
    );
  if (form === 'S1a' || form === 'S2b') {
    const days = await dailyRevenue();
    const total = days.reduce((a, d) => a + Number(d.total), 0);
    if (form === 'S1a') {
      rows = [...head('SỔ DOANH THU BÁN HÀNG HÓA, DỊCH VỤ (Mẫu S1a-HKD)'), ['Ngày tháng', 'Giao dịch', 'Số tiền (đồng)']];
      for (const d of days) rows.push([vnDate(d.day), `Doanh thu bán hàng ngày ${vnDate(d.day)} (${d.n} đơn)`, Number(d.total)]);
      rows.push(['', 'Tổng cộng', total]);
    } else {
      const rate = st.tax_vat + st.tax_pit;
      rows = [...head('SỔ DOANH THU BÁN HÀNG HÓA, DỊCH VỤ (Mẫu S2b-HKD)'), ['Số hiệu chứng từ', 'Ngày tháng chứng từ', 'Diễn giải', 'Doanh thu (đồng)']];
      for (const d of days) rows.push([`BH-${d.day.replace(/-/g, '')}`, vnDate(d.day), `Doanh thu bán hàng ăn uống (${d.n} đơn)`, Number(d.total)]);
      rows.push(['', '', 'Tổng cộng', total]);
      rows.push(['', '', `Thuế GTGT ${st.tax_vat / 10}%`, Math.round((total * st.tax_vat) / 1000)]);
      rows.push(['', '', `Thuế TNCN ${st.tax_pit / 10}%`, Math.round((total * st.tax_pit) / 1000)]);
      rows.push(['', '', `Tổng thuế ước tính ${rate / 10}%`, Math.round((total * rate) / 1000)]);
    }
  } else if (form === 'S2c') {
    const [days, lines] = await Promise.all([dailyRevenue(), listLines(db, st, p.from, p.to)]);
    rows = [...head('SỔ CHI TIẾT DOANH THU, CHI PHÍ (Mẫu S2c-HKD)'), ['Số hiệu chứng từ', 'Ngày tháng', 'Diễn giải', 'Doanh thu (đồng)', 'Chi phí (đồng)', 'Loại chi phí']];
    const items: Array<{ day: string; row: unknown[] }> = days.map((d) => ({ day: d.day, row: [`BH-${d.day.replace(/-/g, '')}`, vnDate(d.day), `Doanh thu bán hàng (${d.n} đơn)`, Number(d.total), '', ''] }));
    for (const l of lines.filter((x) => !x.deleted && COST_GROUPS.has(x.grp))) {
      const v = l.dir === 'out' ? l.amount : -l.amount;
      items.push({ day: l.day, row: [l.doc ?? '', vnDate(l.day), l.descr, '', v, GROUP_LABEL[l.grp] ?? l.grp] });
    }
    items.sort((a, b) => a.day.localeCompare(b.day));
    rows.push(...items.map((x) => x.row));
    const rev = days.reduce((a, d) => a + Number(d.total), 0);
    const cost = lines.filter((x) => !x.deleted && COST_GROUPS.has(x.grp)).reduce((a, l) => a + (l.dir === 'out' ? l.amount : -l.amount), 0);
    rows.push(['', '', 'Tổng cộng', rev, cost, '']);
  } else if (form === 'ledger') {
    const [lines, names] = await Promise.all([listLines(db, st, p.from, p.to), staffNames(c)]);
    rows = [...head('SỔ THU CHI CHI TIẾT'), ['Ngày', 'Nhóm', 'Diễn giải', 'Chứng từ', 'Quỹ', 'Thu', 'Chi', 'Người ghi', 'Nguồn', 'Trạng thái']];
    for (const l of [...lines].reverse()) {
      rows.push([
        vnDate(l.day),
        GROUP_LABEL[l.grp] ?? l.grp,
        l.descr,
        l.doc ?? '',
        FUND_LABEL[l.fund] ?? l.fund,
        l.dir === 'in' ? l.amount : '',
        l.dir === 'out' ? l.amount : '',
        l.staff_id ? names.get(l.staff_id) ?? '' : '',
        { auto: 'Máy ghi', auto_saved: 'Máy ghi', manual: 'Nhập tay', adj: 'Điều chỉnh', transfer: 'Chuyển quỹ' }[l.src] ?? l.src,
        l.deleted ? 'Đã hủy' : l.edited ? 'Đã sửa' : '',
      ]);
    }
  } else if (form === 'pl') {
    const pp = previousPeriod(p);
    const [cur, prev] = await Promise.all([computePL(db, st, p.from, p.to), computePL(db, st, pp.from, pp.to)]);
    rows = [...head('KẾT QUẢ KINH DOANH'), ['Chỉ tiêu', 'Kỳ này', 'Kỳ trước', '% thay đổi']];
    for (const r of plRows(cur, prev, st.tax_vat + st.tax_pit)) rows.push([r.label, r.value, r.prev, r.pct == null ? '' : `${(r.pct / 10).toFixed(1)}%`]);
  } else if (form === 'purchase_list') {
    const [ingRows, rawRows] = await Promise.all([
      db.all<{ day: string; name: string; qty: number; unit: string; unit_price: number; total: number; supplier: string }>(
        sql`SELECT ip.business_date AS day, i.name, ip.qty, i.unit, ip.unit_price, ip.total, ip.supplier
            FROM ingredient_purchases ip LEFT JOIN ingredients i ON i.store_id = ip.store_id AND i.id = ip.ingredient_id
            WHERE ip.store_id = ${storeId} AND ip.business_date BETWEEN ${p.from} AND ${p.to} AND ip.void = 0 ORDER BY ip.supplier, ip.business_date`,
      ),
      db.all<{ day: string; name: string; con: number; amount: number; supplier: string }>(
        sql`SELECT rb.business_date AS day, rm.name, rb.con, rb.amount, rb.supplier
            FROM raw_buys rb LEFT JOIN raw_meats rm ON rm.store_id = rb.store_id AND rm.id = rb.raw_id
            WHERE rb.store_id = ${storeId} AND rb.business_date BETWEEN ${p.from} AND ${p.to} AND rb.void = 0 ORDER BY rb.supplier, rb.business_date`,
      ),
    ]);
    rows = [...head('BẢNG KÊ HÀNG HÓA, DỊCH VỤ MUA VÀO'), ['Ngày', 'Nhà cung cấp', 'Tên hàng', 'SL', 'ĐVT', 'Đơn giá', 'Thành tiền']];
    for (const r of rawRows) rows.push([vnDate(r.day), r.supplier, r.name ?? '', r.con, 'con', r.con > 0 ? Math.round(r.amount / r.con) : 0, r.amount]);
    for (const r of ingRows) rows.push([vnDate(r.day), r.supplier, r.name ?? '', r.qty, r.unit ?? '', r.unit_price, r.total]);
    const total = rawRows.reduce((a, r) => a + r.amount, 0) + ingRows.reduce((a, r) => a + r.total, 0);
    rows.push(['', '', '', '', '', 'Tổng cộng', total]);
  } else if (form === 'asset_book') {
    const assetRows = await db.all<{ name: string; price: number; months: number; bought_on: string; active: number }>(
      sql`SELECT name, price, months, bought_on, active FROM assets WHERE store_id = ${storeId} ORDER BY bought_on`,
    );
    rows = [...head('SỔ THEO DÕI TÀI SẢN CỐ ĐỊNH (Theo TT 45/2013)'), ['STT', 'Tên tài sản', 'Ngày mua', 'Nguyên giá', 'Thời gian sử dụng (tháng)', 'KH/tháng', 'Đã KH (tháng)', 'Giá trị còn lại', 'Trạng thái']];
    let i = 0;
    for (const a of assetRows) {
      i++;
      const perMonth = Math.round(a.price / a.months);
      const boughtMonth = a.bought_on.slice(0, 7);
      const nowMonth = today().slice(0, 7);
      const elapsed = Math.max(0, (Number(nowMonth.slice(0, 4)) - Number(boughtMonth.slice(0, 4))) * 12 + (Number(nowMonth.slice(5, 7)) - Number(boughtMonth.slice(5, 7))));
      const usedMonths = Math.min(elapsed, a.months);
      const remaining = Math.max(0, a.price - perMonth * usedMonths);
      rows.push([i, a.name, vnDate(a.bought_on), a.price, a.months, perMonth, usedMonths, remaining, a.active ? 'Đang dùng' : 'Đã thanh lý']);
    }
  } else {
    throw err.bad('Mẫu không hợp lệ (S1a, S2b, S2c, ledger, pl, purchase_list, asset_book)');
  }
  const name = `${form}_${p.from}_${p.to}.csv`;
  return new Response(csv(rows), {
    headers: { 'Content-Type': 'text/csv; charset=utf-8', 'Content-Disposition': `attachment; filename="${name}"`, 'Cache-Control': 'no-store' },
  });
});

// ================================================================ 6. Tài sản & khấu hao
bookRoutes.get('/reports/books/assets', owner, async (c) => {
  const { db, storeId } = ctx(c);
  const rows = await db.select().from(s.assets).where(eq(s.assets.store_id, storeId)).orderBy(s.assets.bought_on).all();
  const m = today().slice(0, 7);
  const items = rows.map((a) => {
    const start = a.bought_on.slice(0, 7);
    const used = (Number(m.slice(0, 4)) - Number(start.slice(0, 4))) * 12 + (Number(m.slice(5, 7)) - Number(start.slice(5, 7))) + 1;
    const monthly = Math.round(a.price / a.months);
    const done = used > a.months;
    return {
      id: a.id,
      name: a.name,
      price: a.price,
      months: a.months,
      bought_on: a.bought_on,
      paid_with: a.paid_with,
      active: a.active,
      monthly,
      months_used: Math.max(0, Math.min(used, a.months)),
      remaining_value: Math.max(0, a.price - monthly * Math.max(0, Math.min(used, a.months))),
      status: !a.active ? 'inactive' : used <= 0 ? 'not_started' : done ? 'done' : 'depreciating',
    };
  });
  return c.json({ items, monthly_total: items.filter((x) => x.status === 'depreciating').reduce((a, x) => a + x.monthly, 0) });
});

const AssetReq = z.object({
  id: z.string().min(1).max(64),
  name: z.string().trim().min(1).max(100),
  price: z.number().int().min(1).max(10_000_000_000),
  months: z.number().int().min(1).max(120),
  bought_on: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  paid_with: z.enum(['bank', 'cash', 'existing']),
});
bookRoutes.post('/books/assets', owner, idempotent, async (c) => {
  const req = await body(c, AssetReq);
  const { db, storeId, me } = ctx(c);
  if (req.bought_on > today()) throw err.rule(ErrorCode.VALIDATION, 'Ngày mua không được ở tương lai');
  const t = now();
  const stmts: any[] = [
    db.insert(s.assets).values({ id: req.id, store_id: storeId, name: req.name, price: req.price, months: req.months, bought_on: req.bought_on, paid_with: req.paid_with, active: true, created_at: t, updated_at: t }),
    auditStmt(db, { store_id: storeId, type: AuditType.BOOK_EDIT, at: t, staff: who(c), amount: req.price, reason: `Thêm tài sản: ${req.name}`, data: { action: 'asset', ...req } }),
  ];
  // Trả bằng NH / tiền mặt → máy ghi dòng "Mua tài sản" vào Sổ chi. "Đã có từ trước": chỉ khấu hao.
  if (req.paid_with !== 'existing') {
    await assertBookOpen(c, req.bought_on);
    stmts.push(
      db.insert(s.bookEntries).values({
        id: uuidv7(t), store_id: storeId, day: req.bought_on, group: 'taisan', direction: 'out', fund: req.paid_with, amount: req.price, description: `Mua tài sản: ${req.name}`,
        source: 'auto_saved', ref_type: 'asset', ref_id: req.id, staff_id: me.staff_id, created_at: t, updated_at: t,
      }),
    );
  }
  await db.batch(stmts as [any, ...any[]]);
  return c.json({ ok: true, id: req.id }, 201);
});

bookRoutes.post('/books/assets/:id/deactivate', owner, async (c) => {
  const { reason } = await body(c, ReasonReq);
  const { db, storeId } = ctx(c);
  const a = await db.select().from(s.assets).where(and(eq(s.assets.id, c.req.param('id')), eq(s.assets.store_id, storeId))).get();
  if (!a) throw err.notFound('Không tìm thấy tài sản');
  const t = now();
  await db.batch([
    db.update(s.assets).set({ active: false, updated_at: t }).where(eq(s.assets.id, a.id)),
    auditStmt(db, { store_id: storeId, type: AuditType.BOOK_EDIT, at: t, staff: who(c), amount: a.price, reason, data: { action: 'asset_off', id: a.id, name: a.name } }),
  ]);
  return c.json({ ok: true });
});

// Thanh lý tài sản: bán hoặc vứt bỏ → ghi lãi/lỗ thanh lý vào Sổ thu chi.
const DisposeReq = z.object({
  reason: z.string().trim().min(1).max(200),
  sale_price: z.number().int().min(0).max(10_000_000_000),
  paid_with: z.enum(['bank', 'cash']),
});
bookRoutes.post('/books/assets/:id/dispose', owner, async (c) => {
  const req = await body(c, DisposeReq);
  const { db, storeId, me } = ctx(c);
  const a = await db.select().from(s.assets).where(and(eq(s.assets.id, c.req.param('id')), eq(s.assets.store_id, storeId))).get();
  if (!a) throw err.notFound('Không tìm thấy tài sản');
  if (!a.active) throw err.conflict(ErrorCode.CONFLICT, 'Tài sản đã ngưng sử dụng');
  const t = now();
  const d = businessDate(t);
  const m = d.slice(0, 7);
  const start = a.bought_on.slice(0, 7);
  const monthsUsed = Math.max(0, (Number(m.slice(0, 4)) - Number(start.slice(0, 4))) * 12 + (Number(m.slice(5, 7)) - Number(start.slice(5, 7))));
  const depreciated = Math.min(a.price, Math.round((a.price / a.months) * Math.min(monthsUsed, a.months)));
  const remainingValue = a.price - depreciated;
  const gainLoss = req.sale_price - remainingValue;
  await assertBookOpen(c, d);
  const stmts: any[] = [
    db.update(s.assets).set({ active: false, updated_at: t }).where(eq(s.assets.id, a.id)),
    auditStmt(db, { store_id: storeId, type: AuditType.BOOK_EDIT, at: t, staff: who(c), amount: req.sale_price, reason: req.reason, data: { action: 'asset_dispose', id: a.id, name: a.name, sale_price: req.sale_price, remaining_value: remainingValue, gain_loss: gainLoss } }),
  ];
  if (gainLoss !== 0) {
    stmts.push(db.insert(s.bookEntries).values({
      id: uuidv7(t), store_id: storeId, day: d, group: 'thanhlytaisan',
      direction: gainLoss > 0 ? 'in' : 'out',
      fund: req.sale_price > 0 ? req.paid_with : 'none',
      amount: Math.abs(gainLoss),
      description: `Thanh lý: ${a.name} — ${req.reason}`,
      source: 'auto_saved', ref_type: 'asset', ref_id: a.id, staff_id: me.staff_id, created_at: t, updated_at: t,
    }));
  } else if (req.sale_price > 0) {
    stmts.push(db.insert(s.bookEntries).values({
      id: uuidv7(t), store_id: storeId, day: d, group: 'thanhlytaisan',
      direction: 'in', fund: req.paid_with, amount: req.sale_price,
      description: `Thanh lý: ${a.name} — ${req.reason}`,
      source: 'auto_saved', ref_type: 'asset', ref_id: a.id, staff_id: me.staff_id, created_at: t, updated_at: t,
    }));
  }
  await db.batch(stmts as [any, ...any[]]);
  return c.json({ ok: true, remaining_value: remainingValue, gain_loss: gainLoss });
});

// "✓ Danh sách đã đủ": Chủ xác nhận không còn tài sản nào cần khai (mục Thiết lập lần đầu). Chỉ ghi nhật ký.
bookRoutes.post('/books/setup/assets-ok', owner, async (c) => {
  const { db, storeId } = ctx(c);
  const t = now();
  await auditStmt(db, { store_id: storeId, type: AuditType.BOOK_EDIT, at: t, staff: who(c), reason: 'Xác nhận danh sách tài sản đã đủ', data: { action: 'assets_ok' } }).run();
  return c.json({ ok: true });
});

// ================================================================ ⚙ Số dư đầu (xem) + chi phí cố định
bookRoutes.get('/reports/books/opening', owner, async (c) => {
  const st = await loadStore(c.get('db'), c.get('device').store_id);
  return c.json({ opening_cash: st.opening_cash, opening_bank: st.opening_bank, books_start: st.books_start, fixed_cost: st.fixed, app_fee: st.app_fee });
});

// ================================================================ 7. Khóa sổ: Chốt ngày + khóa tháng
async function dayChecklist(c: Context<AppEnv>, day: string) {
  const { db, storeId } = ctx(c);
  const [openShift, counted, rawMeats, rawCounted, openTables, pending, notReceived] = await Promise.all([
    db.all<{ n: number }>(sql`SELECT count(*) AS n FROM shifts WHERE store_id = ${storeId} AND closed_at IS NULL AND business_date <= ${day}`),
    db.all<{ n: number }>(sql`SELECT count(*) AS n FROM stock_counts WHERE store_id = ${storeId} AND business_date = ${day}`),
    db.all<{ n: number }>(sql`SELECT count(*) AS n FROM raw_meats WHERE store_id = ${storeId}`),
    db.all<{ n: number }>(sql`SELECT count(*) AS n FROM raw_counts WHERE store_id = ${storeId} AND business_date = ${day}`),
    db.all<{ n: number }>(sql`SELECT count(*) AS n FROM orders WHERE store_id = ${storeId} AND type = 'table' AND status = 'new'`),
    db.all<{ n: number }>(sql`SELECT count(*) AS n FROM approval_requests WHERE store_id = ${storeId} AND status = 'pending'`),
    db.all<{ n: number }>(sql`SELECT count(*) AS n FROM shifts WHERE store_id = ${storeId} AND business_date = ${day} AND closed_at IS NOT NULL AND received = 0 AND coalesce(hand_over, 0) > 0`),
  ]);
  const n = (r: Array<{ n: number }>) => Number(r[0]?.n ?? 0);
  const hasRaw = n(rawMeats) > 0;
  // shift-cashier.md "Chốt ngày" — điều kiện (COD đã bỏ: mở rộng sau).
  const items = [
    { key: 'shift', label: 'Đã chốt ca cuối cùng', ok: n(openShift) === 0, detail: n(openShift) ? `Còn ${n(openShift)} ca chưa chốt` : null },
    { key: 'stock', label: 'Đã chốt kho (cân thực tế)', ok: n(counted) > 0, detail: n(counted) ? null : 'Chưa chốt kho ngày này' },
    { key: 'raw', label: 'Đã đếm thịt sống trong tủ', ok: !hasRaw || n(rawCounted) > 0, detail: !hasRaw ? 'Quán chưa khai báo thịt sống' : n(rawCounted) ? null : 'Chưa đếm tủ' },
    { key: 'tables', label: 'Không còn bàn mở', ok: n(openTables) === 0, detail: n(openTables) ? `Còn ${n(openTables)} bàn chưa thanh toán` : null },
    { key: 'approvals', label: 'Đã duyệt hết yêu cầu chờ', ok: n(pending) === 0, detail: n(pending) ? `Còn ${n(pending)} yêu cầu chờ duyệt` : null },
  ];
  // procedures/manager.md: NV nộp hết tiền / Chủ nhận tiền "(hoặc chờ chủ xác nhận)" → chỉ nhắc, không chặn.
  const warnings = n(notReceived) ? [`${n(notReceived)} ca đã nộp tiền, chờ Chủ bấm "Đã nhận"`] : [];
  return { items, warnings, ready: items.every((i) => i.ok) };
}

const canCloseDay = (c: Context<AppEnv>) => c.get('session').base === 'owner' || (c.get('session').base === 'manager' && permLevel(c, 'cash.close') === 'yes');

bookRoutes.get('/reports/books/day-close', async (c) => {
  if (!canCloseDay(c)) throw err.forbidden(ErrorCode.FORBIDDEN, 'Chỉ Quản lý / Chủ chốt ngày');
  const st = await loadStore(c.get('db'), c.get('device').store_id);
  const day = isDay(c.req.query('date')) ? c.req.query('date')! : today();
  const locked = st.locked_until != null && day <= st.locked_until;
  return c.json({ day, locked, locked_until: st.locked_until, ...(await dayChecklist(c, day)) });
});

bookRoutes.get('/reports/books/locks', owner, async (c) => {
  const { db, storeId } = ctx(c);
  const st = await loadStore(db, storeId);
  const rows = await db.select().from(s.bookLocks).where(eq(s.bookLocks.store_id, storeId)).orderBy(sql`${s.bookLocks.locked_at} desc`).limit(60).all();
  const names = await staffNames(c);
  const d = today();
  const rev = await db.all<{ total: number }>(
    sql`SELECT coalesce(sum(o.total), 0) AS total FROM orders o WHERE ${soldIn(storeId, `${d.slice(0, 4)}-01-01`, d)}`,
  );
  const ytd = Number(rev[0]?.total ?? 0);
  // Các tháng có sổ: từ tháng bắt đầu dùng sổ (hoặc tháng có đơn đầu tiên) đến tháng này, mới nhất trước (tối đa 24).
  const firstOrder = await db.all<{ day: string | null }>(sql`SELECT min(business_date) AS day FROM orders WHERE store_id = ${storeId}`);
  const fm = [st.books_start, firstOrder[0]?.day].filter((x): x is string => !!x).sort()[0] ?? d;
  const months: string[] = [];
  for (let m = d.slice(0, 7); m >= fm.slice(0, 7) && months.length < 24; m = prevMonth(m)) months.push(m);
  const dayLocks = await db.all<{ n: number }>(sql`SELECT count(*) AS n FROM book_locks WHERE store_id = ${storeId} AND kind = 'day'`);
  return c.json({
    months,
    day_locks: { count: Number(dayLocks[0]?.n ?? 0), last: st.locked_until },
    locked_until: st.locked_until,
    locks: rows.map((r) => ({
      id: r.id, kind: r.kind, period: r.period, snapshot: JSON.parse(r.snapshot), locked_by: names.get(r.locked_by) ?? r.locked_by, locked_at: iso(r.locked_at),
      unlocked_by: r.unlocked_by ? names.get(r.unlocked_by) ?? r.unlocked_by : null, unlocked_at: r.unlocked_at ? iso(r.unlocked_at) : null, unlock_reason: r.unlock_reason,
    })),
    export: { ytd_revenue: ytd, threshold: st.tax_threshold, suggested_forms: ytd > st.tax_threshold ? ['S2b', 'S2c', 'purchase_list', 'asset_book'] : ['S1a'] },
  });
});

async function snapshot(c: Context<AppEnv>, st: StoreBooks, from: string, to: string) {
  const { db, storeId } = ctx(c);
  const [pl, shrink, prods] = await Promise.all([
    computePL(db, st, from, to),
    db.all<{ g: number }>(sql`SELECT coalesce(sum(variance), 0) AS g FROM stock_counts WHERE store_id = ${storeId} AND business_date BETWEEN ${from} AND ${to}`),
    db.select({ id: s.finishedProducts.id, name: s.finishedProducts.name, qty: s.finishedProducts.qty }).from(s.finishedProducts).where(eq(s.finishedProducts.store_id, storeId)).all(),
  ]);
  return {
    revenue: pl.revenue,
    orders: pl.orders,
    gross: pl.gross,
    profit_before_tax: pl.profit_before_tax,
    profit_after_tax: pl.profit_after_tax,
    shrink_g: Number(shrink[0]?.g ?? 0),
    stock_end: prods.map((p) => ({ id: p.id, name: p.name, qty: p.qty })),
  };
}

const LockReq = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('day'), day: z.string().regex(/^\d{4}-\d{2}-\d{2}$/) }),
  z.object({ kind: z.literal('month'), month: z.string().regex(/^\d{4}-\d{2}$/) }),
]);
// EP-54
bookRoutes.post('/books/lock', idempotent, async (c) => {
  const req = await body(c, LockReq);
  const { db, storeId, me } = ctx(c);
  const st = await loadStore(db, storeId);
  const t = now();
  const d = businessDate(t);
  if (req.kind === 'day') {
    if (!canCloseDay(c)) throw err.forbidden(ErrorCode.FORBIDDEN, 'Chỉ Quản lý / Chủ chốt ngày');
    if (req.day > d) throw err.rule(ErrorCode.VALIDATION, 'Không chốt ngày tương lai');
    if (st.locked_until && req.day <= st.locked_until) throw err.conflict(ErrorCode.CONFLICT, `Ngày ${req.day} đã chốt`);
    const cl = await dayChecklist(c, req.day);
    if (!cl.ready) throw err.conflict('DAY_CLOSE_BLOCKED', `Chưa chốt ngày được: ${cl.items.filter((i) => !i.ok).map((i) => i.detail ?? i.label).join('; ')}`, { items: cl.items });
    const snap = await snapshot(c, st, req.day, req.day);
    await db.batch([
      db.update(s.stores).set({ locked_until: req.day, updated_at: t }).where(eq(s.stores.id, storeId)),
      db.insert(s.bookLocks).values({ id: uuidv7(t), store_id: storeId, kind: 'day', period: req.day, snapshot: JSON.stringify(snap), locked_by: me.staff_id, locked_at: t, created_at: t, updated_at: t }),
      auditStmt(db, { store_id: storeId, type: AuditType.BOOK_LOCK, at: t, staff: who(c), amount: snap.revenue, reason: `Chốt ngày ${req.day}`, data: { kind: 'day', period: req.day, snapshot: snap } }),
    ]);
    return c.json({ ok: true, kind: 'day', period: req.day, snapshot: snap });
  }
  if (me.base !== 'owner') throw err.forbidden(ErrorCode.FORBIDDEN, 'Chỉ Chủ khóa sổ tháng');
  if (!isMonth(req.month) || req.month >= d.slice(0, 7)) throw err.rule(ErrorCode.VALIDATION, 'Chỉ khóa tháng đã kết thúc');
  const active = await db.select({ id: s.bookLocks.id }).from(s.bookLocks).where(and(eq(s.bookLocks.store_id, storeId), eq(s.bookLocks.kind, 'month'), eq(s.bookLocks.period, req.month), isNull(s.bookLocks.unlocked_at))).get();
  if (active) throw err.conflict(ErrorCode.CONFLICT, `Tháng ${req.month} đã khóa`);
  const snap = await snapshot(c, st, monthStart(req.month), monthEnd(req.month));
  await db.batch([
    db.insert(s.bookLocks).values({ id: uuidv7(t), store_id: storeId, kind: 'month', period: req.month, snapshot: JSON.stringify(snap), locked_by: me.staff_id, locked_at: t, created_at: t, updated_at: t }),
    auditStmt(db, { store_id: storeId, type: AuditType.BOOK_LOCK, at: t, staff: who(c), amount: snap.profit_after_tax, reason: `Khóa sổ tháng ${req.month}`, data: { kind: 'month', period: req.month, snapshot: snap } }),
  ]);
  return c.json({ ok: true, kind: 'month', period: req.month, snapshot: snap });
});

// Mở khóa tháng: bắt buộc ghi lý do, ghi nhật ký.
const UnlockReq = z.object({ month: z.string().regex(/^\d{4}-\d{2}$/), reason: z.string().trim().min(1).max(200) });
bookRoutes.post('/books/unlock', owner, idempotent, async (c) => {
  const req = await body(c, UnlockReq);
  const { db, storeId, me } = ctx(c);
  const lock = await db.select().from(s.bookLocks).where(and(eq(s.bookLocks.store_id, storeId), eq(s.bookLocks.kind, 'month'), eq(s.bookLocks.period, req.month), isNull(s.bookLocks.unlocked_at))).get();
  if (!lock) throw err.conflict(ErrorCode.CONFLICT, `Tháng ${req.month} chưa khóa`);
  const t = now();
  await db.batch([
    db.update(s.bookLocks).set({ unlocked_by: me.staff_id, unlocked_at: t, unlock_reason: req.reason, updated_at: t }).where(eq(s.bookLocks.id, lock.id)),
    auditStmt(db, { store_id: storeId, type: AuditType.BOOK_UNLOCK, at: t, staff: who(c), reason: req.reason, data: { kind: 'month', period: req.month } }),
  ]);
  return c.json({ ok: true });
});
