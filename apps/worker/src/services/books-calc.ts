/**
 * Tính toán Sổ sách (features/bookkeeping.md, data-model/entities.md BookEntry).
 *
 * Dòng auto `ban`, `coc`, `phiapp`, `hoantien`, `nguyenlieu`, `vanhanh` KHÔNG lưu — tính trực tiếp từ
 * payments / orders / expenses / raw_buys / ingredient_purchases (entities.md). Chênh lệch két (`chenhquy`)
 * tính từ shifts.diff nếu chưa có dòng lưu. Còn lại đọc từ book_entries.
 */
import { sql, type SQL } from 'drizzle-orm';
import type { DB } from '../db/client';

export const DAY_MS = 86_400_000;
const VN_OFFSET_MS = 25_200_000;

// ---------------------------------------------------------------- ngày tháng (chuỗi YYYY-MM-DD)
export const addDays = (d: string, n: number) => new Date(Date.parse(`${d}T00:00:00Z`) + n * DAY_MS).toISOString().slice(0, 10);
/** Số ngày từ a đến b, tính cả 2 đầu. */
export const spanDays = (a: string, b: string) => Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / DAY_MS) + 1;
export const daysInMonth = (m: string) => new Date(Date.UTC(Number(m.slice(0, 4)), Number(m.slice(5, 7)), 0)).getUTCDate();
export const monthStart = (m: string) => `${m}-01`;
export const monthEnd = (m: string) => `${m}-${String(daysInMonth(m)).padStart(2, '0')}`;
export const prevMonth = (m: string) => addDays(monthStart(m), -1).slice(0, 7);
export const nextMonth = (m: string) => addDays(monthEnd(m), 1).slice(0, 7);
export function monthsBetween(from: string, to: string): string[] {
  const out: string[] = [];
  for (let m = from.slice(0, 7); m <= to.slice(0, 7); m = nextMonth(m)) out.push(m);
  return out;
}
export const isDay = (v: unknown): v is string => typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v);
export const isMonth = (v: unknown): v is string => typeof v === 'string' && /^\d{4}-\d{2}$/.test(v);

/** Kỳ: Hôm nay | 7 ngày | Tháng này | Tháng trước | Tùy chọn (bookkeeping.md "So sánh kỳ trước"). */
export function resolvePeriod(q: { period?: string; from?: string; to?: string }, today: string): { from: string; to: string } {
  switch (q.period) {
    case 'today':
      return { from: today, to: today };
    case '7d':
      return { from: addDays(today, -6), to: today };
    case 'prev_month': {
      const m = prevMonth(today.slice(0, 7));
      return { from: monthStart(m), to: monthEnd(m) };
    }
    case 'custom':
      if (isDay(q.from) && isDay(q.to) && q.from <= q.to && spanDays(q.from, q.to) <= 400) return { from: q.from, to: q.to };
      return { from: today, to: today };
    case 'month':
    default:
      return { from: monthStart(today.slice(0, 7)), to: today };
  }
}
/** Kỳ trước cùng số ngày, ngay trước kỳ đang xem. */
export function previousPeriod(p: { from: string; to: string }) {
  const n = spanDays(p.from, p.to);
  const to = addDays(p.from, -1);
  return { from: addDays(to, -(n - 1)), to };
}

// ---------------------------------------------------------------- cửa hàng
export interface FixedCost {
  rent: number;
  salary: number;
  util: number;
  other: number;
}
export interface StoreBooks {
  id: string;
  name: string;
  locked_until: string | null;
  tax_vat: number;
  tax_pit: number;
  tax_threshold: number;
  tax_ex_app: boolean;
  tax_mode: 'all';
  app_fee: Record<string, number>;
  fixed: FixedCost;
  opening_cash: number | null;
  opening_bank: number | null;
  books_start: string | null;
}

function parseJson<T>(s: string | null | undefined, fallback: T): T {
  try {
    return s ? (JSON.parse(s) as T) : fallback;
  } catch {
    return fallback;
  }
}

export async function loadStore(db: DB, storeId: string): Promise<StoreBooks> {
  const rows = await db.all<Record<string, unknown>>(sql`SELECT * FROM stores WHERE id = ${storeId}`);
  const r = rows[0];
  if (!r) throw new Error('store not found');
  const f = parseJson<Partial<FixedCost> & { utility?: number }>(r.fixed_cost as string, {});
  return {
    id: r.id as string,
    name: r.name as string,
    locked_until: (r.locked_until as string | null) ?? null,
    tax_vat: Number(r.tax_vat ?? 30),
    tax_pit: Number(r.tax_pit ?? 15),
    tax_threshold: Number(r.tax_threshold ?? 1_000_000_000),
    tax_ex_app: Boolean(r.tax_ex_app),
    tax_mode: 'all' as const,
    app_fee: parseJson<Record<string, number>>(r.app_fee as string, { GrabFood: 250, ShopeeFood: 250 }),
    fixed: { rent: Number(f.rent ?? 0), salary: Number(f.salary ?? 0), util: Number(f.util ?? f.utility ?? 0), other: Number(f.other ?? 0) },
    opening_cash: r.opening_cash == null ? null : Number(r.opening_cash),
    opening_bank: r.opening_bank == null ? null : Number(r.opening_bank),
    books_start: (r.books_start as string | null) ?? null,
  };
}

