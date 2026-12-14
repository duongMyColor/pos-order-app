/**
 * Schema D1 — data-model/entities.md + backend/10-database-d1.md.
 * Quy ước DB-02: id TEXT (UUIDv7), tiền INTEGER đồng, khối lượng INTEGER gram,
 * phần trăm INTEGER phần nghìn, thời gian INTEGER Unix ms, ngày kinh doanh TEXT YYYY-MM-DD.
 * DB-03: mọi bảng nghiệp vụ có store_id, created_at, updated_at.
 */
import { sql } from 'drizzle-orm';
import { check, index, integer, primaryKey, sqliteTable, text, uniqueIndex } from 'drizzle-orm/sqlite-core';

const ts = () => ({
  created_at: integer('created_at').notNull(),
  updated_at: integer('updated_at').notNull(),
});
const storeId = () => text('store_id').notNull();
const bool = (name: string) => integer(name, { mode: 'boolean' });
/** DB-02: enum = TEXT + CHECK (... IN (...)). */
const inList = (name: string, col: string, values: readonly string[], nullable = false) =>
  check(name, sql.raw(`${nullable ? `${col} IS NULL OR ` : ''}${col} IN (${values.map((v) => `'${v}'`).join(', ')})`));
const DEVICE_KINDS = ['pos', 'display', 'manage', 'print_bridge'] as const;
/** 7 danh mục chi EXP_CAT — expense.md (chủ dự án chốt 12/12/2026). */
export const EXPENSE_CATEGORIES = ['nhapthit', 'nhapphu', 'than', 'da', 'dien', 'luong', 'khac'] as const;

// ---------- 1. Cửa hàng ----------
export const stores = sqliteTable('stores', {
  id: text('id').primaryKey(),
  name: text('name').notNull(),
  address: text('address').notNull().default(''),
  phone: text('phone').notNull().default(''),
  tax_rate: integer('tax_rate').notNull().default(45),
  wifi_note: text('wifi_note').notNull().default(''),
  bank_bin: text('bank_bin'),
  bank_account: text('bank_account'),
  bank_account_name: text('bank_account_name'),
  zalo_oa_url: text('zalo_oa_url'),
  milestone_gift_item_id: text('milestone_gift_item_id'),
  /** Ngày kinh doanh mới nhất đã khóa sổ (DB-10). */
  locked_until: text('locked_until'),
  // Sổ sách (bookkeeping.md mục 5, entities.md Store)
  tax_vat: integer('tax_vat').notNull().default(30),
  tax_pit: integer('tax_pit').notNull().default(15),
  tax_threshold: integer('tax_threshold').notNull().default(1_000_000_000),
  tax_ex_app: bool('tax_ex_app').notNull().default(false),
  tax_mode: text('tax_mode', { enum: ['all'] }).notNull().default('all'),
  /** JSON {"GrabFood": 250, "ShopeeFood": 250} — phần nghìn. */
  app_fee: text('app_fee').notNull().default('{"GrabFood":250,"ShopeeFood":250}'),
  /** JSON {rent, salary, util, other} — đồng/tháng. */
  fixed_cost: text('fixed_cost').notNull().default('{"rent":0,"salary":0,"util":0,"other":0}'),
  opening_cash: integer('opening_cash'),
  opening_bank: integer('opening_bank'),
  books_start: text('books_start'),
  /** Mức lệch két chấp nhận (đồng) — lệch quá mức này máy báo chủ (shift-cashier.md, Cài đặt › Hạn mức). */
  cash_diff_limit: integer('cash_diff_limit').notNull().default(20_000),
  /** Ngưỡng food cost % — cảnh báo khi COGS/DT vượt ngưỡng (bookkeeping.md). Phần nghìn, default 400 = 40%. */
  food_cost_threshold: integer('food_cost_threshold').notNull().default(400),
  /** Nghỉ phép/ốm vẫn tính công (attendance.md v1.2). */
  paid_leave: bool('paid_leave').notNull().default(false),
  ...ts(),
}, () => [inList('stores_tax_mode', 'tax_mode', ['all'])]);

export const areas = sqliteTable('areas', {
  id: text('id').primaryKey(),
  store_id: storeId(),
  name: text('name').notNull(),
  ...ts(),
});

export const tables = sqliteTable('tables', {
  id: text('id').notNull(),
  store_id: storeId(),
  area_id: text('area_id'),
  name: text('name').notNull(),
  seats: integer('seats').notNull().default(4),
  ...ts(),
}, (t) => [primaryKey({ columns: [t.store_id, t.id] })]);

// ---------- 2. Nhân sự & thiết bị ----------
export const roles = sqliteTable('roles', {
  id: text('id').notNull(),
  store_id: storeId(),
  name: text('name').notNull(),
  base: text('base', { enum: ['owner', 'manager', 'staff', 'none'] }).notNull(),
  login: bool('login').notNull(),
  /** JSON PermMatrix. */
  permissions: text('permissions').notNull(),
  ...ts(),
}, (t) => [primaryKey({ columns: [t.store_id, t.id] }), inList('roles_base', 'base', ['owner', 'manager', 'staff', 'none'])]);

