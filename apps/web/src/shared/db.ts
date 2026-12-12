/**
 * Database trên máy (backend/09 LDB-01..LDB-12). Mỗi ứng dụng 1 database meta riêng (`qq-<app>`),
 * POS thêm database dữ liệu `pos-<store_id>` (LDB-03).
 */
import Dexie, { type Table } from 'dexie';
import type { Category, FinishedProduct, MenuItem, MenuOption, MenuUnit, OptionGroup, QuickOrderRequest, PermMatrix, Promotion, StoreInfo } from '@pos/shared';

export type AppKind = 'pos' | 'display' | 'manage';

export interface MetaRow {
  key: string;
  value: unknown;
}

class MetaDb extends Dexie {
  meta!: Table<MetaRow, string>;
  constructor(app: AppKind) {
    super(`qq-${app}`);
    this.version(1).stores({ meta: 'key' });
  }
}

const metaDbs = new Map<AppKind, MetaDb>();
export function metaDb(app: AppKind) {
  let d = metaDbs.get(app);
  if (!d) metaDbs.set(app, (d = new MetaDb(app)));
  return d;
}

export async function getMeta<T>(app: AppKind, key: string): Promise<T | undefined> {
  return (await metaDb(app).meta.get(key))?.value as T | undefined;
}
export async function setMeta(app: AppKind, key: string, value: unknown) {
  await metaDb(app).meta.put({ key, value });
}
export async function delMeta(app: AppKind, key: string) {
  await metaDb(app).meta.delete(key);
}

// ---------------------------------------------------------------- POS data (LDB-03)
export interface StaffRow {
  id: string;
  name: string;
  role_id: string;
  base: string;
  login: boolean;
  phone: string | null;
  offline_pin_hash: string | null;
}
export interface CustomerRow {
  id: string;
  phone: string;
  name: string | null;
  available_points: number;
  visits: number;
}
export interface OutboxRow {
  id: string;
  endpoint: string;
  method: 'POST';
  body: unknown;
  created_at: number;
  tries: number;
  status: 'pending' | 'failed';
  error?: string;
  /** Phiên của người tạo (đơn offline gửi bằng đúng phiên của NV đó). */
  session?: string | null;
  kind: 'order' | 'other';
}
export interface LocalOrder {
  id: string;
  business_date: string;
  status: string;
  code: string | null;
  queue_no: number | null;
  total: number;
  created_at: number;
  synced: boolean;
  request: QuickOrderRequest;
}

export class PosDb extends Dexie {
  categories!: Table<Category, string>;
  items!: Table<MenuItem, string>;
  units!: Table<MenuUnit, string>;
  option_groups!: Table<OptionGroup, string>;
  options!: Table<MenuOption, string>;
  promotions!: Table<Promotion, string>;
  staff!: Table<StaffRow, string>;
  permissions!: Table<{ role: string; matrix: PermMatrix }, string>;
  /** LDB-03 `tables` (đổi tên vì Dexie đã có thuộc tính `tables`). */
  dining_tables!: Table<{ id: string; area_id: string | null; name: string; seats: number }, string>;
  stock!: Table<FinishedProduct & { product_id?: string }, string>;
  customers!: Table<CustomerRow, string>;
  orders!: Table<LocalOrder, string>;
  outbox!: Table<OutboxRow, string>;
  constructor(storeId: string) {
    super(`pos-${storeId}`);
    this.version(1).stores({
      categories: 'id',
      items: 'id, category_id',
      units: 'id, item_id',
      option_groups: 'id',
      options: 'id, group_id',
      promotions: 'id',
      staff: 'id',
      permissions: 'role',
      dining_tables: 'id',
      stock: 'id',
      customers: 'id, &phone',
      orders: 'id, business_date, status',
      outbox: 'id, created_at, status',
    });
  }
}

let posDb: PosDb | null = null;
export function getPosDb(storeId: string): PosDb {
  if (!posDb || posDb.name !== `pos-${storeId}`) posDb = new PosDb(storeId);
  return posDb;
}

/** LDB-08: xin trình duyệt không tự xóa dữ liệu. */
export function requestPersist() {
  if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => undefined);
}

/** LDB-10: thu hồi thiết bị → xóa toàn bộ database trên máy. */
export async function wipeDevice(app: AppKind, storeId?: string | null) {
  await metaDb(app).delete();
  metaDbs.delete(app);
  if (app === 'pos' && storeId) await Dexie.delete(`pos-${storeId}`);
}

export type { StoreInfo };
