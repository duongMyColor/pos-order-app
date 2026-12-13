/**
 * Phần dùng chung khi tạo / thêm món / thanh toán đơn (features/pos-order.md, payment.md,
 * promotions.md, inventory.md, ui/printing.md). Mọi giá tính lại ở server (BTECH-04).
 */
import { and, eq, inArray, sql } from 'drizzle-orm';
import {
  computeTotals,
  ErrorCode,
  formatWeight,
  POINTS,
  sameLineKey,
  uuidv7,
  type CartLine,
  type OrderChannel,
  type OrderTotals,
} from '@pos/shared';
import type { DB } from '../db/client';
import { schema } from '../db/client';
import { err } from '../lib/http';
import { pricingHelpers, unitPriceFor, unitSellable, type Catalog } from './catalog';
import type { PrintJobMsg } from './hub';
import { buildKitchen, buildReceipt, type ReceiptData, type ReceiptLine } from './print';

const s = schema;

export type Line = CartLine & { station_id: string | null; stock: Array<{ product_id: string; grams: number }>; gift?: boolean };

export interface LineInput {
  id: string;
  item_id: string;
  unit_id: string;
  qty: number;
  option_ids: string[];
  note: string;
}

/** Dựng dòng theo menu server; giá theo nguồn đơn (ChannelPrice). Gộp dòng trùng (pos-order.md bước 6). */
export function resolveLines(catalog: Catalog, input: LineInput[], opts: { offline: boolean; source?: string | null }): Line[] {
  const lines: Line[] = [];
  for (const l of input) {
    const unit = catalog.units.find((u) => u.id === l.unit_id && u.item_id === l.item_id);
    const item = catalog.items.find((i) => i.id === l.item_id);
    if (!unit || !item) throw err.rule(ErrorCode.ITEM_UNAVAILABLE, 'Món không còn trong menu', { line: l.id });
    if (!opts.offline && !unitSellable(unit, item, catalog.stock)) {
      throw err.rule(ErrorCode.ITEM_UNAVAILABLE, `${item.name} đã hết`, { line: l.id });
    }
    const chosen = l.option_ids.map((oid) => {
      const o = catalog.options.find((x) => x.id === oid);
      if (!o || !item.option_group_ids.includes(o.group_id)) throw err.bad(`Tùy chọn không hợp lệ cho ${item.name}`);
      return o;
    });
    for (const g of catalog.option_groups.filter((g) => !g.multi)) {
      if (chosen.filter((o) => o.group_id === g.id).length > 1) throw err.bad(`${g.name}: chỉ chọn 1`);
    }
    lines.push({
      id: l.id,
      item_id: item.id,
      unit_id: unit.id,
      item_name: item.name,
      unit_name: unit.name,
      qty: l.qty,
      unit_price: unitPriceFor(unit, opts.source),
      options: chosen.map((o) => ({ id: o.id, name: o.name, extra_price: o.extra_price })),
      note: l.note.trim(),
      station_id: item.station_id,
      stock: unit.stock,
    });
  }
  const merged = new Map<string, Line>();
  for (const l of lines) {
    const k = sameLineKey(l);
    const prev = merged.get(k);
    if (prev) prev.qty += l.qty;
    else merged.set(k, { ...l });
  }
  return [...merged.values()];
}

/** Số lần khách đã dùng từng KM có giới hạn lượt/khách (promotions.md "Giới hạn"). */
export async function customerPromoUses(db: DB, storeId: string, customerId: string | null | undefined, catalog: Catalog): Promise<Record<string, number>> {
  const limited = catalog.promotions.filter((p) => p.per_customer != null).map((p) => p.id);
  if (!customerId || !limited.length) return {};
  const rows = await db
    .select({ ref: s.orders.discount_ref, n: sql<number>`count(*)` })
    .from(s.orders)
    .where(and(eq(s.orders.store_id, storeId), eq(s.orders.customer_id, customerId), inArray(s.orders.discount_ref, limited), sql`${s.orders.status} <> 'void'`))
    .groupBy(s.orders.discount_ref)
    .all();
  return Object.fromEntries(rows.map((r) => [r.ref ?? '', r.n]));
}

