/**
 * Cài đặt (Chủ) — backend/12-api-catalog.md EP-60..EP-64.
 *   EP-60 Menu & giá        features/menu-pricing.md         (menu.price)
 *   EP-61 Khuyến mãi        features/promotions.md           (promo.edit)
 *   EP-62 Nhân viên         features/auth-permissions.md     (staff.create; đặt lại PIN: staff.resetPin, chỉ Chủ)
 *   EP-63 Phân quyền/vai trò features/auth-permissions.md    (chỉ Chủ)
 *   EP-64 Thông tin quán    entities.md Store, bookkeeping.md (chỉ Chủ)
 * Bật/tắt hết món đã có ở PATCH /menu/items/:id/availability (routes/stock.ts) — không làm lại ở đây.
 * Mọi thay đổi ghi nhật ký (audit-log.md "Hệ thống"); đổi menu/giá/KM/quán/quyền → phát `menu.changed` để POS tải lại /bootstrap.
 */
import { and, desc, eq, gte, inArray, isNull, lte, ne, or, sql } from 'drizzle-orm';
import { Hono, type Context, type MiddlewareHandler } from 'hono';
import {
  businessDate,
  defaultMatrix,
  ErrorCode,
  formatVnd,
  hashPin,
  isWeakPin,
  PERMISSIONS,
  phoneSchema,
  pinLookup,
  pinSchema,
  randomHex,
  uuidv7,
  type PermMatrix,
  type PermValue,
} from '@pos/shared';
import { z } from 'zod';
import type { AppEnv } from '../env';
import { schema } from '../db/client';
import { body, err, iso, now } from '../lib/http';
import { denyDisplay, requireBase, requirePerm, requireSession } from '../middleware/auth';
import { AuditType, auditStmt } from '../services/audit';
import { loadCatalog, toPromotion } from '../services/catalog';
import { hub } from '../services/hub';

const s = schema;
export const settingsRoutes = new Hono<AppEnv>();

/**
 * Gắn quyền theo TỪNG route (không dùng `use('*')`): khi mount ở '/', middleware '*' của Hono áp cho
 * mọi route đăng ký sau nó ở app cha — VD sẽ chặn PATCH /menu/items/:id/availability (pos.soldOut) của QL.
 */
function chain(...mws: MiddlewareHandler<AppEnv>[]): MiddlewareHandler<AppEnv> {
  return async (c, next) => {
    const run = async (k: number): Promise<void> => {
      if (k === mws.length) return next();
      await mws[k]!(c, () => run(k + 1));
    };
    await run(0);
  };
}
const SESSION = chain(requireSession, denyDisplay);
const MENU = chain(requireSession, denyDisplay, requirePerm('menu.price'));
const PROMO = chain(requireSession, denyDisplay, requirePerm('promo.edit'));
const OWNER = chain(requireSession, denyDisplay, requireBase('owner'));

// ------------------------------------------------------------------ helpers
const id = z.string().min(1).max(64);
const name = z.string().trim().min(1).max(60);
const price = z.number().int().min(0).max(100_000_000);
const sort = z.number().int().min(0).max(9999);
const dateStr = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Ngày dạng YYYY-MM-DD');
/** Nguồn đơn app (delivery.md, DeliveryOrderRequest.source). */
export const APP_SOURCES = ['GrabFood', 'ShopeeFood'] as const;
const ChannelPricesInput = z.object({ GrabFood: price.nullable().optional(), ShopeeFood: price.nullable().optional() }).strict();
const StockConvInput = z.array(z.object({ product_id: id, grams: z.number().int().min(1).max(100_000), side_cost: z.number().int().min(0).max(1_000_000).default(0) })).max(5);
const ORDER_CHANNELS = ['counter', 'dine_in', 'table', 'preorder', 'delivery'] as const;