export const staff = sqliteTable('staff', {
  id: text('id').primaryKey(),
  store_id: storeId(),
  name: text('name').notNull(),
  role_id: text('role_id').notNull(),
  pin_hash: text('pin_hash'),
  pin_salt: text('pin_salt'),
  /** HMAC(PIN) dùng để tìm người duyệt theo PIN và chặn trùng PIN trong quán (SEC-02, SEC-08). */
  pin_lookup: text('pin_lookup'),
  phone: text('phone'),
  shift: text('shift'),
  active: bool('active').notNull().default(true),
  locked: bool('locked').notNull().default(false),
  pin_fails: integer('pin_fails').notNull().default(0),
  pin_locked_until: integer('pin_locked_until'),
  wage_type: text('wage_type', { enum: ['hourly', 'daily', 'monthly'] }).notNull().default('daily'),
  wage_rate: integer('wage_rate').notNull().default(0),
  ...ts(),
}, (t) => [
  index('staff_store').on(t.store_id),
  uniqueIndex('staff_pin_lookup').on(t.store_id, t.pin_lookup),
  inList('staff_wage_type', 'wage_type', ['hourly', 'daily', 'monthly']),
]);

export const devices = sqliteTable('devices', {
  id: text('id').primaryKey(),
  store_id: storeId(),
  kind: text('kind', { enum: DEVICE_KINDS }).notNull(),
  name: text('name').notNull(),
  token_hash: text('token_hash').notNull(),
  /** Salt riêng của máy cho mã băm PIN offline (LDB-09). */
  offline_salt: text('offline_salt').notNull(),
  revoked_at: integer('revoked_at'),
  last_seen_at: integer('last_seen_at'),
  ...ts(),
}, (t) => [uniqueIndex('devices_token').on(t.token_hash), inList('devices_kind', 'kind', DEVICE_KINDS)]);

export const pairingCodes = sqliteTable('pairing_codes', {
  code: text('code').primaryKey(),
  store_id: storeId(),
  kind: text('kind', { enum: DEVICE_KINDS }).notNull(),
  name: text('name').notNull(),
  created_by: text('created_by').notNull(),
  expires_at: integer('expires_at').notNull(),
  used_at: integer('used_at'),
  ...ts(),
}, () => [inList('pairing_kind', 'kind', DEVICE_KINDS)]);

export const sessions = sqliteTable('sessions', {
  token_hash: text('token_hash').primaryKey(),
  store_id: storeId(),
  device_id: text('device_id').notNull(),
  staff_id: text('staff_id').notNull(),
  expires_at: integer('expires_at').notNull(),
  closed_at: integer('closed_at'),
  ...ts(),
}, (t) => [index('sessions_staff').on(t.staff_id)]);

/** Mã băm PIN offline theo từng máy (LDB-09). */
export const deviceStaffPins = sqliteTable('device_staff_pins', {
  device_id: text('device_id').notNull(),
  staff_id: text('staff_id').notNull(),
  store_id: storeId(),
  hash: text('hash').notNull(),
  last_login_at: integer('last_login_at').notNull(),
  ...ts(),
}, (t) => [primaryKey({ columns: [t.device_id, t.staff_id] })]);

export const approverTokens = sqliteTable('approver_tokens', {
  token_hash: text('token_hash').primaryKey(),
  store_id: storeId(),
  approver_id: text('approver_id').notNull(),
  requester_id: text('requester_id').notNull(),
  action: text('action').notNull(),
  ref: text('ref'),
  reason: text('reason').notNull(),
  expires_at: integer('expires_at').notNull(),
  used_at: integer('used_at'),
  ...ts(),
});

// ---------- 3. Menu ----------
export const categories = sqliteTable('categories', {
  id: text('id').notNull(),
  store_id: storeId(),
  name: text('name').notNull(),
  sort: integer('sort').notNull().default(0),
  ...ts(),
}, (t) => [primaryKey({ columns: [t.store_id, t.id] })]);

export const stations = sqliteTable('stations', {
  id: text('id').notNull(),
  store_id: storeId(),
  name: text('name').notNull(),
  ...ts(),
}, (t) => [primaryKey({ columns: [t.store_id, t.id] })]);

export const menuItems = sqliteTable('menu_items', {
  id: text('id').notNull(),
  store_id: storeId(),
  category_id: text('category_id').notNull(),
  station_id: text('station_id'),
  name: text('name').notNull(),
  default_unit_id: text('default_unit_id'),
  available: bool('available').notNull().default(true),
  image: text('image'),
  sort: integer('sort').notNull().default(0),
  /** Xóa mềm: món đã xóa không hiện trên menu/POS; đơn cũ giữ tên món (order_items). */
  deleted_at: integer('deleted_at'),
  ...ts(),
}, (t) => [primaryKey({ columns: [t.store_id, t.id] })]);

export const menuUnits = sqliteTable('menu_units', {
  id: text('id').notNull(),
  store_id: storeId(),
  item_id: text('item_id').notNull(),
  name: text('name').notNull(),
  price: integer('price').notNull(),
  sort: integer('sort').notNull().default(0),
  ...ts(),
}, (t) => [primaryKey({ columns: [t.store_id, t.id] }), index('units_item').on(t.store_id, t.item_id)]);

/**
 * Quy đổi trừ kho của 1 đơn vị bán (MenuItemUnit.conversion). Tách bảng vì 1 đơn vị có thể trừ
 * nhiều thành phẩm (Cơm thập cẩm 0,08 kg vịt + 0,08 kg heo — menu-pricing.md).
 */