export interface PricingInput {
  at: number;
  channel: OrderChannel;
  source?: string | null;
  customer: { total_points: number; used_points: number; visits: number } | null;
  /** OFF-01: mất mạng thì không đổi điểm. */
  allowRedeem: boolean;
  milestoneGiftPrice: number | null;
  promoUses: Record<string, number>;
}

/** Tính tiền + thêm dòng món tặng 0₫ (vẫn gửi bếp, vẫn trừ kho). */
export function priceLines(catalog: Catalog, lines: Line[], p: PricingInput): { totals: OrderTotals; giftLines: Line[] } {
  const totals = computeTotals(lines, {
    at: p.at,
    channel: p.channel,
    promotions: catalog.promotions,
    customer: p.customer ? { available_points: p.allowRedeem ? p.customer.total_points - p.customer.used_points : 0, visits: p.customer.visits } : null,
    milestoneGiftPrice: p.milestoneGiftPrice,
    customerPromoUses: p.promoUses,
    ...pricingHelpers(catalog, p.source),
  });
  const giftLines: Line[] = (totals.discount?.gift_lines ?? []).map((g) => {
    const unit = catalog.units.find((u) => u.id === g.unit_id)!;
    const item = catalog.items.find((i) => i.id === g.item_id)!;
    return {
      id: uuidv7(p.at),
      item_id: g.item_id,
      unit_id: g.unit_id,
      item_name: g.item_name,
      unit_name: g.unit_name,
      qty: g.qty,
      unit_price: 0,
      options: [],
      note: 'KM tặng',
      station_id: item.station_id,
      stock: unit.stock,
      gift: true,
    };
  });
  return { totals, giftLines };
}

export function milestoneGiftPrice(catalog: Catalog, giftItemId: string | null): number | null {
  if (!giftItemId) return null;
  const item = catalog.items.find((i) => i.id === giftItemId);
  return catalog.units.find((u) => u.id === item?.default_unit_id)?.price ?? null;
}

/** Gram cần trừ theo thành phẩm (inventory.md "Tự động trừ khi bán"). */
export function stockNeed(lines: Line[]): Map<string, number> {
  const need = new Map<string, number>();
  for (const l of lines) for (const x of l.stock) need.set(x.product_id, (need.get(x.product_id) ?? 0) + x.grams * l.qty);
  return need;
}

export function assertStock(catalog: Catalog, need: Map<string, number>) {
  for (const [pid, grams] of need) {
    const prod = catalog.stock.find((x) => x.id === pid);
    if (!prod || prod.qty < grams) {
      throw err.rule('STOCK_NOT_ENOUGH', `${prod?.name ?? pid} chỉ còn ${formatWeight(Math.max(0, prod?.qty ?? 0))}`, { product_id: pid, qty: prod?.qty ?? 0 });
    }
  }
}

export function stockDeductStmts(db: DB, storeId: string, need: Map<string, number>, t: number) {
  return [...need].map(([pid, grams]) =>
    db
      .update(s.finishedProducts)
      .set({
        qty: sql`${s.finishedProducts.qty} - ${grams}`,
        sold: sql`${s.finishedProducts.sold} + ${grams}`,
        // Cột "Hết hàng lúc" (Kho › Thành phẩm): ghi lại lần tồn về 0.
        sold_out_at: sql`CASE WHEN ${s.finishedProducts.qty} - ${grams} <= 0 THEN ${t} ELSE ${s.finishedProducts.sold_out_at} END`,
        updated_at: t,
      })
      .where(and(eq(s.finishedProducts.store_id, storeId), eq(s.finishedProducts.id, pid))),
  );
}

export function toReceiptLines(lines: Line[]): ReceiptLine[] {
  return lines.map((l) => ({ item_name: l.item_name, unit_name: l.unit_name, qty: l.qty, unit_price: l.unit_price, options: l.options, note: l.note, station_id: l.station_id }));
}

export type Job = PrintJobMsg & { type: 'receipt' | 'kitchen'; station_id: string | null };