function ctx(c: Context<AppEnv>) {
  const me = c.get('session');
  return { db: c.get('db'), storeId: c.get('device').store_id, me, who: { id: me.staff_id, name: me.staff_name }, deviceId: c.get('device').id, t: now() };
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Stmt = any;
async function runBatch(c: Context<AppEnv>, stmts: Stmt[]) {
  if (!stmts.length) return;
  await c.get('db').batch(stmts as [Stmt, ...Stmt[]]);
}

/** POS tải lại /bootstrap (menu, giá, KM, thông tin quán, quyền). */
function menuChanged(c: Context<AppEnv>) {
  c.executionCtx.waitUntil(hub.broadcast(c.env, c.get('device').store_id, [{ type: 'menu.changed', data: {} }]).catch(() => undefined));
}

const money = (v: number | null | undefined) => (v == null ? '—' : formatVnd(v));

// =================================================================== EP-60 Menu & giá
const menu = new Hono<AppEnv>();

menu.get('/menu', MENU, async (c) => {
  const { db, storeId } = ctx(c);
  const catalog = await loadCatalog(db, storeId);
  const opts = await db.select().from(s.options).where(eq(s.options.store_id, storeId)).all();
  return c.json({
    categories: catalog.categories,
    stations: catalog.stations,
    items: catalog.items,
    units: catalog.units,
    option_groups: catalog.option_groups,
    options: opts.sort((a, b) => a.sort - b.sort).map((o) => ({ id: o.id, group_id: o.group_id, name: o.name, extra_price: o.extra_price, sort: o.sort })),
    products: catalog.stock.map((p) => ({ id: p.id, name: p.name })),
    sources: APP_SOURCES,
  });
});

async function getItem(c: Context<AppEnv>, itemId: string) {
  const { db, storeId } = ctx(c);
  const it = await db.select().from(s.menuItems).where(and(eq(s.menuItems.store_id, storeId), eq(s.menuItems.id, itemId), isNull(s.menuItems.deleted_at))).get();
  if (!it) throw err.notFound('Không tìm thấy món');
  return it;
}

async function assertRefs(c: Context<AppEnv>, refs: { category_id?: string; station_id?: string | null; group_ids?: string[]; product_ids?: string[] }) {
  const { db, storeId } = ctx(c);
  if (refs.category_id) {
    const x = await db.select({ id: s.categories.id }).from(s.categories).where(and(eq(s.categories.store_id, storeId), eq(s.categories.id, refs.category_id))).get();
    if (!x) throw err.bad('Danh mục không tồn tại');
  }
  if (refs.station_id) {
    const x = await db.select({ id: s.stations.id }).from(s.stations).where(and(eq(s.stations.store_id, storeId), eq(s.stations.id, refs.station_id))).get();
    if (!x) throw err.bad('Trạm bếp không tồn tại');
  }
  if (refs.group_ids?.length) {
    const rows = await db.select({ id: s.optionGroups.id }).from(s.optionGroups).where(and(eq(s.optionGroups.store_id, storeId), inArray(s.optionGroups.id, refs.group_ids))).all();
    if (rows.length !== new Set(refs.group_ids).size) throw err.bad('Nhóm tùy chọn không tồn tại');
  }
  if (refs.product_ids?.length) {
    const rows = await db.select({ id: s.finishedProducts.id }).from(s.finishedProducts).where(and(eq(s.finishedProducts.store_id, storeId), inArray(s.finishedProducts.id, refs.product_ids))).all();
    if (rows.length !== new Set(refs.product_ids).size) throw err.bad('Thành phẩm quy đổi kho không tồn tại');
  }
}

// ---- Danh mục
const CategoryInput = z.object({ name, sort: sort.default(0) });
menu.post('/menu/categories', MENU, async (c) => {
  const req = await body(c, CategoryInput);
  const { db, storeId, who, t } = ctx(c);
  const cid = uuidv7(t);
  await runBatch(c, [
    db.insert(s.categories).values({ id: cid, store_id: storeId, name: req.name, sort: req.sort, created_at: t, updated_at: t }),
    auditStmt(db, { store_id: storeId, type: AuditType.MENU_EDIT, at: t, staff: who, reason: `Thêm danh mục: ${req.name}` }),
  ]);
  menuChanged(c);
  return c.json({ id: cid, name: req.name, sort: req.sort }, 201);
});

menu.patch('/menu/categories/:id', MENU, async (c) => {
  const req = await body(c, CategoryInput.partial());
  const { db, storeId, who, t } = ctx(c);
  const cid = c.req.param('id');
  const old = await db.select().from(s.categories).where(and(eq(s.categories.store_id, storeId), eq(s.categories.id, cid))).get();
  if (!old) throw err.notFound('Không tìm thấy danh mục');
  await runBatch(c, [
    db.update(s.categories).set({ ...req, updated_at: t }).where(and(eq(s.categories.store_id, storeId), eq(s.categories.id, cid))),
    auditStmt(db, { store_id: storeId, type: AuditType.MENU_EDIT, at: t, staff: who, reason: `Sửa danh mục: ${old.name}${req.name && req.name !== old.name ? ` → ${req.name}` : ''}`, data: { id: cid, old: { name: old.name, sort: old.sort }, new: req } }),
  ]);
  menuChanged(c);
  return c.json({ id: cid, name: req.name ?? old.name, sort: req.sort ?? old.sort });
});

menu.delete('/menu/categories/:id', MENU, async (c) => {
  const { db, storeId, who, t } = ctx(c);
  const cid = c.req.param('id');
  const old = await db.select().from(s.categories).where(and(eq(s.categories.store_id, storeId), eq(s.categories.id, cid))).get();
  if (!old) throw err.notFound('Không tìm thấy danh mục');
  const used = await db.select({ id: s.menuItems.id }).from(s.menuItems).where(and(eq(s.menuItems.store_id, storeId), eq(s.menuItems.category_id, cid), isNull(s.menuItems.deleted_at))).get();
  if (used) throw err.conflict(ErrorCode.CONFLICT, 'Danh mục còn món, chuyển món sang danh mục khác trước');
  await runBatch(c, [
    db.delete(s.categories).where(and(eq(s.categories.store_id, storeId), eq(s.categories.id, cid))),
    auditStmt(db, { store_id: storeId, type: AuditType.MENU_EDIT, at: t, staff: who, reason: `Xóa danh mục: ${old.name}` }),
  ]);
  menuChanged(c);
  return c.json({ ok: true });
});

// ---- Món + đơn vị bán
const UnitInput = z.object({
  name: z.string().trim().min(1).max(30),
  price,
  sort: sort.optional(),
  channel_prices: ChannelPricesInput.optional(),
  stock: StockConvInput.optional(),
});
const ItemCreate = z.object({
  category_id: id,
  station_id: id.nullable().default(null),
  name,
  sort: sort.default(0),
  option_group_ids: z.array(id).max(10).default([]),
  units: z.array(UnitInput).min(1, 'Món phải có ít nhất 1 đơn vị bán').max(10),
});
const ItemPatch = z.object({
  category_id: id.optional(),
  station_id: id.nullable().optional(),
  name: name.optional(),
  sort: sort.optional(),
  default_unit_id: id.optional(),
  option_group_ids: z.array(id).max(10).optional(),
});

function unitStmts(c: Context<AppEnv>, unitId: string, u: z.infer<typeof UnitInput>, t: number) {
  const { db, storeId } = ctx(c);
  const out: Stmt[] = [];
  for (const src of APP_SOURCES) {
    const v = u.channel_prices?.[src];
    if (v != null) out.push(db.insert(s.channelPrices).values({ store_id: storeId, unit_id: unitId, source: src, price: v, created_at: t, updated_at: t }));
  }
  for (const x of u.stock ?? []) out.push(db.insert(s.unitStock).values({ store_id: storeId, unit_id: unitId, product_id: x.product_id, grams: x.grams, side_cost: x.side_cost, created_at: t, updated_at: t }));
  return out;
}

menu.post('/menu/items', MENU, async (c) => {
  const req = await body(c, ItemCreate);
  await assertRefs(c, { category_id: req.category_id, station_id: req.station_id, group_ids: req.option_group_ids, product_ids: req.units.flatMap((u) => u.stock?.map((x) => x.product_id) ?? []) });
  const { db, storeId, who, t } = ctx(c);
  const itemId = uuidv7(t);
  const unitIds = req.units.map(() => uuidv7(t));
  const stmts: Stmt[] = [
    db.insert(s.menuItems).values({ id: itemId, store_id: storeId, category_id: req.category_id, station_id: req.station_id, name: req.name, default_unit_id: unitIds[0]!, available: true, sort: req.sort, created_at: t, updated_at: t }),
  ];
  req.units.forEach((u, i) => {
    stmts.push(db.insert(s.menuUnits).values({ id: unitIds[i]!, store_id: storeId, item_id: itemId, name: u.name, price: u.price, sort: u.sort ?? i, created_at: t, updated_at: t }), ...unitStmts(c, unitIds[i]!, u, t));
  });
  for (const g of new Set(req.option_group_ids)) stmts.push(db.insert(s.itemOptionGroups).values({ store_id: storeId, item_id: itemId, group_id: g, created_at: t, updated_at: t }));
  stmts.push(
    auditStmt(db, {
      store_id: storeId, type: AuditType.MENU_EDIT, at: t, staff: who,
      reason: `Thêm món: ${req.name} (${req.units.map((u) => `${u.name} ${money(u.price)}`).join(', ')})`,
      data: { item_id: itemId, units: req.units },
    }),
  );
  await runBatch(c, stmts);
  menuChanged(c);
  return c.json({ id: itemId, unit_ids: unitIds }, 201);
});

menu.patch('/menu/items/:id', MENU, async (c) => {
  const req = await body(c, ItemPatch);
  const itemId = c.req.param('id');
  const old = await getItem(c, itemId);
  await assertRefs(c, { category_id: req.category_id, station_id: req.station_id ?? undefined, group_ids: req.option_group_ids });
  const { db, storeId, who, t } = ctx(c);
  if (req.default_unit_id) {
    const u = await db.select({ id: s.menuUnits.id }).from(s.menuUnits).where(and(eq(s.menuUnits.store_id, storeId), eq(s.menuUnits.id, req.default_unit_id), eq(s.menuUnits.item_id, itemId))).get();
    if (!u) throw err.bad('Đơn vị mặc định không thuộc món này');
  }
  const { option_group_ids, ...fields } = req;
  const stmts: Stmt[] = [];
  if (Object.keys(fields).length) stmts.push(db.update(s.menuItems).set({ ...fields, updated_at: t }).where(and(eq(s.menuItems.store_id, storeId), eq(s.menuItems.id, itemId))));
  if (option_group_ids) {
    stmts.push(db.delete(s.itemOptionGroups).where(and(eq(s.itemOptionGroups.store_id, storeId), eq(s.itemOptionGroups.item_id, itemId))));
    for (const g of new Set(option_group_ids)) stmts.push(db.insert(s.itemOptionGroups).values({ store_id: storeId, item_id: itemId, group_id: g, created_at: t, updated_at: t }));
  }
  if (!stmts.length) return c.json({ id: itemId });
  stmts.push(
    auditStmt(db, {
      store_id: storeId, type: AuditType.MENU_EDIT, at: t, staff: who,
      reason: `Sửa món: ${old.name}${req.name && req.name !== old.name ? ` → ${req.name}` : ''}`,
      data: { item_id: itemId, old: { category_id: old.category_id, station_id: old.station_id, name: old.name, sort: old.sort, default_unit_id: old.default_unit_id }, new: req },
    }),
  );
  await runBatch(c, stmts);
  menuChanged(c);
  return c.json({ id: itemId });
});

/**
 * Xóa món (Cài đặt › Menu & giá [Xóa]): xóa mềm — món biến khỏi menu/POS, lịch sử đơn giữ nguyên tên món (order_items).
 * Không xóa khi món đang nằm trong đơn chưa xong (bàn đang mở, đơn hẹn chưa trả), trong khuyến mãi, hoặc là món tặng mốc 20 lần mua.
 */
menu.delete('/menu/items/:id', MENU, async (c) => {
  const itemId = c.req.param('id');
  const item = await getItem(c, itemId);
  const reason = (c.req.query('reason') ?? '').trim().slice(0, 200);
  const { db, storeId, who, t } = ctx(c);
  const [units, open, promos, store] = await db.batch([
    db.select({ id: s.menuUnits.id }).from(s.menuUnits).where(and(eq(s.menuUnits.store_id, storeId), eq(s.menuUnits.item_id, itemId))),
    db
      .select({ code: s.orders.code })
      .from(s.orderItems)
      .innerJoin(s.orders, eq(s.orders.id, s.orderItems.order_id))
      .where(and(eq(s.orderItems.store_id, storeId), eq(s.orderItems.item_id, itemId), ne(s.orderItems.status, 'void'), or(eq(s.orders.status, 'new'), and(eq(s.orders.type, 'preorder'), isNull(s.orders.closed_at), ne(s.orders.status, 'void')))))
      .limit(1),
    db.select().from(s.promotions).where(eq(s.promotions.store_id, storeId)),
    db.select({ gift: s.stores.milestone_gift_item_id }).from(s.stores).where(eq(s.stores.id, storeId)),
  ]);
  if (open[0]) throw err.conflict(ErrorCode.CONFLICT, `Món đang có trong đơn ${open[0].code} chưa xong, thanh toán hoặc bỏ món khỏi đơn trước`);
  const unitIds = new Set(units.map((u) => u.id));
  const inPromo = promos.find((p) => [p.buy, p.gift, p.combo].some((j) => j && (JSON.parse(j) as Array<{ unit_id: string }>).some((x) => unitIds.has(x.unit_id))));
  if (inPromo) throw err.conflict(ErrorCode.CONFLICT, `Món đang dùng trong KM "${inPromo.name}", sửa KM trước`);
  if (store[0]?.gift === itemId) throw err.conflict(ErrorCode.CONFLICT, 'Món đang là quà mốc 20 lần mua, chọn món khác ở Thông tin quán trước');
  await runBatch(c, [
    db.update(s.menuItems).set({ deleted_at: t, available: false, updated_at: t }).where(and(eq(s.menuItems.store_id, storeId), eq(s.menuItems.id, itemId))),
    auditStmt(db, { store_id: storeId, type: AuditType.MENU_EDIT, at: t, staff: who, reason: `Xóa món: ${item.name}${reason ? ` · ${reason}` : ''}`, data: { item_id: itemId } }),
  ]);
  menuChanged(c);
  return c.json({ ok: true });
});

menu.post('/menu/items/:id/units', MENU, async (c) => {
  const req = await body(c, UnitInput);
  const itemId = c.req.param('id');
  const item = await getItem(c, itemId);
  await assertRefs(c, { product_ids: req.stock?.map((x) => x.product_id) });
  const { db, storeId, who, t } = ctx(c);
  const unitId = uuidv7(t);
  await runBatch(c, [
    db.insert(s.menuUnits).values({ id: unitId, store_id: storeId, item_id: itemId, name: req.name, price: req.price, sort: req.sort ?? 99, created_at: t, updated_at: t }),
    ...unitStmts(c, unitId, req, t),
    ...(item.default_unit_id ? [] : [db.update(s.menuItems).set({ default_unit_id: unitId, updated_at: t }).where(and(eq(s.menuItems.store_id, storeId), eq(s.menuItems.id, itemId)))]),
    auditStmt(db, { store_id: storeId, type: AuditType.PRICE_EDIT, at: t, staff: who, amount: req.price, reason: `Thêm đơn vị ${item.name} ${req.name}: ${money(req.price)}`, data: { unit_id: unitId, ...req } }),
  ]);
  menuChanged(c);
  return c.json({ id: unitId }, 201);
});

/**
 * Sửa đơn vị bán: tên, thứ tự, giá quầy, giá theo kênh (null = bỏ giá riêng, dùng giá quầy), quy đổi kho (thay cả danh sách).
 * Đổi giá: ghi nhật ký ai sửa, giá cũ → mới (menu-pricing.md "Thay đổi giá"). Đơn đang mở giữ giá đã chụp.
 */
const UnitPatch = UnitInput.partial();
menu.patch('/menu/units/:id', MENU, async (c) => {
  const req = await body(c, UnitPatch);
  const unitId = c.req.param('id');
  const { db, storeId, who, t } = ctx(c);
  const old = await db.select().from(s.menuUnits).where(and(eq(s.menuUnits.store_id, storeId), eq(s.menuUnits.id, unitId))).get();
  if (!old) throw err.notFound('Không tìm thấy đơn vị bán');
  const item = await getItem(c, old.item_id);
  await assertRefs(c, { product_ids: req.stock?.map((x) => x.product_id) });
  const [oldCp, oldStock] = await db.batch([
    db.select().from(s.channelPrices).where(and(eq(s.channelPrices.store_id, storeId), eq(s.channelPrices.unit_id, unitId))),
    db.select().from(s.unitStock).where(and(eq(s.unitStock.store_id, storeId), eq(s.unitStock.unit_id, unitId))),
  ]);
  const label = `${item.name} ${req.name ?? old.name}`;
  const stmts: Stmt[] = [];
  const fields: Partial<typeof s.menuUnits.$inferInsert> = {};
  if (req.name !== undefined && req.name !== old.name) fields.name = req.name;
  if (req.sort !== undefined && req.sort !== old.sort) fields.sort = req.sort;
  if (req.price !== undefined && req.price !== old.price) {
    fields.price = req.price;
    stmts.push(auditStmt(db, { store_id: storeId, type: AuditType.PRICE_EDIT, at: t, staff: who, amount: req.price, reason: `${label} · Giá quầy: ${money(old.price)} → ${money(req.price)}`, data: { unit_id: unitId, channel: 'counter', old: old.price, new: req.price } }));
  }
  if (Object.keys(fields).length) {
    stmts.push(db.update(s.menuUnits).set({ ...fields, updated_at: t }).where(and(eq(s.menuUnits.store_id, storeId), eq(s.menuUnits.id, unitId))));
    if (fields.name || fields.sort !== undefined) {
      stmts.push(auditStmt(db, { store_id: storeId, type: AuditType.MENU_EDIT, at: t, staff: who, reason: `Sửa đơn vị ${item.name} ${old.name}${fields.name ? ` → ${fields.name}` : ''}`, data: { unit_id: unitId, old: { name: old.name, sort: old.sort }, new: { name: fields.name, sort: fields.sort } } }));
    }
  }
  if (req.channel_prices) {
    for (const src of APP_SOURCES) {
      if (!(src in req.channel_prices)) continue;
      const nv = req.channel_prices[src] ?? null;
      const ov = oldCp.find((x) => x.source === src)?.price ?? null;
      if (nv === ov) continue;
      if (nv == null) {
        stmts.push(db.delete(s.channelPrices).where(and(eq(s.channelPrices.store_id, storeId), eq(s.channelPrices.unit_id, unitId), eq(s.channelPrices.source, src))));
      } else {
        stmts.push(
          db.insert(s.channelPrices).values({ store_id: storeId, unit_id: unitId, source: src, price: nv, created_at: t, updated_at: t })
            .onConflictDoUpdate({ target: [s.channelPrices.store_id, s.channelPrices.unit_id, s.channelPrices.source], set: { price: nv, updated_at: t } }),
        );
      }
      stmts.push(auditStmt(db, { store_id: storeId, type: AuditType.PRICE_EDIT, at: t, staff: who, amount: nv, reason: `${label} · Giá ${src}: ${money(ov)} → ${nv == null ? 'theo giá quầy' : money(nv)}`, data: { unit_id: unitId, channel: src, old: ov, new: nv } }));
    }
  }
  if (req.stock) {
    const before = oldStock.map((x) => `${x.product_id}:${x.grams}`).sort().join(',');
    const after = req.stock.map((x) => `${x.product_id}:${x.grams}`).sort().join(',');
    if (before !== after) {
      stmts.push(db.delete(s.unitStock).where(and(eq(s.unitStock.store_id, storeId), eq(s.unitStock.unit_id, unitId))));
      for (const x of req.stock) stmts.push(db.insert(s.unitStock).values({ store_id: storeId, unit_id: unitId, product_id: x.product_id, grams: x.grams, side_cost: x.side_cost, created_at: t, updated_at: t }));
      stmts.push(auditStmt(db, { store_id: storeId, type: AuditType.MENU_EDIT, at: t, staff: who, reason: `${label} · Quy đổi kho: ${before || '—'} → ${after || '—'}`, data: { unit_id: unitId, old: oldStock.map((x) => ({ product_id: x.product_id, grams: x.grams })), new: req.stock } }));
    }
  }
  if (!stmts.length) return c.json({ id: unitId, changed: false });
  await runBatch(c, stmts);
  menuChanged(c);
  return c.json({ id: unitId, changed: true });
});

menu.delete('/menu/units/:id', MENU, async (c) => {
  const unitId = c.req.param('id');
  const { db, storeId, who, t } = ctx(c);
  const old = await db.select().from(s.menuUnits).where(and(eq(s.menuUnits.store_id, storeId), eq(s.menuUnits.id, unitId))).get();
  if (!old) throw err.notFound('Không tìm thấy đơn vị bán');
  const item = await getItem(c, old.item_id);
  const siblings = await db.select({ id: s.menuUnits.id }).from(s.menuUnits).where(and(eq(s.menuUnits.store_id, storeId), eq(s.menuUnits.item_id, old.item_id), ne(s.menuUnits.id, unitId))).all();
  if (!siblings.length) throw err.rule(ErrorCode.VALIDATION, 'Món phải còn ít nhất 1 đơn vị bán');
  // Đơn vị đang nằm trong KM (mua/tặng/combo) thì không xóa.
  const promos = await db.select().from(s.promotions).where(eq(s.promotions.store_id, storeId)).all();
  const inPromo = promos.find((p) => [p.buy, p.gift, p.combo].some((j) => j && (JSON.parse(j) as Array<{ unit_id: string }>).some((x) => x.unit_id === unitId)));
  if (inPromo) throw err.conflict(ErrorCode.CONFLICT, `Đơn vị đang dùng trong KM "${inPromo.name}"`);
  await runBatch(c, [
    db.delete(s.channelPrices).where(and(eq(s.channelPrices.store_id, storeId), eq(s.channelPrices.unit_id, unitId))),
    db.delete(s.unitStock).where(and(eq(s.unitStock.store_id, storeId), eq(s.unitStock.unit_id, unitId))),
    db.delete(s.menuUnits).where(and(eq(s.menuUnits.store_id, storeId), eq(s.menuUnits.id, unitId))),
    ...(item.default_unit_id === unitId ? [db.update(s.menuItems).set({ default_unit_id: siblings[0]!.id, updated_at: t }).where(and(eq(s.menuItems.store_id, storeId), eq(s.menuItems.id, item.id)))] : []),
    auditStmt(db, { store_id: storeId, type: AuditType.PRICE_EDIT, at: t, staff: who, amount: old.price, reason: `Xóa đơn vị ${item.name} ${old.name} (${money(old.price)})` }),
  ]);
  menuChanged(c);
  return c.json({ ok: true });
});

// ---- Nhóm tùy chọn + lựa chọn
const OptionInput = z.object({ name, extra_price: price.default(0), sort: sort.optional() });
const GroupCreate = z.object({ name, multi: z.boolean(), options: z.array(OptionInput).max(20).default([]) });

menu.post('/menu/option-groups', MENU, async (c) => {
  const req = await body(c, GroupCreate);
  const { db, storeId, who, t } = ctx(c);
  const gid = uuidv7(t);
  await runBatch(c, [
    db.insert(s.optionGroups).values({ id: gid, store_id: storeId, name: req.name, multi: req.multi, created_at: t, updated_at: t }),
    ...req.options.map((o, i) => db.insert(s.options).values({ id: uuidv7(t), store_id: storeId, group_id: gid, name: o.name, extra_price: o.extra_price, sort: o.sort ?? i, created_at: t, updated_at: t })),
    auditStmt(db, { store_id: storeId, type: AuditType.MENU_EDIT, at: t, staff: who, reason: `Thêm nhóm tùy chọn: ${req.name}`, data: req }),
  ]);
  menuChanged(c);
  return c.json({ id: gid }, 201);
});

menu.patch('/menu/option-groups/:id', MENU, async (c) => {
  const req = await body(c, z.object({ name: name.optional(), multi: z.boolean().optional() }));
  const gid = c.req.param('id');
  const { db, storeId, who, t } = ctx(c);
  const old = await db.select().from(s.optionGroups).where(and(eq(s.optionGroups.store_id, storeId), eq(s.optionGroups.id, gid))).get();
  if (!old) throw err.notFound('Không tìm thấy nhóm tùy chọn');
  await runBatch(c, [
    db.update(s.optionGroups).set({ ...req, updated_at: t }).where(and(eq(s.optionGroups.store_id, storeId), eq(s.optionGroups.id, gid))),
    auditStmt(db, { store_id: storeId, type: AuditType.MENU_EDIT, at: t, staff: who, reason: `Sửa nhóm tùy chọn: ${old.name}`, data: { old: { name: old.name, multi: old.multi }, new: req } }),
  ]);
  menuChanged(c);
  return c.json({ id: gid });
});

menu.post('/menu/option-groups/:id/options', MENU, async (c) => {
  const req = await body(c, OptionInput);
  const gid = c.req.param('id');
  const { db, storeId, who, t } = ctx(c);
  const g = await db.select().from(s.optionGroups).where(and(eq(s.optionGroups.store_id, storeId), eq(s.optionGroups.id, gid))).get();
  if (!g) throw err.notFound('Không tìm thấy nhóm tùy chọn');
  const oid = uuidv7(t);
  await runBatch(c, [
    db.insert(s.options).values({ id: oid, store_id: storeId, group_id: gid, name: req.name, extra_price: req.extra_price, sort: req.sort ?? 99, created_at: t, updated_at: t }),
    auditStmt(db, { store_id: storeId, type: AuditType.PRICE_EDIT, at: t, staff: who, amount: req.extra_price, reason: `Thêm tùy chọn ${g.name}: ${req.name} +${money(req.extra_price)}` }),
  ]);
  menuChanged(c);
  return c.json({ id: oid }, 201);
});

menu.patch('/menu/options/:id', MENU, async (c) => {
  const req = await body(c, OptionInput.partial());
  const oid = c.req.param('id');
  const { db, storeId, who, t } = ctx(c);
  const old = await db.select().from(s.options).where(and(eq(s.options.store_id, storeId), eq(s.options.id, oid))).get();
  if (!old) throw err.notFound('Không tìm thấy tùy chọn');
  const priceChanged = req.extra_price !== undefined && req.extra_price !== old.extra_price;
  await runBatch(c, [
    db.update(s.options).set({ ...req, updated_at: t }).where(and(eq(s.options.store_id, storeId), eq(s.options.id, oid))),
    auditStmt(db, {
      store_id: storeId, type: priceChanged ? AuditType.PRICE_EDIT : AuditType.MENU_EDIT, at: t, staff: who, amount: priceChanged ? req.extra_price : null,
      reason: `Tùy chọn ${old.name}${req.name && req.name !== old.name ? ` → ${req.name}` : ''}${priceChanged ? ` · Giá thêm: ${money(old.extra_price)} → ${money(req.extra_price)}` : ''}`,
      data: { option_id: oid, old: { name: old.name, extra_price: old.extra_price, sort: old.sort }, new: req },
    }),
  ]);
  menuChanged(c);
  return c.json({ id: oid });
});

menu.delete('/menu/options/:id', MENU, async (c) => {
  const oid = c.req.param('id');
  const { db, storeId, who, t } = ctx(c);
  const old = await db.select().from(s.options).where(and(eq(s.options.store_id, storeId), eq(s.options.id, oid))).get();
  if (!old) throw err.notFound('Không tìm thấy tùy chọn');
  await runBatch(c, [
    db.delete(s.options).where(and(eq(s.options.store_id, storeId), eq(s.options.id, oid))),
    auditStmt(db, { store_id: storeId, type: AuditType.MENU_EDIT, at: t, staff: who, reason: `Xóa tùy chọn: ${old.name} (+${money(old.extra_price)})` }),
  ]);
  menuChanged(c);
  return c.json({ ok: true });
});

settingsRoutes.route('/', menu);

// =================================================================== EP-61 Khuyến mãi
const promo = new Hono<AppEnv>();

const UnitQty = z.object({ unit_id: id, qty: z.number().int().min(1).max(99) });
const PromoBase = z.object({
  name,
  type: z.enum(['pct', 'amt', 'gift', 'combo']),
  /** pct: phần nghìn (100 = 10%); amt: đồng; combo: giá combo; gift: 0. */
  value: z.number().int().min(0).max(100_000_000),
  max_discount: price.nullable().default(null),
  min_order: price.default(0),
  buy: z.array(UnitQty).max(10).nullable().default(null),
  gift: z.array(UnitQty).max(10).nullable().default(null),
  combo: z.array(UnitQty).max(10).nullable().default(null),
  /** [giờ từ, giờ đến) giờ VN. */
  hours: z.tuple([z.number().int().min(0).max(23), z.number().int().min(1).max(24)]).nullable().default(null),
  weekdays: z.array(z.number().int().min(1).max(7)).max(7).nullable().default(null),
  start_date: dateStr.nullable().default(null),
  end_date: dateStr.nullable().default(null),
  channels: z.array(z.enum(ORDER_CHANNELS)).min(1).nullable().default(null),
  usage_limit: z.number().int().min(1).max(1_000_000).nullable().default(null),
  per_customer: z.number().int().min(1).max(1000).nullable().default(null),
  active: z.boolean().default(true),
});
type PromoIn = z.infer<typeof PromoBase>;
const PromoInput = PromoBase.superRefine((p, ctx2) => {
  const bad = (message: string, path: string) => ctx2.addIssue({ code: z.ZodIssueCode.custom, message, path: [path] });
  if (p.type === 'pct' && (p.value < 1 || p.value > 1000)) bad('Giảm % phải từ 0,1% đến 100%', 'value');
  if (p.type === 'amt' && p.value < 1) bad('Số tiền giảm phải > 0', 'value');
  if (p.type === 'combo') {
    if (!p.combo?.length) bad('Combo phải có món', 'combo');
    if (p.value < 1) bad('Giá combo phải > 0', 'value');
  }
  if (p.type === 'gift') {
    if (!p.buy?.length) bad('Tặng món: phải có điều kiện mua', 'buy');
    if (!p.gift?.length) bad('Tặng món: phải chọn món tặng', 'gift');
  }
  if (p.hours && p.hours[0] >= p.hours[1]) bad('Giờ bắt đầu phải trước giờ kết thúc', 'hours');
  if (p.start_date && p.end_date && p.start_date > p.end_date) bad('Ngày bắt đầu phải trước ngày kết thúc', 'end_date');
});

function promoRow(p: PromoIn) {
  const j = (v: unknown) => (v == null ? null : JSON.stringify(v));
  return {
    name: p.name,
    type: p.type,
    value: p.type === 'gift' ? 0 : p.value,
    max_discount: p.type === 'pct' ? p.max_discount : null,
    min_order: p.min_order,
    buy: p.type === 'gift' ? j(p.buy) : null,
    gift: p.type === 'gift' ? j(p.gift) : null,
    combo: p.type === 'combo' ? j(p.combo) : null,
    hours: j(p.hours),
    weekdays: p.weekdays?.length ? j([...new Set(p.weekdays)].sort()) : null,
    start_date: p.start_date,
    end_date: p.end_date,
    channels: p.channels?.length ? j([...new Set(p.channels)]) : null,
    usage_limit: p.usage_limit,
    per_customer: p.per_customer,
    active: p.active,
  };
}

async function assertPromoUnits(c: Context<AppEnv>, p: PromoIn) {
  const ids = [...(p.buy ?? []), ...(p.gift ?? []), ...(p.combo ?? [])].map((x) => x.unit_id);
  if (!ids.length) return;
  const { db, storeId } = ctx(c);
  const rows = await db.select({ id: s.menuUnits.id }).from(s.menuUnits).where(and(eq(s.menuUnits.store_id, storeId), inArray(s.menuUnits.id, [...new Set(ids)]))).all();
  if (rows.length !== new Set(ids).size) throw err.bad('Món trong KM không tồn tại');
}

promo.get('/promotions', PROMO, async (c) => {
  const { db, storeId } = ctx(c);
  const rows = await db.select().from(s.promotions).where(eq(s.promotions.store_id, storeId)).orderBy(desc(s.promotions.created_at)).all();
  return c.json({ items: rows.map((p) => ({ ...toPromotion(p), created_at: iso(p.created_at), updated_at: iso(p.updated_at) })) });
});

promo.post('/promotions', PROMO, async (c) => {
  const req = await body(c, PromoInput);
  await assertPromoUnits(c, req);
  const { db, storeId, who, t } = ctx(c);
  const pid = uuidv7(t);
  const row = promoRow(req);
  await runBatch(c, [
    db.insert(s.promotions).values({ id: pid, store_id: storeId, ...row, used: 0, created_by: who.id, created_at: t, updated_at: t }),
    auditStmt(db, { store_id: storeId, type: AuditType.PROMO_EDIT, at: t, staff: who, reason: `Tạo KM: ${req.name}${req.active ? '' : ' (tắt)'}`, data: { id: pid, new: row } }),
  ]);
  menuChanged(c);
  return c.json({ id: pid }, 201);
});

/** Sửa / bật-tắt: gửi phần muốn đổi; server gộp với bản cũ rồi kiểm tra lại toàn bộ. */
promo.patch('/promotions/:id', PROMO, async (c) => {
  const patch = await body(c, PromoBase.partial());
  const pid = c.req.param('id');
  const { db, storeId, who, t } = ctx(c);
  const old = await db.select().from(s.promotions).where(and(eq(s.promotions.store_id, storeId), eq(s.promotions.id, pid))).get();
  if (!old) throw err.notFound('Không tìm thấy khuyến mãi');
  const cur = toPromotion(old);
  const merged = PromoInput.parse({
    name: cur.name, type: cur.type, value: cur.value, max_discount: cur.max_discount, min_order: cur.min_order, buy: cur.buy, gift: cur.gift, combo: cur.combo,
    hours: cur.hours, weekdays: cur.weekdays, start_date: cur.start_date, end_date: cur.end_date, channels: cur.channels, usage_limit: cur.usage_limit,
    per_customer: cur.per_customer, active: cur.active, ...stripUndefined(patch),
  });
  await assertPromoUnits(c, merged);
  const row = promoRow(merged);
  const onlyToggle = Object.keys(stripUndefined(patch)).every((k) => k === 'active');
  await runBatch(c, [
    db.update(s.promotions).set({ ...row, updated_at: t }).where(and(eq(s.promotions.store_id, storeId), eq(s.promotions.id, pid))),
    auditStmt(db, {
      store_id: storeId, type: AuditType.PROMO_EDIT, at: t, staff: who,
      reason: onlyToggle ? `${merged.active ? 'Bật' : 'Tắt'} KM: ${merged.name}` : `Sửa KM: ${old.name}`,
      data: { id: pid, old: { ...old, store_id: undefined }, new: row },
    }),
  ]);
  menuChanged(c);
  return c.json({ id: pid, active: merged.active });
});

/**
 * Báo cáo KM (promotions.md "Báo cáo KM"): lượt dùng, tổng giảm, doanh thu đơn có KM vs không, chi phí KM / ngày.
 * Tính trên đơn không hủy theo ngày kinh doanh. Tặng món: `discount` = 0 trên đơn nên chỉ đếm lượt.
 */
promo.get('/promotions/report', PROMO, async (c) => {
  const { db, storeId } = ctx(c);
  const to = c.req.query('to') ?? businessDate(now());
  const from = c.req.query('from') ?? businessDate(now() - 29 * 86_400_000);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(from) || !/^\d{4}-\d{2}-\d{2}$/.test(to) || from > to) throw err.bad('Khoảng ngày không hợp lệ');
  const [promos, groups] = await db.batch([
    db.select().from(s.promotions).where(eq(s.promotions.store_id, storeId)),
    db
      .select({ ref: s.orders.discount_ref, n: sql<number>`count(*)`, discount: sql<number>`coalesce(sum(${s.orders.discount}), 0)`, revenue: sql<number>`coalesce(sum(${s.orders.total}), 0)` })
      .from(s.orders)
      .where(and(eq(s.orders.store_id, storeId), gte(s.orders.business_date, from), lte(s.orders.business_date, to), ne(s.orders.status, 'void')))
      .groupBy(s.orders.discount_ref),
  ]);
  const ids = new Set(promos.map((p) => p.id));
  const withPromo = groups.filter((g) => g.ref && ids.has(g.ref));
  const without = groups.filter((g) => !g.ref || !ids.has(g.ref));
  const sum = (a: typeof groups, k: 'n' | 'discount' | 'revenue') => a.reduce((x, g) => x + Number(g[k]), 0);
  const days = Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000) + 1;
  const totalDiscount = sum(withPromo, 'discount');
  return c.json({
    from,
    to,
    days,
    items: promos.map((p) => {
      const g = groups.find((x) => x.ref === p.id);
      return { id: p.id, name: p.name, type: p.type, active: p.active, used_total: p.used, orders: Number(g?.n ?? 0), discount: Number(g?.discount ?? 0), revenue: Number(g?.revenue ?? 0) };
    }),
    with_promo: { orders: sum(withPromo, 'n'), revenue: sum(withPromo, 'revenue'), discount: totalDiscount },
    without_promo: { orders: sum(without, 'n'), revenue: sum(without, 'revenue') },
    cost_per_day: days > 0 ? Math.round(totalDiscount / days) : 0,
  });
});