/** Phí app mặc định khi nguồn không có trong Store.app_fee (delivery.md ~25%). */
const DEFAULT_APP_FEE = 250;
/** CASE o.source → phần nghìn phí app. */
export function feeCase(st: StoreBooks): SQL {
  const entries = Object.entries(st.app_fee).filter(([, v]) => Number.isFinite(v));
  if (!entries.length) return sql`${DEFAULT_APP_FEE}`;
  const parts = entries.map(([k, v]) => sql` WHEN ${k} THEN ${Math.round(v)}`);
  return sql`(CASE o.source${sql.join(parts, sql``)} ELSE ${DEFAULT_APP_FEE} END)`;
}

// ---------------------------------------------------------------- đơn đã bán
/** Ngày ghi doanh thu: đơn hẹn tính ngày thanh toán (closed_at), đơn khác tính ngày tạo. */
export const REVDAY = sql.raw(`(CASE WHEN o.type = 'preorder' AND o.closed_at IS NOT NULL THEN date((o.closed_at + ${VN_OFFSET_MS}) / 1000, 'unixepoch') ELSE o.business_date END)`);
/** Đơn đã bán: đã thu tiền, chưa hủy (bàn đang mở và đơn hẹn chưa trả không tính). */
export const SOLD = sql.raw(`o.status IN ('paid', 'ready', 'completed') AND NOT (o.type = 'preorder' AND o.closed_at IS NULL)`);
export const soldIn = (storeId: string, from: string, to: string) =>
  sql`o.store_id = ${storeId} AND o.business_date BETWEEN date(${from}, '-90 day') AND ${to} AND ${SOLD} AND ${REVDAY} BETWEEN ${from} AND ${to}`;

// ---------------------------------------------------------------- dòng sổ (bkLines)
export interface BookLine {
  id: string;
  day: string;
  grp: string;
  dir: 'in' | 'out';
  fund: 'cash' | 'bank' | 'app' | 'none';
  amount: number;
  descr: string;
  doc: string | null;
  src: 'auto' | 'manual' | 'adj' | 'transfer' | 'auto_saved';
  staff_id: string | null;
  at: number;
  period: string | null;
  pair_id: string | null;
  ref_type: string | null;
  ref_id: string | null;
  edited: number;
  deleted: number;
  /** Khóa ảnh chứng từ (phiếu chi, phiếu mua thịt sống, phiếu nhập NL) — không phải số chứng từ. */
  photo: string | null;
}

const COLS = 'id, day, grp, dir, fund, amount, descr, doc, src, staff_id, at, period, pair_id, ref_type, ref_id, edited, deleted, photo';

/**
 * Mọi nguồn dòng sổ trong [from, to] — mỗi nguồn 1 câu SELECT riêng.
 * D1 giới hạn số vế của UNION trong 1 câu (SQLite thường không giới hạn) → chạy từng vế rồi gộp ở JS.
 */