export const unitStock = sqliteTable('unit_stock', {
  store_id: storeId(),
  unit_id: text('unit_id').notNull(),
  product_id: text('product_id').notNull(),
  grams: integer('grams').notNull(),
  /** Phụ liệu kèm món — SIDE_COST (VND/đơn vị bán). */
  side_cost: integer('side_cost').notNull().default(0),
  ...ts(),
}, (t) => [primaryKey({ columns: [t.store_id, t.unit_id, t.product_id] })]);

export const optionGroups = sqliteTable('option_groups', {
  id: text('id').notNull(),
  store_id: storeId(),
  name: text('name').notNull(),
  multi: bool('multi').notNull(),
  ...ts(),
}, (t) => [primaryKey({ columns: [t.store_id, t.id] })]);

export const options = sqliteTable('options', {
  id: text('id').notNull(),
  store_id: storeId(),
  group_id: text('group_id').notNull(),
  name: text('name').notNull(),
  extra_price: integer('extra_price').notNull().default(0),
  sort: integer('sort').notNull().default(0),
  ...ts(),
}, (t) => [primaryKey({ columns: [t.store_id, t.id] })]);

export const itemOptionGroups = sqliteTable('item_option_groups', {
  store_id: storeId(),
  item_id: text('item_id').notNull(),
  group_id: text('group_id').notNull(),
  ...ts(),
}, (t) => [primaryKey({ columns: [t.store_id, t.item_id, t.group_id] })]);

export const channelPrices = sqliteTable('channel_prices', {
  store_id: storeId(),
  unit_id: text('unit_id').notNull(),
  source: text('source').notNull(),
  price: integer('price').notNull(),
  ...ts(),
}, (t) => [primaryKey({ columns: [t.store_id, t.unit_id, t.source] })]);

// ---------- 4. Kho thành phẩm ----------
export const finishedProducts = sqliteTable('finished_products', {
  id: text('id').notNull(),
  store_id: storeId(),
  name: text('name').notNull(),
  qty: integer('qty').notNull().default(0),
  low: integer('low').notNull().default(0),
  cost: integer('cost').notNull().default(0),
  per_con: integer('per_con'),
  /** Bộ đếm trong ngày (gram) — entities.md; cron 0:00 VN đặt lại về 0. */
  sold: integer('sold').notNull().default(0),
  discard: integer('discard').notNull().default(0),
  meal: integer('meal').notNull().default(0),
  shrink: integer('shrink').notNull().default(0),
  keep: bool('keep').notNull().default(false),
  off: bool('off').notNull().default(false),
  /** Lần gần nhất tồn về 0 (bán / bỏ) — cột "Hết hàng lúc" (migration 0005). */
  sold_out_at: integer('sold_out_at'),
  ...ts(),
}, (t) => [primaryKey({ columns: [t.store_id, t.id] })]);

/**
 * StockMove (entities.md) — lưu ở bảng `stock_logs` (DB-05, DB-08). Chỉ thêm dòng; chỉ được
 * cập nhật các cột hủy phiếu (`void`, `void_reason`, `voided_by`, `voided_at`) — trigger kiểm soát.
 * Bán hàng không ghi vào đây: trừ `finished_products.qty` và cộng `sold`.
 */
export const stockLogs = sqliteTable('stock_logs', {
  id: text('id').primaryKey(),
  store_id: storeId(),
  business_date: text('business_date').notNull(),
  product_id: text('product_id').notNull(),
  type: text('type', { enum: ['in', 'out', 'meal', 'count'] }).notNull(),
  /** Gram. */
  qty: integer('qty').notNull(),
  con: integer('con'),
  /** Giá nhập/kg (VND) khi type='in' — BQGQ (bookkeeping.md). */
  unit_cost: integer('unit_cost'),
  reason: text('reason').notNull().default(''),
  staff_id: text('staff_id').notNull(),
  approved_by: text('approved_by'),
  void: bool('void').notNull().default(false),
  void_reason: text('void_reason'),
  voided_by: text('voided_by'),
  voided_at: integer('voided_at'),
  /** Phiếu này là bản sửa của phiếu nào (inventory.md "Sửa / Hủy phiếu kho"). */
  edit_of: text('edit_of'),
  photo: text('photo'),
  ...ts(),
}, (t) => [
  index('stock_logs_day').on(t.store_id, t.business_date),
  inList('stock_logs_type', 'type', ['in', 'out', 'meal', 'count']),
]);

/** StockCount — chốt kho cuối ngày (inventory.md). */
export const stockCounts = sqliteTable('stock_counts', {
  id: text('id').primaryKey(),
  store_id: storeId(),
  business_date: text('business_date').notNull(),
  product_id: text('product_id').notNull(),
  pos_qty: integer('pos_qty').notNull(),
  actual_qty: integer('actual_qty').notNull(),
  variance: integer('variance').notNull(),
  /** Phần nghìn so với tổng nhập trong ngày. */
  variance_pct: integer('variance_pct').notNull(),
  in_qty: integer('in_qty').notNull().default(0),
  discard_qty: integer('discard_qty').notNull().default(0),
  keep_qty: integer('keep_qty').notNull().default(0),
  note: text('note'),
  photo: text('photo'),
  closed_by: text('closed_by').notNull(),
  confirmed_by: text('confirmed_by').notNull(),
  closed_at: integer('closed_at').notNull(),
  ...ts(),
}, (t) => [index('stock_counts_day').on(t.store_id, t.business_date)]);