settingsRoutes.route('/', promo);

function stripUndefined<T extends Record<string, unknown>>(o: T): Partial<T> {
  return Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined)) as Partial<T>;
}

// =================================================================== EP-62 Nhân viên
const staffR = new Hono<AppEnv>();

async function getRole(c: Context<AppEnv>, roleId: string) {
  const { db, storeId } = ctx(c);
  const r = await db.select().from(s.roles).where(and(eq(s.roles.store_id, storeId), eq(s.roles.id, roleId))).get();
  if (!r) throw err.bad('Vai trò không tồn tại');
  return r;
}

async function getStaff(c: Context<AppEnv>, staffId: string) {
  const { db, storeId } = ctx(c);
  const st = await db.select().from(s.staff).where(and(eq(s.staff.store_id, storeId), eq(s.staff.id, staffId))).get();
  if (!st) throw err.notFound('Không tìm thấy nhân viên');
  return st;
}

/** PIN 5 số, không dễ đoán, không trùng NV khác trong quán (SEC-02). */
async function pinFields(c: Context<AppEnv>, pin: string, staffId: string) {
  if (isWeakPin(pin)) throw err.rule(ErrorCode.PIN_WEAK, 'PIN dễ đoán (số giống nhau / dãy liên tiếp), chọn PIN khác');
  const { db, storeId } = ctx(c);
  const lookup = await pinLookup(storeId, pin, c.env.PIN_PEPPER);
  const dup = await db.select({ id: s.staff.id }).from(s.staff).where(and(eq(s.staff.store_id, storeId), eq(s.staff.pin_lookup, lookup), ne(s.staff.id, staffId))).get();
  if (dup) throw err.rule(ErrorCode.PIN_WEAK, 'PIN này không dùng được, chọn PIN khác');
  const salt = randomHex(16);
  return { pin_salt: salt, pin_hash: await hashPin(pin, salt, c.env.PIN_PEPPER), pin_lookup: lookup };
}