export function linesParts(st: StoreBooks, from: string, to: string): SQL[] {
  const S = st.id;
  return [
    sql`SELECT p.id AS id, p.business_date AS day,
  CASE WHEN p.is_refund = 1 THEN 'hoantien' WHEN p.is_deposit = 1 THEN 'coc' ELSE 'ban' END AS grp,
  CASE WHEN p.is_refund = 1 OR p.amount < 0 THEN 'out' ELSE 'in' END AS dir,
  CASE p.method WHEN 'cash' THEN 'cash' WHEN 'cod' THEN 'cash' WHEN 'app' THEN 'app' ELSE 'bank' END AS fund,
  abs(p.amount) AS amount,
  CASE WHEN p.is_refund = 1 THEN 'Hoàn tiền đơn #' WHEN p.is_deposit = 1 THEN 'Cọc đơn hẹn #' ELSE 'Đơn #' END || o.code || coalesce(' · ' || o.source, '') AS descr,
  p.bank_ref AS doc, 'auto' AS src, p.staff_id AS staff_id, p.created_at AS at, NULL AS period, NULL AS pair_id, 'order' AS ref_type, p.order_id AS ref_id, 0 AS edited, 0 AS deleted, NULL AS photo
FROM payments p JOIN orders o ON o.id = p.order_id
WHERE p.store_id = ${S} AND p.business_date BETWEEN ${from} AND ${to} AND p.amount <> 0`,
    sql`SELECT 'fee:' || o.id, o.business_date, 'phiapp', 'out', 'none', (o.total * ${feeCase(st)}) / 1000,
  'Phí app ước tính #' || o.code || ' · ' || coalesce(o.source, ''), o.app_code, 'auto', o.staff_id, o.created_at, NULL, NULL, 'order', o.id, 0, 0, NULL
FROM orders o
WHERE o.store_id = ${S} AND o.business_date BETWEEN ${from} AND ${to} AND o.type = 'delivery' AND o.status <> 'void'`,
    sql`SELECT 'disc:' || o.id, o.business_date, 'giamgia', 'out', 'none', (o.discount + o.points_discount),
  'Giảm giá đơn #' || o.code || coalesce(' · ' || o.discount_label, ''), NULL, 'auto', o.staff_id, o.created_at, NULL, NULL, 'order', o.id, 0, 0, NULL
FROM orders o
WHERE o.store_id = ${S} AND o.business_date BETWEEN ${from} AND ${to} AND ${SOLD} AND (o.discount + o.points_discount) > 0`,
    sql`SELECT e.id, e.business_date,
  CASE WHEN e.ref_type = 'debt_pay' THEN 'trano'
       WHEN e.ref_type IN ('raw_buy', 'ingredient_purchase') OR e.category IN ('nhapthit', 'nhapphu') THEN 'nguyenlieu'
       WHEN e.category = 'luong' THEN 'luong'
       WHEN e.category = 'dien' THEN 'diennuoc'
       WHEN e.category = 'khac' THEN 'khac'
       ELSE 'vanhanh' END,
  'out', e.source, e.amount, e.description, NULL, 'auto', e.staff_id, e.created_at, NULL, NULL, 'expense', e.id, 0, 0, e.photo
FROM expenses e
WHERE e.store_id = ${S} AND e.business_date BETWEEN ${from} AND ${to} AND e.status IN ('done', 'approved') AND e.voided_at IS NULL`,
    sql`SELECT r.id, r.business_date, 'nguyenlieu', 'out', r.payment, r.amount, 'Mua thịt sống · ' || r.supplier || ' · ' || r.con || ' con', NULL, 'auto', r.staff_id, r.created_at, NULL, NULL, 'raw_buy', r.id, 0, 0, r.photo
FROM raw_buys r
WHERE r.store_id = ${S} AND r.business_date BETWEEN ${from} AND ${to} AND r.void = 0 AND r.payment IN ('cash', 'bank')
  AND NOT EXISTS (SELECT 1 FROM expenses e2 WHERE e2.store_id = r.store_id AND e2.ref_type = 'raw_buy' AND e2.ref_id = r.id)`,
    sql`SELECT i.id, i.business_date, 'nguyenlieu', 'out', i.payment, i.total, 'Nhập nguyên liệu · ' || i.supplier, NULL, 'auto', i.staff_id, i.created_at, NULL, NULL, 'ingredient_purchase', i.id, 0, 0, i.photo
FROM ingredient_purchases i
WHERE i.store_id = ${S} AND i.business_date BETWEEN ${from} AND ${to} AND i.void = 0 AND i.payment IN ('cash', 'bank')
  AND NOT EXISTS (SELECT 1 FROM expenses e3 WHERE e3.store_id = i.store_id AND e3.ref_type = 'ingredient_purchase' AND e3.ref_id IN (i.id, i.batch_id))`,
    sql`SELECT 'shift:' || sh.id, sh.business_date, 'chenhquy', CASE WHEN sh.diff > 0 THEN 'in' ELSE 'out' END, 'cash', abs(sh.diff),
  'Chênh lệch két khi chốt ' || sh.name, NULL, 'auto', sh.closed_by, sh.closed_at, NULL, NULL, 'shift', sh.id, 0, 0, NULL
FROM shifts sh
WHERE sh.store_id = ${S} AND sh.business_date BETWEEN ${from} AND ${to} AND sh.closed_at IS NOT NULL AND coalesce(sh.diff, 0) <> 0
  AND NOT EXISTS (SELECT 1 FROM book_entries b2 WHERE b2.store_id = sh.store_id AND b2.ref_type = 'shift' AND b2.ref_id = sh.id AND b2."group" = 'chenhquy')`,
    sql`SELECT b.id, b.day, b."group", b.direction, b.fund, b.amount, b.description, b.doc, b.source, b.staff_id, b.created_at, b.period, b.pair_id, b.ref_type, b.ref_id, b.edited, b.deleted, NULL
FROM book_entries b
WHERE b.store_id = ${S} AND b.day BETWEEN ${from} AND ${to}`
  ];
}

/** Đặt tên cột cho 1 vế (vế 2..7 viết theo vị trí cột). */
const named = (p: SQL) => sql`WITH t(${sql.raw(COLS)}) AS (${p}) `;

export async function listLines(db: DB, st: StoreBooks, from: string, to: string): Promise<BookLine[]> {
  const chunks = await Promise.all(linesParts(st, from, to).map((p) => db.all<BookLine>(sql`${named(p)}SELECT ${sql.raw(COLS)} FROM t ORDER BY day DESC, at DESC LIMIT 3000`)));
  return chunks
    .flat()
    .map((r) => ({ ...r, amount: Number(r.amount) }))
    .sort((x, y) => (x.day === y.day ? Number(y.at) - Number(x.at) : x.day < y.day ? 1 : -1))
    .slice(0, 3000);
}