// ---------- 5. Thịt sống (raw-meat.md) ----------
export const rawMeats = sqliteTable('raw_meats', {
  id: text('id').notNull(),
  store_id: storeId(),
  name: text('name').notNull(),
  per_con: integer('per_con').notNull(),
  ...ts(),
}, (t) => [primaryKey({ columns: [t.store_id, t.id] })]);

export const rawBuys = sqliteTable('raw_buys', {
  id: text('id').primaryKey(),
  store_id: storeId(),
  business_date: text('business_date').notNull(),
  raw_id: text('raw_id').notNull(),
  con: integer('con').notNull(),
  amount: integer('amount').notNull(),
  supplier: text('supplier').notNull(),
  payment: text('payment', { enum: ['debt', 'cash', 'bank'] }).notNull(),
  paid: bool('paid').notNull().default(false),
  paid_at: integer('paid_at'),
  photo: text('photo').notNull(),
  staff_id: text('staff_id').notNull(),
  /** JSON lệch với hóa đơn trại. */
  flag: text('flag'),
  farm_checked: bool('farm_checked').notNull().default(false),
  void: bool('void').notNull().default(false),
  void_reason: text('void_reason'),
  voided_by: text('voided_by'),
  ...ts(),
}, (t) => [index('raw_buys_day').on(t.store_id, t.business_date), inList('raw_buys_payment', 'payment', ['debt', 'cash', 'bank'])]);

export const rawLosses = sqliteTable('raw_losses', {
  id: text('id').primaryKey(),
  store_id: storeId(),
  business_date: text('business_date').notNull(),
  raw_id: text('raw_id').notNull(),
  con: integer('con').notNull(),
  reason: text('reason').notNull(),
  photo: text('photo').notNull(),
  staff_id: text('staff_id').notNull(),
  ...ts(),
}, (t) => [index('raw_losses_day').on(t.store_id, t.business_date)]);

export const rawCounts = sqliteTable('raw_counts', {
  id: text('id').primaryKey(),
  store_id: storeId(),
  business_date: text('business_date').notNull(),
  raw_id: text('raw_id').notNull(),
  counted: integer('counted').notNull(),
  expected: integer('expected').notNull(),
  staff_id: text('staff_id').notNull(),
  ...ts(),
}, (t) => [index('raw_counts_day').on(t.store_id, t.business_date)]);

// ---------- 6. Nguyên liệu (ingredients.md) ----------
export const ingredients = sqliteTable('ingredients', {
  id: text('id').notNull(),
  store_id: storeId(),
  name: text('name').notNull(),
  unit: text('unit').notNull(),
  /** Phần nghìn của unit. */
  stock: integer('stock').notNull().default(0),
  low: integer('low').notNull().default(0),
  cost: integer('cost').notNull().default(0),
  off: bool('off').notNull().default(false),
  ...ts(),
}, (t) => [primaryKey({ columns: [t.store_id, t.id] })]);

export const ingredientPurchases = sqliteTable('ingredient_purchases', {
  id: text('id').primaryKey(),
  store_id: storeId(),
  business_date: text('business_date').notNull(),
  batch_id: text('batch_id').notNull(),
  ingredient_id: text('ingredient_id').notNull(),
  qty: integer('qty').notNull(),
  unit_price: integer('unit_price').notNull(),
  total: integer('total').notNull(),
  supplier: text('supplier').notNull(),
  payment: text('payment', { enum: ['cash', 'bank', 'debt'] }).notNull(),
  paid: bool('paid').notNull().default(false),
  paid_at: integer('paid_at'),
  photo: text('photo'),
  staff_id: text('staff_id').notNull(),
  void: bool('void').notNull().default(false),
  void_reason: text('void_reason'),
  voided_by: text('voided_by'),
  ...ts(),
}, (t) => [index('ing_buy_day').on(t.store_id, t.business_date), index('ing_buy_batch').on(t.batch_id), inList('ing_buy_payment', 'payment', ['cash', 'bank', 'debt'])]);

export const ingredientCounts = sqliteTable('ingredient_counts', {
  id: text('id').primaryKey(),
  store_id: storeId(),
  business_date: text('business_date').notNull(),
  ingredient_id: text('ingredient_id').notNull(),
  system_qty: integer('system_qty').notNull(),
  actual_qty: integer('actual_qty').notNull(),
  diff: integer('diff').notNull(),
  staff_id: text('staff_id').notNull(),
  ...ts(),
}, (t) => [index('ing_count_day').on(t.store_id, t.business_date)]);

// ---------- 7. Khách hàng ----------
export const customers = sqliteTable('customers', {
  id: text('id').primaryKey(),
  store_id: storeId(),
  phone: text('phone').notNull(),
  name: text('name'),
  birthday: text('birthday'),
  zalo_oa_id: text('zalo_oa_id'),
  total_points: integer('total_points').notNull().default(0),
  used_points: integer('used_points').notNull().default(0),
  visits: integer('visits').notNull().default(0),
  spent: integer('spent').notNull().default(0),
  last_visit: integer('last_visit'),
  ...ts(),
}, (t) => [uniqueIndex('customers_phone').on(t.store_id, t.phone)]);

export const pointLogs = sqliteTable('point_logs', {
  id: text('id').primaryKey(),
  store_id: storeId(),
  customer_id: text('customer_id').notNull(),
  order_id: text('order_id'),
  type: text('type', { enum: ['earn', 'redeem', 'expire', 'bonus'] }).notNull(),
  points: integer('points').notNull(),
  balance_after: integer('balance_after').notNull(),
  ...ts(),
}, (t) => [index('point_logs_customer').on(t.customer_id), inList('point_logs_type', 'type', ['earn', 'redeem', 'expire', 'bonus'])]);