/** Chỉ Chủ được gán / sửa tài khoản có vai trò gốc Chủ hoặc QL. */
function assertCanTouch(c: Context<AppEnv>, base: string) {
  if ((base === 'owner' || base === 'manager') && c.get('session').base !== 'owner') {
    throw err.forbidden(ErrorCode.FORBIDDEN, 'Chỉ chủ được sửa tài khoản Chủ / Quản lý');
  }
}

async function activeOwnerCount(c: Context<AppEnv>, exceptId: string) {
  const { db, storeId } = ctx(c);
  const rows = await db
    .select({ id: s.staff.id })
    .from(s.staff)
    .innerJoin(s.roles, and(eq(s.roles.store_id, s.staff.store_id), eq(s.roles.id, s.staff.role_id)))
    .where(and(eq(s.staff.store_id, storeId), eq(s.roles.base, 'owner'), eq(s.staff.active, true), eq(s.staff.locked, false), ne(s.staff.id, exceptId)))
    .all();
  return rows.length;
}

// Danh sách NV + vai trò (QL và Chủ xem). Không bao giờ trả mã băm PIN.
staffR.get('/staff', SESSION, requireBase('owner', 'manager'), async (c) => {
  const { db, storeId } = ctx(c);
  const [rows, roles, logins] = await db.batch([
    db.select().from(s.staff).where(eq(s.staff.store_id, storeId)),
    db.select().from(s.roles).where(eq(s.roles.store_id, storeId)),
    db
      .select({ staff_id: s.auditLog.staff_id, at: sql<number>`max(${s.auditLog.created_at})` })
      .from(s.auditLog)
      .where(and(eq(s.auditLog.store_id, storeId), inArray(s.auditLog.type, [AuditType.LOGIN, AuditType.LOGIN_OFFLINE])))
      .groupBy(s.auditLog.staff_id),
  ]);
  return c.json({
    items: rows
      .sort((a, b) => a.name.localeCompare(b.name, 'vi'))
      .map((x) => {
        const r = roles.find((y) => y.id === x.role_id);
        const last = logins.find((l) => l.staff_id === x.id)?.at;
        return {
          id: x.id,
          name: x.name,
          role_id: x.role_id,
          role_name: r?.name ?? x.role_id,
          base: r?.base ?? 'none',
          login: r?.login ?? false,
          phone: x.phone,
          shift: x.shift,
          active: x.active,
          locked: x.locked,
          has_pin: !!x.pin_hash,
          pin_locked_until: x.pin_locked_until && x.pin_locked_until > now() ? iso(x.pin_locked_until) : null,
          last_login: last ? iso(Number(last)) : null,
          wage_type: x.wage_type,
          wage_rate: x.wage_rate,
        };
      }),
    roles: roles.map((r) => ({ id: r.id, name: r.name, base: r.base, login: r.login })),
  });
});

