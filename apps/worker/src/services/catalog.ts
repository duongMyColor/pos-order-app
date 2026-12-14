/** Đọc menu, giá, KM, tồn kho của quán — dùng cho /bootstrap (EP-10) và tính lại đơn (BTECH-04). */
import { eq } from 'drizzle-orm';
import type { Category, FinishedProduct, MenuItem, MenuOption, MenuUnit, OptionGroup, OrderChannel, Promotion, PromoUnitQty } from '@pos/shared';
import type { DB } from '../db/client';
import { schema } from '../db/client';

const s = schema;

export interface Catalog {
  categories: Category[];
  stations: Array<{ id: string; name: string }>;
  items: MenuItem[];
  units: MenuUnit[];
  option_groups: OptionGroup[];
  options: MenuOption[];
  promotions: Promotion[];
  stock: FinishedProduct[];
}

export async function loadCatalog(db: DB, storeId: string): Promise<Catalog> {
  const [cats, stations, items, units, unitStock, groups, opts, links, promos, stock, cprices] = await db.batch([
    db.select().from(s.categories).where(eq(s.categories.store_id, storeId)),
    db.select().from(s.stations).where(eq(s.stations.store_id, storeId)),
    db.select().from(s.menuItems).where(eq(s.menuItems.store_id, storeId)),
    db.select().from(s.menuUnits).where(eq(s.menuUnits.store_id, storeId)),
    db.select().from(s.unitStock).where(eq(s.unitStock.store_id, storeId)),
    db.select().from(s.optionGroups).where(eq(s.optionGroups.store_id, storeId)),
    db.select().from(s.options).where(eq(s.options.store_id, storeId)),
    db.select().from(s.itemOptionGroups).where(eq(s.itemOptionGroups.store_id, storeId)),
    db.select().from(s.promotions).where(eq(s.promotions.store_id, storeId)),
    db.select().from(s.finishedProducts).where(eq(s.finishedProducts.store_id, storeId)),
    db.select().from(s.channelPrices).where(eq(s.channelPrices.store_id, storeId)),
  ]);

  // Món đã xóa (xóa mềm) không còn trên menu/POS; đơn cũ giữ tên món trong order_items.
  const live = new Set(items.filter((i) => i.deleted_at == null).map((i) => i.id));
  return {
    categories: cats.map((c) => ({ id: c.id, name: c.name, sort: c.sort })).sort((a, b) => a.sort - b.sort),
    stations: stations.map((x) => ({ id: x.id, name: x.name })),
    items: items
      .filter((i) => live.has(i.id))
      .map((i) => ({
        id: i.id,
        category_id: i.category_id,
        station_id: i.station_id,
        name: i.name,
        available: i.available,
        default_unit_id: i.default_unit_id,
        option_group_ids: links.filter((l) => l.item_id === i.id).map((l) => l.group_id),
        sort: i.sort,
      }))
      .sort((a, b) => a.sort - b.sort),
    units: units
      .filter((u) => live.has(u.item_id))
      .map((u) => ({
        id: u.id,
        item_id: u.item_id,
        name: u.name,
        price: u.price,
        sort: u.sort,
        channel_prices: Object.fromEntries(cprices.filter((x) => x.unit_id === u.id).map((x) => [x.source, x.price])),
        stock: unitStock.filter((x) => x.unit_id === u.id).map((x) => ({ product_id: x.product_id, grams: x.grams, side_cost: x.side_cost })),
      }))
      .sort((a, b) => a.sort - b.sort),
    option_groups: groups.map((g) => ({ id: g.id, name: g.name, multi: g.multi })),
    options: opts
      .sort((a, b) => a.sort - b.sort)
      .map((o) => ({ id: o.id, group_id: o.group_id, name: o.name, extra_price: o.extra_price })),
    promotions: promos.filter((p) => p.active).map(toPromotion),
    stock: stock.map((p) => ({ id: p.id, name: p.name, qty: p.qty, low: p.low, per_con: p.per_con, off: p.off })),
  };
}

export function toPromotion(p: typeof s.promotions.$inferSelect): Promotion {
  return {
    id: p.id,
    name: p.name,
    type: p.type,
    value: p.value,
    max_discount: p.max_discount,
    min_order: p.min_order,
    hours: p.hours ? (JSON.parse(p.hours) as [number, number]) : null,
    start_date: p.start_date,
    end_date: p.end_date,
    channels: p.channels ? (JSON.parse(p.channels) as OrderChannel[]) : null,
    buy: p.buy ? (JSON.parse(p.buy) as PromoUnitQty[]) : null,
    gift: p.gift ? (JSON.parse(p.gift) as PromoUnitQty[]) : null,
    combo: p.combo ? (JSON.parse(p.combo) as PromoUnitQty[]) : null,
    weekdays: p.weekdays ? (JSON.parse(p.weekdays) as number[]) : null,
    usage_limit: p.usage_limit,
    per_customer: p.per_customer,
    used: p.used,
    active: p.active,
  };
}

/** Giá 1 đơn vị theo nguồn đơn (ChannelPrice — menu-pricing.md, delivery.md); không có giá riêng thì dùng giá quầy. */
export function unitPriceFor(unit: MenuUnit, source: string | null | undefined): number {
  return (source && unit.channel_prices[source]) || unit.price;
}

/** Bối cảnh giá cho engine KM (món tặng / combo). */
export function pricingHelpers(catalog: Catalog, source?: string | null) {
  return {
    unitPrice: (unitId: string) => {
      const u = catalog.units.find((x) => x.id === unitId);
      return u ? unitPriceFor(u, source) : undefined;
    },
    unitInfo: (unitId: string) => {
      const u = catalog.units.find((x) => x.id === unitId);
      const i = u && catalog.items.find((x) => x.id === u.item_id);
      return u && i ? { item_id: i.id, item_name: i.name, unit_name: u.name } : undefined;
    },
  };
}

/**
 * Món bán được không: chủ/QL chưa tắt (available) và mọi thành phẩm nó trừ còn hàng, chưa "Ngưng"
 * (menu-pricing.md "Hết hàng", inventory.md "Tồn = 0 → tự bật Hết món").
 */
export function unitSellable(unit: MenuUnit, item: MenuItem, stock: FinishedProduct[]): boolean {
  if (!item.available) return false;
  return unit.stock.every((x) => {
    const p = stock.find((s) => s.id === x.product_id);
    return !!p && !p.off && p.qty > 0;
  });
}