// ---------- 10. Khuyến mãi ----------
export const promotions = sqliteTable('promotions', {
  id: text('id').primaryKey(),
  store_id: storeId(),
  name: text('name').notNull(),
  type: text('type', { enum: ['pct', 'amt', 'gift', 'combo'] }).notNull(),
  value: integer('value').notNull(),
  max_discount: integer('max_discount'),
  /** JSON [{unit_id, qty}] */
  buy: text('buy'),
  gift: text('gift'),
  combo: text('combo'),
  min_order: integer('min_order').notNull().default(0),
  hours: text('hours'),
  weekdays: text('weekdays'),
  start_date: text('start_date'),
  end_date: text('end_date'),
  channels: text('channels'),
  usage_limit: integer('usage_limit'),
  per_customer: integer('per_customer'),
  used: integer('used').notNull().default(0),
  active: bool('active').notNull().default(true),
  created_by: text('created_by').notNull(),
  ...ts(),
}, () => [inList('promotions_type', 'type', ['pct', 'amt', 'gift', 'combo'])]);

// ---------- 8. Đơn hàng ----------
export const orders = sqliteTable('orders', {
  id: text('id').primaryKey(),
  store_id: storeId(),
  business_date: text('business_date').notNull(),
  code: text('code').notNull(),
  type: text('type', { enum: ['quick', 'table', 'preorder', 'delivery'] }).notNull(),
  channel: text('channel', { enum: ['counter', 'dine_in', 'table', 'preorder', 'delivery'] }).notNull(),
  source: text('source'),
  table_id: text('table_id'),
  customer_id: text('customer_id'),
  customer_name: text('customer_name'),
  phone: text('phone'),
  address: text('address'),
  app_code: text('app_code'),
  pickup_at: integer('pickup_at'),
  deposit: integer('deposit'),
  deposit_method: text('deposit_method'),
  is_dine_in: bool('is_dine_in').notNull().default(false),
  queue_no: integer('queue_no'),
  status: text('status', { enum: ['new', 'paid', 'ready', 'completed', 'void'] }).notNull(),
  subtotal: integer('subtotal').notNull(),
  discount: integer('discount').notNull().default(0),
  discount_type: text('discount_type'),
  discount_ref: text('discount_ref'),
  discount_label: text('discount_label'),
  points_used: integer('points_used').notNull().default(0),
  points_discount: integer('points_discount').notNull().default(0),
  points_earned: integer('points_earned').notNull().default(0),
  total: integer('total').notNull(),
  method: text('method', { enum: ['cash', 'qr', 'mix', 'cod', 'app'] }),
  mix: text('mix'),
  cod_due: bool('cod_due').notNull().default(false),
  shift_id: text('shift_id'),
  staff_id: text('staff_id').notNull(),
  device_id: text('device_id').notNull(),
  /** OFF-06: giá POS lệch giá server lúc đồng bộ offline. */
  price_mismatch: bool('price_mismatch').notNull().default(false),
  synced_at: integer('synced_at'),
  /** Ghi chú đơn (đơn hẹn: "Chặt sẵn, để riêng 2 hộp"). */
  note: text('note'),
  /** Đơn hẹn: thời điểm gửi bếp (in phiếu bếp + trừ kho) — preorder.md. */
  kitchen_at: integer('kitchen_at'),
  ready_at: integer('ready_at'),
  closed_at: integer('closed_at'),
  voided_at: integer('voided_at'),
  voided_by: text('voided_by'),
  void_reason: text('void_reason'),
  /** Chủ so đơn Grab/Shopee với app (Tiền & Két › Đối chiếu của chủ): ok = có trên app, missing = không có. */
  app_check: text('app_check', { enum: ['ok', 'missing'] }),
  app_checked_by: text('app_checked_by'),
  app_checked_at: integer('app_checked_at'),
  ...ts(),
}, (t) => [
  index('orders_day').on(t.store_id, t.business_date),
  uniqueIndex('orders_code').on(t.store_id, t.code),
  inList('orders_type', 'type', ['quick', 'table', 'preorder', 'delivery']),
  inList('orders_channel', 'channel', ['counter', 'dine_in', 'table', 'preorder', 'delivery']),
  inList('orders_status', 'status', ['new', 'paid', 'ready', 'completed', 'void']),
  inList('orders_method', 'method', ['cash', 'qr', 'mix', 'cod', 'app'], true),
  inList('orders_deposit_method', 'deposit_method', ['cash', 'qr'], true),
]);

export const orderItems = sqliteTable('order_items', {
  id: text('id').primaryKey(),
  store_id: storeId(),
  order_id: text('order_id').notNull(),
  item_id: text('item_id').notNull(),
  unit_id: text('unit_id').notNull(),
  item_name: text('item_name').notNull(),
  unit_name: text('unit_name').notNull(),
  station_id: text('station_id'),
  qty: integer('qty').notNull(),
  unit_price: integer('unit_price').notNull(),
  /** JSON [{id,name,extra_price}] — snapshot (DB-02 `options_json`). */
  options_json: text('options_json').notNull(),
  note: text('note').notNull().default(''),
  status: text('status', { enum: ['new', 'cooking', 'ready', 'served', 'void'] }).notNull(),
  void_reason: text('void_reason'),
  void_req: bool('void_req').notNull().default(false),
  stock_deducted: bool('stock_deducted').notNull().default(false),
  /** Tổng gram đã trừ cho dòng này (tất cả thành phẩm). */
  conversion: integer('conversion').notNull().default(0),
  ...ts(),
}, (t) => [
  index('order_items_order').on(t.order_id),
  inList('order_items_status', 'status', ['new', 'cooking', 'ready', 'served', 'void']),
]);