// Lịch sử đăng nhập (management-panel.md "Nhân viên").
staffR.get('/staff/:id/logins', SESSION, requireBase('owner', 'manager'), async (c) => {
  const st = await getStaff(c, c.req.param('id'));
  const { db, storeId } = ctx(c);
  const rows = await db
    .select()
    .from(s.auditLog)
    .where(and(eq(s.auditLog.store_id, storeId), eq(s.auditLog.staff_id, st.id), inArray(s.auditLog.type, [AuditType.LOGIN, AuditType.LOGIN_OFFLINE, AuditType.LOGOUT, AuditType.PIN_FAIL, AuditType.PIN_LOCKED])))
    .orderBy(desc(s.auditLog.created_at))
    .limit(100)
    .all();
  const devs = await db.select({ id: s.devices.id, name: s.devices.name }).from(s.devices).where(eq(s.devices.store_id, storeId)).all();
  return c.json({
    items: rows.map((r) => ({ id: r.id, type: r.type, at: iso(r.created_at), device: devs.find((d) => d.id === r.device_id)?.name ?? r.device_id, reason: r.reason })),
  });
});

const StaffCreate = z.object({
  name: z.string().trim().min(1).max(40),
  role_id: id,
  phone: phoneSchema.nullable().default(null),
  shift: z.string().trim().max(20).nullable().default(null),
  pin: pinSchema.nullable().default(null),
  wage_type: z.enum(['hourly', 'daily', 'monthly']).default('daily'),
  wage_rate: z.number().int().min(0).max(100_000_000).default(0),
});