/** Tổng thu/chi theo nhóm (bỏ dòng đã xóa). */
export async function groupSums(db: DB, st: StoreBooks, from: string, to: string) {
  const chunks = await Promise.all(
    linesParts(st, from, to).map((p) => db.all<{ grp: string; dir: string; total: number }>(sql`${named(p)}SELECT grp, dir, sum(amount) AS total FROM t WHERE deleted = 0 GROUP BY grp, dir`)),
  );
  const m: Record<string, { in: number; out: number }> = {};
  for (const r of chunks.flat()) {
    const g = (m[r.grp] ??= { in: 0, out: 0 });
    g[r.dir === 'in' ? 'in' : 'out'] += Number(r.total);
  }
  return m;
}

const EARLIEST = '2000-01-01';

/** Số dư theo sổ của các quỹ tính đến hết ngày `upto` (Số dư đầu + thu − chi từ ngày bắt đầu dùng sổ). */
export async function fundBalances(db: DB, st: StoreBooks, upto: string): Promise<{ cash: number; bank: number; app: number }> {
  const start = st.books_start ?? EARLIEST;
  const out = { cash: st.opening_cash ?? 0, bank: st.opening_bank ?? 0, app: 0 };
  if (upto < start) return out;
  const chunks = await Promise.all(
    linesParts(st, start, upto).map((p) => db.all<{ fund: string; dir: string; total: number }>(sql`${named(p)}SELECT fund, dir, sum(amount) AS total FROM t WHERE deleted = 0 AND fund <> 'none' GROUP BY fund, dir`)),
  );
  for (const r of chunks.flat()) {
    if (r.fund !== 'cash' && r.fund !== 'bank' && r.fund !== 'app') continue;
    out[r.fund] += (r.dir === 'in' ? 1 : -1) * Number(r.total);
  }
  return out;
}

// ---------------------------------------------------------------- khóa sổ
export async function lockState(db: DB, st: StoreBooks) {
  const months = await db.all<{ period: string }>(
    sql`SELECT period FROM book_locks WHERE store_id = ${st.id} AND kind = 'month' AND unlocked_at IS NULL`,
  );
  const set = new Set(months.map((m) => m.period));
  return {
    locked_until: st.locked_until,
    months: [...set].sort(),
    isLocked: (day: string) => set.has(day.slice(0, 7)) || (st.locked_until != null && day <= st.locked_until),
  };
}

// ---------------------------------------------------------------- kết quả kinh doanh (bkPL)
export interface PL {
  from: string;
  to: string;
  days: number;
  revenue: number;
  orders: number;
  /** Giảm giá KM + điểm (giảm trừ DT). */
  giamgia: number;
  /** Hoàn tiền khách (giảm trừ DT). */
  hoantien: number;
  app_revenue: number;
  app_fee: number;
  other_income: number;
  adj_in: number;
  net_revenue: number;
  exempt: boolean;
  cogs_meat: number;
  cogs_waste: number;
  cogs_ingredients: number;
  cogs_side: number;
  cogs: number;
  gross: number;
  opex: { vanhanh: number; luong: number; matbang: number; diennuoc: number; khac: number; depreciation: number; fund_diff: number; adj_out: number };
  opex_total: number;
  profit_before_tax: number;
  taxable_revenue: number;
  tax: number;
  profit_after_tax: number;
  /** Phần chi phí cố định đang tạm phân bổ theo ngày (chưa ghi thực chi). */
  estimated: string[];
  channels: Record<string, { orders: number; revenue: number }>;
  purchases: { raw: number; meat_expense: number; ingredients: number };
  meat_by_product: Array<{ product_id: string; name: string; sold_g: number; waste_g: number; cost: number }>;
  /**
   * Giá vốn tách theo thành phần (tab Kết quả, dòng con dưới "Giá vốn"):
   * thịt đã bán theo từng thành phẩm; nguyên liệu theo từng nguyên liệu (tiền nhập trong kỳ) + nhập phụ ghi ở Sổ chi;
   * thịt hao: bỏ đi (phiếu bỏ/hỏng + bỏ khi chốt kho), NV ăn ca, hao hụt khi chốt kho.
   */
  cogs_breakdown: {
    meat: Array<{ product_id: string; name: string; amount: number }>;
    ingredients: Array<{ key: string; name: string; amount: number }>;
    waste: { discard: number; meal: number; shrink: number };
    side_cost: number;
  };
  /** Nhóm chi phí cố định có tháng đã ghi thực chi trong kỳ. */
  actual: string[];
}

interface ProductCost {
  id: string;
  name: string;
  cost: number;
}

/** Doanh thu trong [from, to] (dùng kiểm tra miễn thuế: DT năm < threshold). */
async function revenueBetween(db: DB, storeId: string, from: string, to: string, exApp: boolean) {
  if (to < from) return 0;
  const r = await db.all<{ total: number }>(
    sql`SELECT coalesce(sum(o.total), 0) AS total FROM orders o WHERE ${soldIn(storeId, from, to)} ${exApp ? sql`AND o.type <> 'delivery'` : sql``}`,
  );
  return Number(r[0]?.total ?? 0);
}