/** Thanh toán — chỉ thêm dòng (DB-05). Hoàn tiền = dòng âm. */
export const payments = sqliteTable('payments', {
  id: text('id').primaryKey(),
  store_id: storeId(),
  business_date: text('business_date').notNull(),
  order_id: text('order_id').notNull(),
  shift_id: text('shift_id'),
  /** Đơn trả kết hợp ghi 2 dòng (cash + qr); `mix` vẫn hợp lệ theo entities.md. */
  method: text('method', { enum: ['cash', 'qr', 'mix', 'cod', 'app'] }).notNull(),
  amount: integer('amount').notNull(),
  received: integer('received'),
  change: integer('change'),
  /** Mã thanh toán QR `QQ…` để khớp với giao dịch ngân hàng (PAY-01). */
  qr_code: text('qr_code'),
  /** Mã giao dịch ngân hàng (entities.md Payment.bank_ref) — UNIQUE (DB-08). */
  bank_ref: text('bank_ref'),
  qr_unmatched: bool('qr_unmatched').notNull().default(false),
  is_deposit: bool('is_deposit').notNull().default(false),
  is_refund: bool('is_refund').notNull().default(false),
  points_redeemed: integer('points_redeemed'),
  staff_id: text('staff_id').notNull(),
  ...ts(),
}, (t) => [
  index('payments_day').on(t.store_id, t.business_date),
  index('payments_qr').on(t.qr_code),
  uniqueIndex('payments_bank_ref').on(t.bank_ref),
  inList('payments_method', 'method', ['cash', 'qr', 'mix', 'cod', 'app']),
]);

/** Giao dịch ngân hàng từ webhook SePay — dùng đối soát (PAY-02, PAY-04). */
export const bankTransactions = sqliteTable('bank_transactions', {
  id: text('id').primaryKey(),
  store_id: storeId(),
  bank_ref: text('bank_ref').notNull(),
  amount: integer('amount').notNull(),
  content: text('content').notNull(),
  qr_code: text('qr_code'),
  payment_id: text('payment_id'),
  status: text('status', { enum: ['matched', 'unmatched', 'assigned'] }).notNull(),
  received_at: integer('received_at').notNull(),
  raw: text('raw').notNull(),
  ...ts(),
}, (t) => [
  uniqueIndex('bank_txn_ref').on(t.bank_ref),
  inList('bank_txn_status', 'status', ['matched', 'unmatched', 'assigned']),
]);

// ---------- 9. Ca & két ----------
export const shifts = sqliteTable('shifts', {
  id: text('id').primaryKey(),
  store_id: storeId(),
  business_date: text('business_date').notNull(),
  name: text('name').notNull(),
  cashier_id: text('cashier_id').notNull(),
  opened_by: text('opened_by').notNull(),
  opening_cash: integer('opening_cash').notNull(),
  opened_at: integer('opened_at').notNull(),
  staff_counted_cash: integer('staff_counted_cash'),
  staff_counted_at: integer('staff_counted_at'),
  staff_note: text('staff_note'),
  expected_cash: integer('expected_cash'),
  counted_cash: integer('counted_cash'),
  diff: integer('diff'),
  keep_cash: integer('keep_cash'),
  hand_over: integer('hand_over'),
  received: bool('received').notNull().default(false),
  received_by: text('received_by'),
  received_at: integer('received_at'),
  note: text('note'),
  closed_by: text('closed_by'),
  closed_at: integer('closed_at'),
  ...ts(),
}, (t) => [index('shifts_store').on(t.store_id, t.closed_at)]);

export const expenses = sqliteTable('expenses', {
  id: text('id').primaryKey(),
  store_id: storeId(),
  business_date: text('business_date').notNull(),
  shift_id: text('shift_id'),
  category: text('category').notNull(),
  description: text('description').notNull(),
  amount: integer('amount').notNull(),
  source: text('source', { enum: ['cash', 'bank'] }).notNull(),
  photo: text('photo'),
  recipient: text('recipient'),
  staff_id: text('staff_id').notNull(),
  /** done / pending (chờ duyệt) / approved / rejected — chỉ done, approved tính vào két và sổ. */
  status: text('status', { enum: ['done', 'pending', 'approved', 'rejected'] }).notNull().default('done'),
  approval_id: text('approval_id'),
  approved_by: text('approved_by'),
  /** Máy tự ghi từ phiếu gốc: raw_buy / ingredient_purchase / debt_pay. */
  ref_type: text('ref_type'),
  ref_id: text('ref_id'),
  voided_at: integer('voided_at'),
  voided_by: text('voided_by'),
  void_reason: text('void_reason'),
  ...ts(),
}, (t) => [
  index('expenses_day').on(t.store_id, t.business_date),
  inList('expenses_category', 'category', EXPENSE_CATEGORIES),
  inList('expenses_source', 'source', ['cash', 'bank']),
  inList('expenses_status', 'status', ['done', 'pending', 'approved', 'rejected']),
]);