staffR.post('/staff', SESSION, requirePerm('staff.create'), async (c) => {
  const req = await body(c, StaffCreate);
  const role = await getRole(c, req.role_id);
  assertCanTouch(c, role.base);
  if (role.login && !req.pin) throw err.bad('Vai trò có đăng nhập: phải đặt PIN 5 số');
  const { db, storeId, who, t } = ctx(c);
  const sid = uuidv7(t);
  const pin = req.pin && role.login ? await pinFields(c, req.pin, sid) : { pin_salt: null, pin_hash: null, pin_lookup: null };
  await runBatch(c, [
    db.insert(s.staff).values({ id: sid, store_id: storeId, name: req.name, role_id: role.id, phone: req.phone, shift: req.shift || null, wage_type: req.wage_type, wage_rate: req.wage_rate, active: true, locked: false, ...pin, created_at: t, updated_at: t }),
    auditStmt(db, { store_id: storeId, type: AuditType.STAFF_EDIT, at: t, staff: who, device_id: c.get('device').id, reason: `Tạo tài khoản: ${req.name} (${role.name})` }),
  ]);
  menuChanged(c);
  return c.json({ id: sid }, 201);
});

const StaffPatch = z.object({
  name: z.string().trim().min(1).max(40).optional(),
  role_id: id.optional(),
  phone: phoneSchema.nullable().optional(),
  shift: z.string().trim().max(20).nullable().optional(),
  locked: z.boolean().optional(),
  active: z.boolean().optional(),
  wage_type: z.enum(['hourly', 'daily', 'monthly']).optional(),
  wage_rate: z.number().int().min(0).max(100_000_000).optional(),
});

staffR.patch('/staff/:id', SESSION, requirePerm('staff.create'), async (c) => {
  const req = await body(c, StaffPatch);
  const st = await getStaff(c, c.req.param('id'));
  const { db, storeId, me, who, t } = ctx(c);
  const curRole = await getRole(c, st.role_id);
  assertCanTouch(c, curRole.base);
  const newRole = req.role_id && req.role_id !== st.role_id ? await getRole(c, req.role_id) : null;
  if (newRole) assertCanTouch(c, newRole.base);
  if (newRole?.login && !st.pin_hash) throw err.bad('Vai trò mới cần đăng nhập: đặt PIN cho NV này trước');
  const disabling = req.locked === true || req.active === false || (newRole && newRole.base !== 'owner');
  if (st.id === me.staff_id && (req.locked === true || req.active === false)) throw err.rule(ErrorCode.VALIDATION, 'Không tự khóa tài khoản của mình');
  if (curRole.base === 'owner' && disabling && (await activeOwnerCount(c, st.id)) === 0) throw err.rule(ErrorCode.VALIDATION, 'Quán phải còn ít nhất 1 tài khoản Chủ đang hoạt động');

  const fields = stripUndefined(req);
  const changes: string[] = [];
  if (req.name !== undefined && req.name !== st.name) changes.push(`tên ${st.name} → ${req.name}`);
  if (newRole) changes.push(`vai trò ${curRole.name} → ${newRole.name}`);
  if (req.phone !== undefined && req.phone !== st.phone) changes.push('SĐT');
  if (req.shift !== undefined && req.shift !== st.shift) changes.push(`ca ${st.shift ?? '—'} → ${req.shift ?? '—'}`);
  if (req.locked !== undefined && req.locked !== st.locked) changes.push(req.locked ? 'KHÓA tài khoản' : 'mở khóa');
  if (req.active !== undefined && req.active !== st.active) changes.push(req.active ? 'đi làm lại' : 'nghỉ việc');
  if (req.wage_type !== undefined && req.wage_type !== st.wage_type) changes.push(`lương ${st.wage_type} → ${req.wage_type}`);
  if (req.wage_rate !== undefined && req.wage_rate !== st.wage_rate) changes.push(`đơn giá lương ${st.wage_rate} → ${req.wage_rate}`);
  if (!changes.length) return c.json({ id: st.id, changed: false });

  const stmts: Stmt[] = [
    db.update(s.staff).set({ ...fields, ...(req.locked === false ? { pin_fails: 0, pin_locked_until: null } : {}), updated_at: t }).where(and(eq(s.staff.store_id, storeId), eq(s.staff.id, st.id))),
  ];
  // Khóa / nghỉ việc → đóng mọi phiên đang mở và xóa mã băm PIN offline (không đăng nhập offline được nữa).
  if (req.locked === true || req.active === false) {
    stmts.push(
      db.update(s.sessions).set({ closed_at: t, updated_at: t }).where(and(eq(s.sessions.staff_id, st.id), sql`${s.sessions.closed_at} IS NULL`)),
      db.delete(s.deviceStaffPins).where(eq(s.deviceStaffPins.staff_id, st.id)),
    );
  }
  stmts.push(auditStmt(db, { store_id: storeId, type: AuditType.STAFF_EDIT, at: t, staff: who, device_id: c.get('device').id, reason: `${st.name}: ${changes.join(', ')}`, data: { staff_id: st.id, changes: fields } }));
  await runBatch(c, stmts);
  menuChanged(c);
  return c.json({ id: st.id, changed: true });
});

// Đặt lại PIN — chỉ Chủ (auth-permissions.md "Quy tắc bảo mật" 2).
staffR.post('/staff/:id/reset-pin', SESSION, requireBase('owner'), requirePerm('staff.resetPin'), async (c) => {
  const req = await body(c, z.object({ pin: pinSchema }));
  const st = await getStaff(c, c.req.param('id'));
  const role = await getRole(c, st.role_id);
  if (!role.login) throw err.bad('Vai trò này không đăng nhập, không cần PIN');
  const pin = await pinFields(c, req.pin, st.id);
  const { db, storeId, who, t } = ctx(c);
  await runBatch(c, [
    db.update(s.staff).set({ ...pin, pin_fails: 0, pin_locked_until: null, updated_at: t }).where(and(eq(s.staff.store_id, storeId), eq(s.staff.id, st.id))),
    // PIN cũ không còn dùng được offline (LDB-09).
    db.delete(s.deviceStaffPins).where(eq(s.deviceStaffPins.staff_id, st.id)),
    auditStmt(db, { store_id: storeId, type: AuditType.PIN_RESET, at: t, staff: who, device_id: c.get('device').id, reason: `Đặt lại PIN: ${st.name}` }),
  ]);
  menuChanged(c);
  return c.json({ ok: true });
});

settingsRoutes.route('/', staffR);

// =================================================================== EP-63 Vai trò & phân quyền (chỉ Chủ)
const perm = new Hono<AppEnv>();

/** Vai trò gốc không xóa được (entities.md "5 vai trò mặc định": owner/manager/staff là vai trò gốc). */
const BASE_ROLE_IDS = new Set(['owner', 'manager', 'staff']);

function validMatrix(input: Record<string, unknown>): PermMatrix {
  const out: PermMatrix = {};
  for (const [k, v] of Object.entries(input)) {
    const def = PERMISSIONS.find((p) => p.key === k);
    if (!def) throw err.bad(`Quyền không tồn tại: ${k}`);
    const ok =
      (def.kind === 'bool' && typeof v === 'boolean') ||
      (def.kind === 'lvl2' && (v === 'yes' || v === 'no')) ||
      (def.kind === 'lvl3' && (v === 'yes' || v === 'ask' || v === 'no')) ||
      (def.kind === 'num' && typeof v === 'number' && Number.isInteger(v) && v >= 0 && v <= Number.MAX_SAFE_INTEGER);
    if (!ok) throw err.bad(`Giá trị không hợp lệ cho "${def.label}"`);
    out[k] = v as PermValue;
  }
  return out;
}

function emptyMatrix(): PermMatrix {
  return Object.fromEntries(PERMISSIONS.map((p) => [p.key, p.kind === 'num' ? 0 : p.kind === 'bool' ? false : 'no'])) as PermMatrix;
}

function fullMatrix(m: PermMatrix, base: string): PermMatrix {
  const def = base === 'owner' || base === 'manager' || base === 'staff' ? defaultMatrix(base) : emptyMatrix();
  return { ...def, ...m };
}

function diffMatrix(a: PermMatrix, b: PermMatrix) {
  return PERMISSIONS.filter((p) => a[p.key] !== b[p.key]).map((p) => ({ key: p.key, label: p.label, old: a[p.key] ?? null, new: b[p.key] ?? null }));
}

async function rolesWithCount(c: Context<AppEnv>) {
  const { db, storeId } = ctx(c);
  const [roles, staff] = await db.batch([
    db.select().from(s.roles).where(eq(s.roles.store_id, storeId)),
    db.select({ role_id: s.staff.role_id, name: s.staff.name, active: s.staff.active }).from(s.staff).where(eq(s.staff.store_id, storeId)),
  ]);
  // Thứ tự như prototype: Chủ, Quản lý, rồi các vai trò khác theo thứ tự tạo.
  const rank = (b: string) => (b === 'owner' ? 0 : b === 'manager' ? 1 : 2);
  roles.sort((a, b) => rank(a.base) - rank(b.base) || a.created_at - b.created_at || a.name.localeCompare(b.name, 'vi'));
  return roles.map((r) => ({
    id: r.id,
    name: r.name,
    base: r.base,
    login: r.login,
    permissions: fullMatrix(JSON.parse(r.permissions) as PermMatrix, r.base),
    staff_count: staff.filter((x) => x.role_id === r.id).length,
    staff_names: staff.filter((x) => x.role_id === r.id && x.active).map((x) => x.name),
    deletable: !BASE_ROLE_IDS.has(r.id) && r.base !== 'owner',
  }));
}