export async function computePL(db: DB, st: StoreBooks, from: string, to: string): Promise<PL> {
  const S = st.id;
  const days = spanDays(from, to);
  const months = monthsBetween(from, to);
  const mFrom = months[0]!;
  const mTo = months[months.length - 1]!;
  const [chan, meat, logs, counts, ingBuy, rawBuy, exps, groups, bookFixed, expFixed, assets, prods, sideCostRows] = await Promise.all([
    db.all<{ channel: string; n: number; subtotal: number; total: number; disc: number }>(
      sql`SELECT o.channel AS channel, count(*) AS n, coalesce(sum(o.subtotal), 0) AS subtotal, coalesce(sum(o.total), 0) AS total, coalesce(sum(o.discount + o.points_discount), 0) AS disc FROM orders o WHERE ${soldIn(S, from, to)} GROUP BY o.channel`,
    ),
    db.all<{ pid: string; grams: number }>(
      sql`SELECT us.product_id AS pid, sum(oi.qty * us.grams) AS grams
          FROM order_items oi JOIN orders o ON o.id = oi.order_id
          JOIN unit_stock us ON us.store_id = oi.store_id AND us.unit_id = oi.unit_id
          WHERE ${soldIn(S, from, to)} AND oi.status <> 'void' GROUP BY us.product_id`,
    ),
    db.all<{ pid: string; type: string; grams: number }>(
      sql`SELECT product_id AS pid, type, sum(qty) AS grams FROM stock_logs
          WHERE store_id = ${S} AND business_date BETWEEN ${from} AND ${to} AND void = 0 AND type IN ('out', 'meal') GROUP BY product_id, type`,
    ),
    db.all<{ pid: string; discard: number; shrink: number }>(
      sql`SELECT product_id AS pid, sum(discard_qty) AS discard, sum(CASE WHEN variance > 0 THEN variance ELSE 0 END) AS shrink FROM stock_counts
          WHERE store_id = ${S} AND business_date BETWEEN ${from} AND ${to} GROUP BY product_id`,
    ),
    db.all<{ iid: string; name: string | null; total: number }>(
      sql`SELECT ip.ingredient_id AS iid, max(i.name) AS name, coalesce(sum(ip.total), 0) AS total FROM ingredient_purchases ip
          LEFT JOIN ingredients i ON i.store_id = ip.store_id AND i.id = ip.ingredient_id
          WHERE ip.store_id = ${S} AND ip.business_date BETWEEN ${from} AND ${to} AND ip.void = 0 GROUP BY ip.ingredient_id`,
    ),
    db.all<{ total: number }>(sql`SELECT coalesce(sum(amount), 0) AS total FROM raw_buys WHERE store_id = ${S} AND business_date BETWEEN ${from} AND ${to} AND void = 0`),
    db.all<{ category: string; total: number }>(
      sql`SELECT category, coalesce(sum(amount), 0) AS total FROM expenses
          WHERE store_id = ${S} AND business_date BETWEEN ${from} AND ${to} AND status IN ('done', 'approved') AND voided_at IS NULL AND ref_type IS NULL
            AND category IN ('nhapthit', 'nhapphu') GROUP BY category`,
    ),
    groupSums(db, st, from, to),
    db.all<{ g: string; m: string; amt: number }>(
      sql`SELECT "group" AS g, coalesce(period, substr(day, 1, 7)) AS m, sum(CASE WHEN direction = 'out' THEN amount ELSE -amount END) AS amt
          FROM book_entries WHERE store_id = ${S} AND deleted = 0 AND "group" IN ('luong', 'matbang', 'diennuoc')
            AND coalesce(period, substr(day, 1, 7)) BETWEEN ${mFrom} AND ${mTo} GROUP BY 1, 2`,
    ),
    db.all<{ g: string; m: string; amt: number }>(
      sql`SELECT CASE category WHEN 'luong' THEN 'luong' ELSE 'diennuoc' END AS g, substr(business_date, 1, 7) AS m, sum(amount) AS amt
          FROM expenses WHERE store_id = ${S} AND category IN ('luong', 'dien') AND status IN ('done', 'approved') AND voided_at IS NULL AND ref_type IS NULL
            AND business_date BETWEEN ${monthStart(mFrom)} AND ${monthEnd(mTo)} GROUP BY 1, 2`,
    ),
    db.all<{ price: number; months: number; bought_on: string; active: number }>(sql`SELECT price, months, bought_on, active FROM assets WHERE store_id = ${S}`),
    db.all<ProductCost>(sql`SELECT id, name, cost FROM finished_products WHERE store_id = ${S}`),
    db.all<{ total: number }>(
      sql`SELECT coalesce(sum(oi.qty * us.side_cost), 0) AS total
          FROM order_items oi JOIN orders o ON o.id = oi.order_id
          JOIN unit_stock us ON us.store_id = oi.store_id AND us.unit_id = oi.unit_id
          WHERE ${soldIn(S, from, to)} AND oi.status <> 'void'`,
    ),
  ]);

  const channels: PL['channels'] = {};
  let revenue = 0;
  let giamgiaTotal = 0;
  let orders = 0;
  for (const c of chan) {
    channels[c.channel] = { orders: Number(c.n), revenue: Number(c.total) };
    revenue += Number(c.subtotal);
    giamgiaTotal += Number(c.disc);
    orders += Number(c.n);
  }
  const appRevenue = channels.delivery?.revenue ?? 0;

  // Giá vốn thịt = gram bán × giá vốn/kg; hàng bỏ, NV ăn, hao hụt (chốt kho) cũng tính theo giá vốn.
  const byProd = new Map<string, { sold: number; discard: number; meal: number; shrink: number }>();
  const bp = (id: string) => byProd.get(id) ?? (byProd.set(id, { sold: 0, discard: 0, meal: 0, shrink: 0 }), byProd.get(id)!);
  for (const r of meat) bp(r.pid).sold += Number(r.grams);
  for (const r of logs) bp(r.pid)[r.type === 'meal' ? 'meal' : 'discard'] += Number(r.grams);
  for (const r of counts) {
    bp(r.pid).discard += Number(r.discard);
    bp(r.pid).shrink += Number(r.shrink);
  }
  let cogsMeat = 0;
  let cogsWaste = 0;
  const meatByProduct: PL['meat_by_product'] = [];
  const waste = { discard: 0, meal: 0, shrink: 0 };
  const meatRows: PL['cogs_breakdown']['meat'] = [];
  for (const [pid, v] of byProd) {
    const p = prods.find((x) => x.id === pid);
    const cost = Number(p?.cost ?? 0);
    const g2v = (g: number) => Math.round((g * cost) / 1000);
    const sc = g2v(v.sold);
    const parts = { discard: g2v(v.discard), meal: g2v(v.meal), shrink: g2v(v.shrink) };
    const wc = parts.discard + parts.meal + parts.shrink;
    waste.discard += parts.discard;
    waste.meal += parts.meal;
    waste.shrink += parts.shrink;
    cogsMeat += sc;
    cogsWaste += wc;
    meatByProduct.push({ product_id: pid, name: p?.name ?? pid, sold_g: v.sold, waste_g: v.discard + v.meal + v.shrink, cost: sc + wc });
    if (sc) meatRows.push({ product_id: pid, name: p?.name ?? pid, amount: sc });
  }
  meatRows.sort((a, b) => b.amount - a.amount);
  const expBy = Object.fromEntries(exps.map((e) => [e.category, Number(e.total)]));
  const ingRows: PL['cogs_breakdown']['ingredients'] = ingBuy
    .map((r) => ({ key: r.iid, name: r.name ?? r.iid, amount: Number(r.total) }))
    .filter((r) => r.amount)
    .sort((a, b) => b.amount - a.amount);
  if (expBy.nhapphu) ingRows.push({ key: 'nhapphu', name: 'Nhập nguyên liệu ghi ở Sổ chi', amount: expBy.nhapphu });
  const cogsIng = ingRows.reduce((a, r) => a + r.amount, 0);
  const cogsSide = Number(sideCostRows[0]?.total ?? 0);
  const cogs = cogsMeat + cogsWaste + cogsIng + cogsSide;

  const g = (k: string) => groups[k] ?? { in: 0, out: 0 };
  const appFee = g('phiapp').out - g('phiapp').in;
  const hoantienAmt = g('hoantien').out - g('hoantien').in;
  const otherIncome = g('thukhac').in - g('thukhac').out;
  const adjIn = g('dieuchinh').in;
  const adjOut = g('dieuchinh').out;
  const netRevenue = revenue - giamgiaTotal - hoantienAmt - appFee + otherIncome + adjIn;
  const gross = netRevenue - cogs;

  // Chi phí cố định: tháng đã ghi thực chi → dùng số thực; chưa ghi → tạm phân bổ theo ngày.
  const actual = new Map<string, number>();
  for (const r of [...bookFixed, ...expFixed]) actual.set(`${r.g}|${r.m}`, (actual.get(`${r.g}|${r.m}`) ?? 0) + Number(r.amt));
  const FIX: Array<[keyof PL['opex'], keyof FixedCost]> = [
    ['luong', 'salary'],
    ['matbang', 'rent'],
    ['diennuoc', 'util'],
  ];
  const fixedVals: Record<string, number> = { luong: 0, matbang: 0, diennuoc: 0 };
  const estimated = new Set<string>();
  const actualUsed = new Set<string>();
  let otherFixed = 0;
  let depreciation = 0;
  for (const m of months) {
    const a = m === mFrom ? from : monthStart(m);
    const b = m === mTo ? to : monthEnd(m);
    const share = spanDays(a, b) / daysInMonth(m);
    for (const [grp, key] of FIX) {
      const act = actual.get(`${grp}|${m}`);
      if (act && act > 0) {
        fixedVals[grp]! += act * share;
        actualUsed.add(grp);
      } else {
        fixedVals[grp]! += st.fixed[key] * share;
        if (st.fixed[key] > 0) estimated.add(grp);
      }
    }
    otherFixed += st.fixed.other * share;
    // Khấu hao đường thẳng: giá ÷ số tháng, từ tháng mua, trong `months` tháng.
    for (const as of assets) {
      if (!as.active || !as.months) continue;
      const start = as.bought_on.slice(0, 7);
      const idx = (Number(m.slice(0, 4)) - Number(start.slice(0, 4))) * 12 + (Number(m.slice(5, 7)) - Number(start.slice(5, 7)));
      if (idx < 0 || idx >= as.months) continue;
      depreciation += (as.price / as.months) * share;
    }
  }
  const opex = {
    vanhanh: g('vanhanh').out - g('vanhanh').in,
    luong: Math.round(fixedVals.luong!),
    matbang: Math.round(fixedVals.matbang!),
    diennuoc: Math.round(fixedVals.diennuoc!),
    khac: g('khac').out - g('khac').in + Math.round(otherFixed),
    depreciation: Math.round(depreciation),
    // Thiếu quỹ = chi phí (+), thừa quỹ / NV bồi thường giảm chi phí.
    fund_diff: g('chenhquy').out - g('chenhquy').in - g('boithuong').in,
    adj_out: adjOut,
  };
  if (st.fixed.other > 0) estimated.add('khac');
  if (g('khac').out - g('khac').in > 0) actualUsed.add('khac');
  const opexTotal = Object.values(opex).reduce((a, b) => a + b, 0);
  const pbt = gross - opexTotal;

  // Thuế ước tính: DT năm < threshold → miễn thuế; ≥ threshold → (GTGT + TNCN) × DT chịu thuế.
  const taxRev = revenue - (st.tax_ex_app ? appRevenue : 0);
  const y0 = `${from.slice(0, 4)}-01-01`;
  const annualRev = await revenueBetween(db, S, y0, to, st.tax_ex_app);
  const exempt = annualRev < st.tax_threshold;
  const taxable = exempt ? 0 : taxRev;
  const tax = Math.round((taxable * (st.tax_vat + st.tax_pit)) / 1000);

  return {
    from,
    to,
    days,
    revenue,
    orders,
    giamgia: giamgiaTotal,
    hoantien: hoantienAmt,
    app_revenue: appRevenue,
    app_fee: appFee,
    other_income: otherIncome,
    adj_in: adjIn,
    net_revenue: netRevenue,
    exempt,
    cogs_meat: cogsMeat,
    cogs_waste: cogsWaste,
    cogs_ingredients: cogsIng,
    cogs_side: cogsSide,
    cogs,
    gross,
    opex,
    opex_total: opexTotal,
    profit_before_tax: pbt,
    taxable_revenue: taxable,
    tax,
    profit_after_tax: pbt - tax,
    estimated: [...estimated],
    channels,
    purchases: { raw: Number(rawBuy[0]?.total ?? 0), meat_expense: expBy.nhapthit ?? 0, ingredients: cogsIng },
    meat_by_product: meatByProduct,
    cogs_breakdown: { meat: meatRows, ingredients: ingRows, waste, side_cost: cogsSide },
    actual: [...actualUsed],
  };
}