/** Phiếu bếp theo từng trạm (printing.md mục 2). */
export function kitchenJobs(
  catalog: Catalog,
  orderId: string,
  rLines: ReceiptLine[],
  meta: { queue_no: number | null; code: string; at: number; channel_label: string; is_dine_in: boolean; note?: string | null },
  t: number,
): Job[] {
  const jobs: Job[] = [];
  for (const st of catalog.stations) {
    const sl = rLines.filter((l) => l.station_id === st.id);
    if (!sl.length) continue;
    jobs.push({
      job_id: uuidv7(t),
      order_id: orderId,
      type: 'kitchen',
      station_id: st.id,
      payload: buildKitchen({ station_name: st.name, ...meta, lines: sl }),
    });
  }
  return jobs;
}

export function receiptJob(orderId: string, r: ReceiptData, t: number): Job {
  return { job_id: uuidv7(t), order_id: orderId, type: 'receipt', station_id: null, payload: buildReceipt(r) };
}

export function printJobInserts(db: DB, storeId: string, jobs: Job[], t: number) {
  return jobs.map((j) =>
    db.insert(s.printJobs).values({ id: j.job_id, store_id: storeId, order_id: j.order_id, type: j.type, station_id: j.station_id, status: 'pending', payload: j.payload, created_at: t, updated_at: t }),
  );
}

export function itemInserts(db: DB, storeId: string, orderId: string, lines: Line[], createdAt: number, t: number, opts: { status: 'new' | 'cooking'; deducted: boolean }) {
  return lines.map((l) =>
    db.insert(s.orderItems).values({
      id: l.id,
      store_id: storeId,
      order_id: orderId,
      item_id: l.item_id,
      unit_id: l.unit_id,
      item_name: l.item_name,
      unit_name: l.unit_name,
      station_id: l.station_id,
      qty: l.qty,
      unit_price: l.unit_price,
      options_json: JSON.stringify(l.options),
      note: l.note,
      status: opts.status,
      stock_deducted: opts.deducted && l.stock.length > 0,
      conversion: l.stock.reduce((a, x) => a + x.grams * l.qty, 0),
      created_at: createdAt,
      updated_at: t,
    }),
  );
}

/** Cộng/trừ điểm + lần mua khi thanh toán (customer-loyalty.md). */
export function customerStmts(
  db: DB,
  storeId: string,
  customer: { id: string; total_points: number; used_points: number },
  orderId: string,
  x: { points_used: number; points_earned: number; total: number; at: number; t: number },
) {
  const avail = customer.total_points - customer.used_points;
  const stmts: any[] = [
    db
      .update(s.customers)
      .set({
        total_points: sql`${s.customers.total_points} + ${x.points_earned}`,
        used_points: sql`${s.customers.used_points} + ${x.points_used}`,
        visits: sql`${s.customers.visits} + 1`,
        spent: sql`${s.customers.spent} + ${x.total}`,
        last_visit: x.at,
        updated_at: x.t,
      })
      .where(eq(s.customers.id, customer.id)),
  ];
  if (x.points_used) {
    stmts.push(db.insert(s.pointLogs).values({ id: uuidv7(x.at), store_id: storeId, customer_id: customer.id, order_id: orderId, type: 'redeem', points: -x.points_used, balance_after: avail - x.points_used, created_at: x.at, updated_at: x.t }));
  }
  if (x.points_earned) {
    stmts.push(db.insert(s.pointLogs).values({ id: uuidv7(x.at), store_id: storeId, customer_id: customer.id, order_id: orderId, type: 'earn', points: x.points_earned, balance_after: avail - x.points_used + x.points_earned, created_at: x.at, updated_at: x.t }));
  }
  return stmts;
}

export const pointsEarnedOf = (total: number) => Math.floor(total / POINTS.EARN_PER_VND);

/** Tăng lượt dùng KM (promotions.md "Giới hạn: Tổng lượt dùng"). */
export function promoUsedStmt(db: DB, storeId: string, promoId: string | null | undefined, t: number) {
  if (!promoId || promoId.startsWith('milestone:')) return [];
  return [db.update(s.promotions).set({ used: sql`${s.promotions.used} + 1`, updated_at: t }).where(and(eq(s.promotions.store_id, storeId), eq(s.promotions.id, promoId)))];
}