async function getRoleRow(c: Context<AppEnv>, roleId: string) {
  const { db, storeId } = ctx(c);
  const r = await db.select().from(s.roles).where(and(eq(s.roles.store_id, storeId), eq(s.roles.id, roleId))).get();
  if (!r) throw err.notFound('Không tìm thấy vai trò');
  return r;
}

perm.get('/settings/permissions', OWNER, async (c) => {
  return c.json({ permissions: PERMISSIONS, roles: await rolesWithCount(c) });
});

async function saveMatrix(c: Context<AppEnv>, roleId: string, input: Record<string, unknown>) {
  const r = await getRoleRow(c, roleId);
  if (r.base === 'owner') throw err.rule(ErrorCode.VALIDATION, 'Chủ luôn toàn quyền, không sửa được');
  const old = fullMatrix(JSON.parse(r.permissions) as PermMatrix, r.base);
  const next = { ...old, ...validMatrix(input) };
  const diff = diffMatrix(old, next);
  if (!diff.length) return { id: r.id, changed: 0 };
  const { db, storeId, who, t } = ctx(c);
  await runBatch(c, [
    db.update(s.roles).set({ permissions: JSON.stringify(next), updated_at: t }).where(and(eq(s.roles.store_id, storeId), eq(s.roles.id, r.id))),
    auditStmt(db, { store_id: storeId, type: AuditType.ROLE_EDIT, at: t, staff: who, device_id: c.get('device').id, reason: `Phân quyền ${r.name}: ${diff.map((d) => `${d.label} ${String(d.old)} → ${String(d.new)}`).join('; ')}`, data: { role_id: r.id, diff } }),
  ]);
  menuChanged(c);
  return { id: r.id, changed: diff.length };
}

// EP-63: sửa bảng phân quyền 1 vai trò (chỉ gửi các ô thay đổi).
perm.patch('/settings/permissions', OWNER, async (c) => {
  const req = await body(c, z.object({ role_id: id, permissions: z.record(z.string(), z.unknown()) }));
  return c.json(await saveMatrix(c, req.role_id, req.permissions));
});

const RoleCreate = z.object({
  name: z.string().trim().min(1).max(40),
  /** Sao chép từ vai trò có sẵn; không có thì dùng `base` + ma trận mặc định của vai trò gốc. */
  copy_from: id.optional(),
  base: z.enum(['manager', 'staff', 'none']).optional(),
  login: z.boolean().optional(),
  permissions: z.record(z.string(), z.unknown()).optional(),
});

perm.post('/settings/roles', OWNER, async (c) => {
  const req = await body(c, RoleCreate);
  const src = req.copy_from ? await getRoleRow(c, req.copy_from) : null;
  if (src?.base === 'owner') throw err.rule(ErrorCode.VALIDATION, 'Không sao chép vai trò Chủ');
  const base = req.base ?? (src?.base as 'manager' | 'staff' | 'none' | undefined) ?? 'staff';
  const login = req.login ?? src?.login ?? base !== 'none';
  let m = src ? fullMatrix(JSON.parse(src.permissions) as PermMatrix, src.base) : fullMatrix({}, base);
  if (req.permissions) m = { ...m, ...validMatrix(req.permissions) };
  const { db, storeId, who, t } = ctx(c);
  const dup = await db.select({ id: s.roles.id }).from(s.roles).where(and(eq(s.roles.store_id, storeId), eq(s.roles.name, req.name))).get();
  if (dup) throw err.conflict(ErrorCode.CONFLICT, 'Tên vai trò đã có');
  const rid = uuidv7(t);
  await runBatch(c, [
    db.insert(s.roles).values({ id: rid, store_id: storeId, name: req.name, base, login, permissions: JSON.stringify(m), created_at: t, updated_at: t }),
    auditStmt(db, { store_id: storeId, type: AuditType.ROLE_EDIT, at: t, staff: who, device_id: c.get('device').id, reason: src ? `Sao chép vai trò ${src.name} → ${req.name}` : `Tạo vai trò: ${req.name}`, data: { role_id: rid, base, login, permissions: m } }),
  ]);
  return c.json({ id: rid }, 201);
});

perm.patch('/settings/roles/:id', OWNER, async (c) => {
  const req = await body(c, z.object({ name: z.string().trim().min(1).max(40).optional(), login: z.boolean().optional(), permissions: z.record(z.string(), z.unknown()).optional() }));
  const r = await getRoleRow(c, c.req.param('id'));
  const { db, storeId, who, t } = ctx(c);
  if (req.login !== undefined && req.login !== r.login) {
    if (r.base === 'owner' && !req.login) throw err.rule(ErrorCode.VALIDATION, 'Chủ phải đăng nhập được');
    if (req.login) {
      const noPin = await db.select({ id: s.staff.id }).from(s.staff).where(and(eq(s.staff.store_id, storeId), eq(s.staff.role_id, r.id), sql`${s.staff.pin_hash} IS NULL`)).get();
      if (noPin) throw err.rule(ErrorCode.VALIDATION, 'Còn NV thuộc vai trò này chưa có PIN, đặt PIN trước');
    }
  }
  const stmts: Stmt[] = [];
  const set: Partial<typeof s.roles.$inferInsert> = {};
  if (req.name && req.name !== r.name) {
    const dup = await db.select({ id: s.roles.id }).from(s.roles).where(and(eq(s.roles.store_id, storeId), eq(s.roles.name, req.name), ne(s.roles.id, r.id))).get();
    if (dup) throw err.conflict(ErrorCode.CONFLICT, 'Tên vai trò đã có');
    set.name = req.name;
  }
  if (req.login !== undefined && req.login !== r.login) set.login = req.login;
  if (Object.keys(set).length) {
    stmts.push(
      db.update(s.roles).set({ ...set, updated_at: t }).where(and(eq(s.roles.store_id, storeId), eq(s.roles.id, r.id))),
      auditStmt(db, { store_id: storeId, type: AuditType.ROLE_EDIT, at: t, staff: who, device_id: c.get('device').id, reason: `Vai trò ${r.name}${set.name ? ` → ${set.name}` : ''}${set.login !== undefined ? ` · đăng nhập: ${set.login ? 'Có' : 'Không'}` : ''}`, data: { role_id: r.id, old: { name: r.name, login: r.login }, new: set } }),
    );
    // Vai trò không đăng nhập → đóng phiên đang mở của NV thuộc vai trò.
    if (set.login === false) {
      stmts.push(db.update(s.sessions).set({ closed_at: t, updated_at: t }).where(and(sql`${s.sessions.closed_at} IS NULL`, inArray(s.sessions.staff_id, db.select({ id: s.staff.id }).from(s.staff).where(and(eq(s.staff.store_id, storeId), eq(s.staff.role_id, r.id)))))));
    }
  }
  await runBatch(c, stmts);
  const res = req.permissions ? await saveMatrix(c, r.id, req.permissions) : null;
  if (stmts.length && !res) menuChanged(c);
  return c.json({ id: r.id });
});

perm.delete('/settings/roles/:id', OWNER, async (c) => {
  const r = await getRoleRow(c, c.req.param('id'));
  if (BASE_ROLE_IDS.has(r.id) || r.base === 'owner') throw err.rule(ErrorCode.VALIDATION, 'Không xóa được vai trò gốc');
  const { db, storeId, who, t } = ctx(c);
  const used = await db.select({ id: s.staff.id }).from(s.staff).where(and(eq(s.staff.store_id, storeId), eq(s.staff.role_id, r.id))).get();
  if (used) throw err.conflict(ErrorCode.CONFLICT, 'Còn nhân viên dùng vai trò này, đổi vai trò cho họ trước');
  await runBatch(c, [
    db.delete(s.roles).where(and(eq(s.roles.store_id, storeId), eq(s.roles.id, r.id))),
    auditStmt(db, { store_id: storeId, type: AuditType.ROLE_EDIT, at: t, staff: who, device_id: c.get('device').id, reason: `Xóa vai trò: ${r.name}` }),
  ]);
  return c.json({ ok: true });
});

// So sánh 2 vai trò cạnh nhau.
perm.get('/settings/roles/compare', OWNER, async (c) => {
  const a = await getRoleRow(c, c.req.query('a') ?? '');
  const b = await getRoleRow(c, c.req.query('b') ?? '');
  const ma = fullMatrix(JSON.parse(a.permissions) as PermMatrix, a.base);
  const mb = fullMatrix(JSON.parse(b.permissions) as PermMatrix, b.base);
  return c.json({
    a: { id: a.id, name: a.name, base: a.base, login: a.login },
    b: { id: b.id, name: b.name, base: b.base, login: b.login },
    rows: PERMISSIONS.map((p) => ({ key: p.key, label: p.label, group: p.group, kind: p.kind, a: a.base === 'owner' ? 'owner' : ma[p.key] ?? null, b: b.base === 'owner' ? 'owner' : mb[p.key] ?? null, same: a.base === b.base && a.base === 'owner' ? true : ma[p.key] === mb[p.key] })),
  });
});