// ---------- 12. Sổ sách (bookkeeping.md) ----------
export const BOOK_GROUPS = [
  'ban', 'thukhac', 'coc', 'appve', 'von', 'phiapp', 'hoantien', 'giamgia', 'nguyenlieu', 'vanhanh', 'luong', 'matbang',
  'diennuoc', 'khac', 'thue', 'trano', 'rutvon', 'taisan', 'thanhlytaisan', 'chuyenquy', 'chenhquy', 'boithuong', 'dieuchinh',
] as const;
export const bookEntries = sqliteTable('book_entries', {
  id: text('id').primaryKey(),
  store_id: storeId(),
  day: text('day').notNull(),
  group: text('group', { enum: BOOK_GROUPS }).notNull(),
  direction: text('direction', { enum: ['in', 'out'] }).notNull(),
  fund: text('fund', { enum: ['cash', 'bank', 'app', 'none'] }).notNull(),
  amount: integer('amount').notNull(),
  description: text('description').notNull(),
  doc: text('doc'),
  source: text('source', { enum: ['manual', 'adj', 'transfer', 'auto_saved'] }).notNull(),
  period: text('period'),
  pair_id: text('pair_id'),
  ref_type: text('ref_type'),
  ref_id: text('ref_id'),
  staff_id: text('staff_id').notNull(),
  edited: bool('edited').notNull().default(false),
  deleted: bool('deleted').notNull().default(false),
  ...ts(),
}, (t) => [
  index('book_day').on(t.store_id, t.day),
  inList('book_group', '"group"', BOOK_GROUPS),
  inList('book_direction', 'direction', ['in', 'out']),
  inList('book_fund', 'fund', ['cash', 'bank', 'app', 'none']),
  inList('book_source', 'source', ['manual', 'adj', 'transfer', 'auto_saved']),
]);

export const assets = sqliteTable('assets', {
  id: text('id').primaryKey(),
  store_id: storeId(),
  name: text('name').notNull(),
  price: integer('price').notNull(),
  months: integer('months').notNull(),
  bought_on: text('bought_on').notNull(),
  paid_with: text('paid_with', { enum: ['bank', 'cash', 'existing'] }).notNull(),
  active: bool('active').notNull().default(true),
  ...ts(),
}, () => [inList('assets_paid_with', 'paid_with', ['bank', 'cash', 'existing'])]);

export const fundChecks = sqliteTable('fund_checks', {
  id: text('id').primaryKey(),
  store_id: storeId(),
  day: text('day').notNull(),
  fund: text('fund', { enum: ['cash', 'bank'] }).notNull(),
  expected: integer('expected').notNull(),
  actual: integer('actual').notNull(),
  diff: integer('diff').notNull(),
  staff_id: text('staff_id').notNull(),
  ...ts(),
}, (t) => [index('fund_checks_day').on(t.store_id, t.day), inList('fund_checks_fund', 'fund', ['cash', 'bank'])]);

export const bookLocks = sqliteTable('book_locks', {
  id: text('id').primaryKey(),
  store_id: storeId(),
  kind: text('kind', { enum: ['day', 'month'] }).notNull(),
  period: text('period').notNull(),
  snapshot: text('snapshot').notNull(),
  locked_by: text('locked_by').notNull(),
  locked_at: integer('locked_at').notNull(),
  unlocked_by: text('unlocked_by'),
  unlocked_at: integer('unlocked_at'),
  unlock_reason: text('unlock_reason'),
  ...ts(),
}, (t) => [index('book_locks_period').on(t.store_id, t.kind, t.period), inList('book_locks_kind', 'kind', ['day', 'month'])]);

// ---------- 13. Duyệt từ xa (approval-workflow.md) ----------
export const APPROVAL_TYPES = ['expense', 'stock_edit', 'stock_void', 'ingredient_purchase'] as const;
export const approvalRequests = sqliteTable('approval_requests', {
  id: text('id').primaryKey(),
  store_id: storeId(),
  type: text('type', { enum: APPROVAL_TYPES }).notNull(),
  ref_id: text('ref_id').notNull(),
  payload: text('payload').notNull().default('{}'),
  amount: integer('amount'),
  reason: text('reason').notNull(),
  requested_by: text('requested_by').notNull(),
  requested_name: text('requested_name').notNull(),
  approver_base: text('approver_base', { enum: ['manager', 'owner'] }).notNull(),
  status: text('status', { enum: ['pending', 'approved', 'rejected', 'expired'] }).notNull(),
  decided_by: text('decided_by'),
  decided_name: text('decided_name'),
  decided_at: integer('decided_at'),
  decision_reason: text('decision_reason'),
  expires_at: integer('expires_at').notNull(),
  ...ts(),
}, (t) => [
  index('approvals_status').on(t.store_id, t.status),
  inList('approvals_type', 'type', APPROVAL_TYPES),
  inList('approvals_base', 'approver_base', ['manager', 'owner']),
  inList('approvals_status_ck', 'status', ['pending', 'approved', 'rejected', 'expired']),
]);

// ---------- 14. Chấm công (attendance.md) ----------
export const attendance = sqliteTable('attendance', {
  id: text('id').primaryKey(),
  store_id: storeId(),
  staff_id: text('staff_id').notNull(),
  /** Ngày kinh doanh của giờ vào. */
  day: text('day').notNull(),
  in_at: integer('in_at').notNull(),
  out_at: integer('out_at'),
  clocked_by: text('clocked_by').notNull(),
  edited: bool('edited').notNull().default(false),
  note: text('note'),
  ...ts(),
}, (t) => [index('attendance_day').on(t.store_id, t.day), index('attendance_staff').on(t.store_id, t.staff_id, t.day)]);