/** Công nợ app theo nguồn: đơn app − phí ước tính − số app đã trả − app trừ thêm (bookkeeping.md mục 4). */
export async function appReceivables(db: DB, st: StoreBooks) {
  const S = st.id;
  const [sales, fees, settled] = await Promise.all([
    db.all<{ source: string; total: number }>(
      sql`SELECT coalesce(o.source, '') AS source, coalesce(sum(p.amount), 0) AS total FROM payments p JOIN orders o ON o.id = p.order_id
          WHERE p.store_id = ${S} AND p.method = 'app' GROUP BY 1`,
    ),
    db.all<{ source: string; total: number }>(
      sql`SELECT coalesce(o.source, '') AS source, coalesce(sum((o.total * ${feeCase(st)}) / 1000), 0) AS total FROM orders o
          WHERE o.store_id = ${S} AND o.type = 'delivery' AND o.status <> 'void' GROUP BY 1`,
    ),
    db.all<{ source: string; grp: string; total: number }>(
      sql`SELECT coalesce(ref_id, '') AS source, "group" AS grp, coalesce(sum(amount), 0) AS total FROM book_entries
          WHERE store_id = ${S} AND deleted = 0 AND ref_type = 'app_settle' GROUP BY 1, 2`,
    ),
  ]);
  const sources = new Set([...sales.map((x) => x.source), ...Object.keys(st.app_fee)]);
  return [...sources]
    .filter(Boolean)
    .map((source) => {
      const sale = Number(sales.find((x) => x.source === source)?.total ?? 0);
      const fee = Number(fees.find((x) => x.source === source)?.total ?? 0);
      const paid = Number(settled.find((x) => x.source === source && x.grp === 'appve')?.total ?? 0);
      const extra = Number(settled.find((x) => x.source === source && x.grp === 'phiapp')?.total ?? 0);
      return { source, sales: sale, est_fee: fee, paid, extra_fee: extra, outstanding: sale - fee - paid - extra };
    });
}