settingsRoutes.route('/', perm);

// =================================================================== EP-64 Thông tin quán (chỉ Chủ)
const store = new Hono<AppEnv>();

const permille = z.number().int().min(0).max(1000);
const vnd = z.number().int().min(0).max(10_000_000_000);
const StorePatch = z.object({
  name: z.string().trim().min(1).max(80),
  address: z.string().trim().max(200),
  phone: z.string().trim().max(20),
  wifi_note: z.string().trim().max(120),
  zalo_oa_url: z.string().trim().url().max(200).nullable(),
  bank_bin: z.string().regex(/^\d{6}$/, 'Mã ngân hàng (BIN) gồm 6 số').nullable(),
  bank_account: z.string().regex(/^[0-9A-Za-z]{4,30}$/, 'Số tài khoản không hợp lệ').nullable(),
  bank_account_name: z.string().trim().max(80).nullable(),
  milestone_gift_item_id: id.nullable(),
  tax_rate: permille,
  tax_vat: permille,
  tax_pit: permille,
  tax_threshold: vnd,
  tax_ex_app: z.boolean(),
  tax_mode: z.enum(['all', 'over']),
  app_fee: z.object({ GrabFood: permille, ShopeeFood: permille }),
  fixed_cost: z.object({ rent: vnd, salary: vnd, util: vnd, other: vnd }),
  /** Cài đặt › Hạn mức: mức lệch két chấp nhận (shift-cashier.md "Mức lệch"). */
  cash_diff_limit: z.number().int().min(0).max(10_000_000),
  /** Ngưỡng food cost % (phần nghìn, VD 400 = 40%). */
  food_cost_threshold: z.number().int().min(100).max(800),
  paid_leave: z.boolean(),
}).partial();

function parseFixed(j: string) {
  const o = JSON.parse(j) as Record<string, number>;
  // entities.md: Store ghi {rent, salary, util, other}; bảng FixedCost ghi `utility` — đọc cả hai, lưu `util`.
  return { rent: o.rent ?? 0, salary: o.salary ?? 0, util: o.util ?? o.utility ?? 0, other: o.other ?? 0 };
}

function storeOut(st: typeof s.stores.$inferSelect) {
  return {
    id: st.id,
    name: st.name,
    address: st.address,
    phone: st.phone,
    wifi_note: st.wifi_note,
    zalo_oa_url: st.zalo_oa_url,
    bank_bin: st.bank_bin,
    bank_account: st.bank_account,
    bank_account_name: st.bank_account_name,
    milestone_gift_item_id: st.milestone_gift_item_id,
    tax_rate: st.tax_rate,
    tax_vat: st.tax_vat,
    tax_pit: st.tax_pit,
    tax_threshold: st.tax_threshold,
    tax_ex_app: st.tax_ex_app,
    tax_mode: st.tax_mode,
    app_fee: { GrabFood: 0, ShopeeFood: 0, ...(JSON.parse(st.app_fee) as Record<string, number>) },
    fixed_cost: parseFixed(st.fixed_cost),
    opening_cash: st.opening_cash,
    opening_bank: st.opening_bank,
    books_start: st.books_start,
    locked_until: st.locked_until,
    cash_diff_limit: st.cash_diff_limit,
    food_cost_threshold: st.food_cost_threshold,
    paid_leave: st.paid_leave,
  };
}

async function loadStore(c: Context<AppEnv>) {
  const { db, storeId } = ctx(c);
  const st = await db.select().from(s.stores).where(eq(s.stores.id, storeId)).get();
  if (!st) throw err.notFound('Không tìm thấy quán');
  return st;
}

store.get('/settings/store', OWNER, async (c) => {
  const st = await loadStore(c);
  // Cài đặt › Thanh toán & thiết bị "Báo có tự động": lần cuối nhận báo có từ webhook ngân hàng (SePay).
  const last = await c.get('db').select({ at: sql<number | null>`max(${s.bankTransactions.received_at})` }).from(s.bankTransactions).where(eq(s.bankTransactions.store_id, st.id)).get();
  return c.json({ store: storeOut(st), bank_feed_last_at: last?.at ? iso(last.at) : null });
});

store.patch('/settings/store', OWNER, async (c) => {
  const req = stripUndefined(await body(c, StorePatch));
  const st = await loadStore(c);
  const { db, storeId, who, t } = ctx(c);
  if (req.milestone_gift_item_id) {
    const it = await db.select({ id: s.menuItems.id }).from(s.menuItems).where(and(eq(s.menuItems.store_id, storeId), eq(s.menuItems.id, req.milestone_gift_item_id), isNull(s.menuItems.deleted_at))).get();
    if (!it) throw err.bad('Món tặng mốc thưởng không tồn tại');
  }
  const bank = [req.bank_bin, req.bank_account].some((v) => v !== undefined);
  const nb = { bin: req.bank_bin !== undefined ? req.bank_bin : st.bank_bin, acc: req.bank_account !== undefined ? req.bank_account : st.bank_account };
  if (bank && !!nb.bin !== !!nb.acc) throw err.bad('Nhập đủ mã ngân hàng và số tài khoản');
  const old = storeOut(st);
  const set: Partial<typeof s.stores.$inferInsert> = {};
  const diff: Array<{ field: string; old: unknown; new: unknown }> = [];
  for (const [k, v] of Object.entries(req) as Array<[keyof typeof req, unknown]>) {
    const ov = old[k as keyof typeof old];
    if (JSON.stringify(ov) === JSON.stringify(v)) continue;
    diff.push({ field: k, old: ov, new: v });
    (set as Record<string, unknown>)[k] = k === 'app_fee' || k === 'fixed_cost' ? JSON.stringify(v) : v;
  }
  if (!diff.length) return c.json({ store: old, changed: false });
  const LABEL: Record<string, string> = {
    name: 'Tên quán', address: 'Địa chỉ', phone: 'SĐT', wifi_note: 'WiFi', zalo_oa_url: 'Zalo OA', bank_bin: 'Ngân hàng', bank_account: 'Số TK', bank_account_name: 'Tên TK',
    milestone_gift_item_id: 'Món tặng mốc 20', tax_rate: 'Thuế ước tính', tax_vat: 'GTGT', tax_pit: 'TNCN', tax_threshold: 'Ngưỡng thuế', tax_ex_app: 'Không tính đơn app', tax_mode: 'Cách tính thuế',
    app_fee: 'Phí nền tảng', fixed_cost: 'Chi phí cố định', cash_diff_limit: 'Mức lệch két chấp nhận', food_cost_threshold: 'Ngưỡng food cost %', paid_leave: 'Nghỉ phép tính công',
  };
  await runBatch(c, [
    db.update(s.stores).set({ ...set, updated_at: t }).where(eq(s.stores.id, storeId)),
    auditStmt(db, {
      store_id: storeId, type: AuditType.SETTINGS, at: t, staff: who, device_id: c.get('device').id,
      reason: `Cài đặt quán: ${diff.map((d) => (d.field.startsWith('bank') ? `${LABEL[d.field]} ${String(d.old ?? '—')} → ${String(d.new ?? '—')}` : d.field === 'cash_diff_limit' ? `${LABEL[d.field]} ${money(d.old as number)} → ${money(d.new as number)}` : LABEL[d.field] ?? d.field)).join(', ')}`,
      data: { diff },
    }),
  ]);
  menuChanged(c);
  return c.json({ store: storeOut(await loadStore(c)), changed: true });
});

/**
 * Số dư đầu quỹ (bookkeeping.md "Số dư đầu quỹ"): nhập 1 lần; sửa về sau bắt buộc ghi lý do (ảnh hưởng toàn bộ Sổ quỹ).
 */
store.patch('/settings/opening', OWNER, async (c) => {
  const req = await body(c, z.object({ opening_cash: vnd, opening_bank: vnd, books_start: dateStr, reason: z.string().trim().max(200).optional() }));
  const st = await loadStore(c);
  const first = st.opening_cash == null && st.opening_bank == null && st.books_start == null;
  if (!first && !req.reason) throw err.bad('Sửa số dư đầu quỹ: bắt buộc ghi lý do');
  if (st.locked_until && req.books_start <= st.locked_until && req.books_start !== st.books_start) {
    throw err.conflict('DAY_LOCKED', `Sổ đã chốt đến ${st.locked_until}, không đổi ngày bắt đầu vào kỳ đã chốt`);
  }
  const { db, storeId, who, t } = ctx(c);
  const old = { opening_cash: st.opening_cash, opening_bank: st.opening_bank, books_start: st.books_start };
  await runBatch(c, [
    db.update(s.stores).set({ opening_cash: req.opening_cash, opening_bank: req.opening_bank, books_start: req.books_start, updated_at: t }).where(eq(s.stores.id, storeId)),
    auditStmt(db, {
      store_id: storeId, type: AuditType.BOOK_EDIT, at: t, staff: who, device_id: c.get('device').id,
      reason: `${first ? 'Nhập' : 'Sửa'} số dư đầu quỹ: két ${money(old.opening_cash)} → ${money(req.opening_cash)}, NH ${money(old.opening_bank)} → ${money(req.opening_bank)}, từ ${old.books_start ?? '—'} → ${req.books_start}${req.reason ? ` — ${req.reason}` : ''}`,
      data: { old, new: { opening_cash: req.opening_cash, opening_bank: req.opening_bank, books_start: req.books_start } },
    }),
  ]);
  return c.json({ store: storeOut(await loadStore(c)) });
});

settingsRoutes.route('/', store);