// ---------- 14b. Nghỉ phép (attendance.md v1.2) ----------
export const LEAVE_TYPES = ['P', 'KP', 'O'] as const;
export const leaves = sqliteTable('leaves', {
  id: text('id').primaryKey(),
  store_id: storeId(),
  staff_id: text('staff_id').notNull(),
  day: text('day').notNull(),
  type: text('type').notNull(),
  reason: text('reason').notNull(),
  recorded_by: text('recorded_by').notNull(),
  cancelled: bool('cancelled').notNull().default(false),
  ...ts(),
}, (t) => [
  inList('leaves_type', 'type', LEAVE_TYPES),
  index('leaves_staff_day').on(t.store_id, t.staff_id, t.day),
]);

// ---------- 15. Đối chiếu của chủ (fraud-detection.md "Mua thử bí mật"; management-panel.md › Tổng quan "Đã xử lý") ----------
export const mysteryBuys = sqliteTable('mystery_buys', {
  id: text('id').primaryKey(),
  store_id: storeId(),
  business_date: text('business_date').notNull(),
  /** HH:MM chủ gõ. */
  buy_time: text('buy_time').notNull(),
  amount: integer('amount').notNull(),
  /** "Mua gì, ai mua". */
  note: text('note'),
  /** Mã đơn khớp ±10 phút; null = không có đơn (bán ngoài máy?). */
  order_code: text('order_code'),
  /** NV order đứng quầy lúc đó (ca đang mở). */
  cashier_name: text('cashier_name'),
  staff_id: text('staff_id').notNull(),
  ...ts(),
}, (t) => [index('mystery_buys_day').on(t.store_id, t.business_date)]);

export const findingResolutions = sqliteTable('finding_resolutions', {
  id: text('id').primaryKey(),
  store_id: storeId(),
  business_date: text('business_date').notNull(),
  finding_id: text('finding_id').notNull(),
  title: text('title').notNull(),
  result: text('result', { enum: ['ok', 'bad'] }).notNull(),
  note: text('note').notNull(),
  who: text('who'),
  money: integer('money').notNull().default(0),
  staff_id: text('staff_id').notNull(),
  reopened_at: integer('reopened_at'),
  reopened_by: text('reopened_by'),
  ...ts(),
}, (t) => [index('finding_resolutions_finding').on(t.store_id, t.finding_id), index('finding_resolutions_day').on(t.store_id, t.business_date), inList('finding_resolutions_result', 'result', ['ok', 'bad'])]);

// ---------- 11. Nhật ký ----------
/** Chỉ thêm dòng — trigger chặn UPDATE/DELETE (DB-05). */
export const auditLog = sqliteTable('audit_log', {
  id: text('id').primaryKey(),
  store_id: storeId(),
  business_date: text('business_date').notNull(),
  type: text('type').notNull(),
  staff_id: text('staff_id'),
  staff_name: text('staff_name'),
  approver_id: text('approver_id'),
  approver_name: text('approver_name'),
  device_id: text('device_id'),
  order_id: text('order_id'),
  order_code: text('order_code'),
  amount: integer('amount'),
  reason: text('reason').notNull().default(''),
  data: text('data'),
  ...ts(),
}, (t) => [index('audit_day').on(t.store_id, t.business_date)]);

// ---------- Kỹ thuật ----------
export const idempotencyKeys = sqliteTable('idempotency_keys', {
  key: text('key').notNull(),
  store_id: storeId(),
  route: text('route').notNull(),
  status: integer('status').notNull(),
  response: text('response').notNull(),
  ...ts(),
}, (t) => [primaryKey({ columns: [t.store_id, t.key] })]);

export const printJobs = sqliteTable('print_jobs', {
  id: text('id').primaryKey(),
  store_id: storeId(),
  order_id: text('order_id'),
  type: text('type', { enum: ['receipt', 'kitchen', 'shift', 'stock'] }).notNull(),
  station_id: text('station_id'),
  status: text('status', { enum: ['pending', 'sent', 'done', 'error'] }).notNull(),
  tries: integer('tries').notNull().default(0),
  reprint: integer('reprint').notNull().default(0),
  /** ESC/POS base64 (PRN-04). */
  payload: text('payload').notNull(),
  error: text('error'),
  ...ts(),
}, (t) => [
  index('print_jobs_status').on(t.store_id, t.status),
  inList('print_jobs_type', 'type', ['receipt', 'kitchen', 'shift', 'stock']),
  inList('print_jobs_status_ck', 'status', ['pending', 'sent', 'done', 'error']),
]);

/** DB-06: số liệu tổng hợp sẵn mỗi đêm cho báo cáo nhanh. */
export const dailySummaries = sqliteTable('daily_summaries', {
  store_id: storeId(),
  business_date: text('business_date').notNull(),
  orders: integer('orders').notNull(),
  revenue: integer('revenue').notNull(),
  cash: integer('cash').notNull(),
  qr: integer('qr').notNull(),
  discount: integer('discount').notNull(),
  voided: integer('voided').notNull(),
  /** JSON {product_id: gram} */
  sold_json: text('sold_json').notNull(),
  ...ts(),
}, (t) => [primaryKey({ columns: [t.store_id, t.business_date] })]);