/**
 * Lãi gộp từng ngày (bảng "Theo ngày", hộp "Chi tiết: Lãi gộp / Giá vốn"):
 * doanh thu − phí app ước tính − giá vốn (thịt bán + thịt hao theo giá vốn/kg + tiền nhập NL trong ngày).
 * Cùng cách tính với computePL, chưa gồm thu khác / điều chỉnh / phí app trừ thêm (ghi theo kỳ, không theo ngày bán).
 */
export async function dailyGross(db: DB, st: StoreBooks, from: string, to: string) {
  const S = st.id;
  const [rev, fee, meat, logs, counts, ing, exps, prods, sideByDay] = await Promise.all([
    db.all<{ day: string; subtotal: number; disc: number }>(sql`SELECT ${REVDAY} AS day, coalesce(sum(o.subtotal), 0) AS subtotal, coalesce(sum(o.discount + o.points_discount), 0) AS disc FROM orders o WHERE ${soldIn(S, from, to)} GROUP BY 1`),
    db.all<{ day: string; total: number }>(
      sql`SELECT o.business_date AS day, coalesce(sum((o.total * ${feeCase(st)}) / 1000), 0) AS total FROM orders o
          WHERE o.store_id = ${S} AND o.business_date BETWEEN ${from} AND ${to} AND o.type = 'delivery' AND o.status <> 'void' GROUP BY 1`,
    ),
    db.all<{ day: string; pid: string; grams: number }>(
      sql`SELECT ${REVDAY} AS day, us.product_id AS pid, sum(oi.qty * us.grams) AS grams
          FROM order_items oi JOIN orders o ON o.id = oi.order_id JOIN unit_stock us ON us.store_id = oi.store_id AND us.unit_id = oi.unit_id
          WHERE ${soldIn(S, from, to)} AND oi.status <> 'void' GROUP BY 1, 2`,
    ),
    db.all<{ day: string; pid: string; grams: number }>(
      sql`SELECT business_date AS day, product_id AS pid, sum(qty) AS grams FROM stock_logs
          WHERE store_id = ${S} AND business_date BETWEEN ${from} AND ${to} AND void = 0 AND type IN ('out', 'meal') GROUP BY 1, 2`,
    ),
    db.all<{ day: string; pid: string; grams: number }>(
      sql`SELECT business_date AS day, product_id AS pid, sum(discard_qty + CASE WHEN variance > 0 THEN variance ELSE 0 END) AS grams FROM stock_counts
          WHERE store_id = ${S} AND business_date BETWEEN ${from} AND ${to} GROUP BY 1, 2`,
    ),
    db.all<{ day: string; total: number }>(
      sql`SELECT business_date AS day, coalesce(sum(total), 0) AS total FROM ingredient_purchases WHERE store_id = ${S} AND business_date BETWEEN ${from} AND ${to} AND void = 0 GROUP BY 1`,
    ),
    db.all<{ day: string; total: number }>(
      sql`SELECT business_date AS day, coalesce(sum(amount), 0) AS total FROM expenses
          WHERE store_id = ${S} AND business_date BETWEEN ${from} AND ${to} AND status IN ('done', 'approved') AND voided_at IS NULL AND ref_type IS NULL AND category = 'nhapphu' GROUP BY 1`,
    ),
    db.all<ProductCost>(sql`SELECT id, name, cost FROM finished_products WHERE store_id = ${S}`),
    db.all<{ day: string; total: number }>(
      sql`SELECT ${REVDAY} AS day, coalesce(sum(oi.qty * us.side_cost), 0) AS total
          FROM order_items oi JOIN orders o ON o.id = oi.order_id
          JOIN unit_stock us ON us.store_id = oi.store_id AND us.unit_id = oi.unit_id
          WHERE ${soldIn(S, from, to)} AND oi.status <> 'void' GROUP BY 1`,
    ),
  ]);
  const cost = new Map(prods.map((p) => [p.id, Number(p.cost)]));
  const out = new Map<string, { revenue: number; giamgia: number; app_fee: number; cogs: number; gross: number }>();
  const at = (d: string) => out.get(d) ?? (out.set(d, { revenue: 0, giamgia: 0, app_fee: 0, cogs: 0, gross: 0 }), out.get(d)!);
  for (const r of rev) { at(r.day).revenue += Number(r.subtotal); at(r.day).giamgia += Number(r.disc); }
  for (const r of fee) at(r.day).app_fee += Number(r.total);
  for (const r of [...meat, ...logs, ...counts]) at(r.day).cogs += Math.round((Number(r.grams) * (cost.get(r.pid) ?? 0)) / 1000);
  for (const r of [...ing, ...exps]) at(r.day).cogs += Number(r.total);
  for (const r of sideByDay) at(r.day).cogs += Number(r.total);
  for (const v of out.values()) v.gross = v.revenue - v.giamgia - v.app_fee - v.cogs;
  return out;
}
