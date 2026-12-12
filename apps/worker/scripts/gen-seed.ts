/**
 * Sinh seed/seed.sql cho D1 cục bộ (DB-11): quán mẫu, menu theo features/menu-pricing.md,
 * kho thành phẩm, vai trò + NV với PIN mẫu. PIN được băm bằng PIN_PEPPER trong .dev.vars.
 * Chạy: npm run db:gen-seed  (rồi db:seed:local). KHÔNG dùng dữ liệu thật của quán.
 */
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { defaultMatrix, hashPin, pinLookup, randomHex, roasterMatrix, type PermMatrix } from '@pos/shared';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');

function readPepper(): string {
  for (const f of ['.dev.vars', '.dev.vars.example']) {
    const p = join(root, f);
    if (!existsSync(p)) continue;
    const m = readFileSync(p, 'utf8').match(/^PIN_PEPPER=(.*)$/m);
    if (m) return m[1]!.trim().replace(/^"|"$/g, '');
  }
  throw new Error('Thiếu PIN_PEPPER trong .dev.vars');
}

const q = (v: unknown): string =>
  v === null || v === undefined ? 'NULL' : typeof v === 'number' ? String(v) : typeof v === 'boolean' ? (v ? '1' : '0') : `'${String(v).replace(/'/g, "''")}'`;

const out: string[] = [];
const NOW = Date.UTC(2026, 11, 12, 0, 0, 0);
const insert = (table: string, row: Record<string, unknown>) => {
  const r = { ...row, created_at: NOW, updated_at: NOW };
  out.push(`INSERT INTO ${table} (${Object.keys(r).join(', ')}) VALUES (${Object.values(r).map(q).join(', ')});`);
};

export const STORE_ID = '01938a00-0000-7000-8000-000000000001';
const S = STORE_ID;

// ---------- Quán ----------
insert('stores', {
  id: S,
  name: 'Quán Quay (mẫu)',
  address: '123 Đường Mẫu, Quận 1',
  phone: '0900000000',
  bank_bin: '970436',
  bank_account: '0000000000',
  bank_account_name: 'QUAN QUAY MAU',
  zalo_oa_url: 'https://zalo.me/0000000000',
  milestone_gift_item_id: null,
});

// ---------- Vai trò (auth-permissions.md: 5 vai trò) ----------
const roles: Array<[string, string, string, boolean, PermMatrix]> = [
  ['owner', 'Chủ cửa hàng', 'owner', true, defaultMatrix('owner')],
  ['manager', 'Quản lý', 'manager', true, defaultMatrix('manager')],
  ['staff', 'NV order', 'staff', true, defaultMatrix('staff')],
  ['roast', 'NV quay', 'staff', true, roasterMatrix()],
  ['chop', 'NV chặt', 'none', false, {}],
];
for (const [id, name, base, login, m] of roles) {
  insert('roles', { id, store_id: S, name, base, login, permissions: JSON.stringify(m) });
}

// ---------- NV mẫu (PIN 5 số, không dễ đoán) ----------
const pepper = readPepper();
const staff: Array<[string, string, string, string | null, string | null]> = [
  ['01938a00-0000-7000-8000-0000000000a1', 'Chủ quán', 'owner', '27394', '0911111111'],
  ['01938a00-0000-7000-8000-0000000000a2', 'Lan (QL)', 'manager', '58162', '0922222222'],
  ['01938a00-0000-7000-8000-0000000000a3', 'Hà', 'staff', '40817', '0933333333'],
  ['01938a00-0000-7000-8000-0000000000a4', 'Tùng (quay)', 'roast', '61503', null],
  ['01938a00-0000-7000-8000-0000000000a5', 'Bình (chặt)', 'chop', null, null],
];
for (const [id, name, role, pin, phone] of staff) {
  const salt = pin ? randomHex(16) : null;
  insert('staff', {
    id,
    store_id: S,
    name,
    role_id: role,
    pin_salt: salt,
    pin_hash: pin && salt ? await hashPin(pin, salt, pepper) : null,
    pin_lookup: pin ? await pinLookup(S, pin, pepper) : null,
    phone,
    active: true,
    locked: false,
    pin_fails: 0,
  });
}

// ---------- Danh mục, trạm (menu-pricing.md) ----------
[['quay', 'Quay nướng'], ['com', 'Cơm/Bún'], ['phu', 'Món phụ'], ['uong', 'Đồ uống']].forEach(([id, name], i) =>
  insert('categories', { id, store_id: S, name, sort: i }),
);
insert('stations', { id: 'chat', store_id: S, name: 'Chặt/Đóng gói' });
insert('stations', { id: 'nau', store_id: S, name: 'Nấu cơm/bún' });

// ---------- Kho thành phẩm (entities.md FinishedProduct) ----------
const products: Array<[string, string, number | null, number]> = [
  ['vitquay', 'Vịt quay', 2200, 3000],
  ['gaquay', 'Gà quay', 1400, 2000],
  ['heoquay', 'Heo quay', null, 2000],
  ['suon', 'Sườn quay', null, 1000],
];
for (const [id, name, per_con, low] of products) {
  insert('finished_products', { id, store_id: S, name, qty: 0, low, cost: 0, per_con, keep: false, off: false });
}

// ---------- 16 món + đơn vị bán (menu-pricing.md) ----------
type U = [unitId: string, name: string, counter: number, grab: number, stock: Array<[string, number]>];
type I = [id: string, name: string, cat: string, station: string | null, defaultUnit: string, units: U[]];
const items: I[] = [
  ['vitquay', 'Vịt quay', 'quay', 'chat', 'vitquay-nua', [
    ['vitquay-con', 'Nguyên con', 650000, 720000, [['vitquay', 2200]]],
    ['vitquay-nua', '1/2 con', 330000, 365000, [['vitquay', 1100]]],
    ['vitquay-tu', '1/4 con', 170000, 190000, [['vitquay', 550]]],
    ['vitquay-100g', '100g', 65000, 72000, [['vitquay', 100]]],
  ]],
  ['gaquay', 'Gà quay', 'quay', 'chat', 'gaquay-nua', [
    ['gaquay-con', 'Nguyên con', 350000, 390000, [['gaquay', 1400]]],
    ['gaquay-nua', '1/2 con', 180000, 200000, [['gaquay', 700]]],
    ['gaquay-100g', '100g', 55000, 60000, [['gaquay', 100]]],
  ]],
  ['heoquay', 'Heo quay', 'quay', 'chat', 'heoquay-100g', [
    ['heoquay-100g', '100g', 55000, 60000, [['heoquay', 100]]],
    ['heoquay-500g', '500g', 270000, 300000, [['heoquay', 500]]],
  ]],
  ['suonquay', 'Sườn quay', 'quay', 'chat', 'suonquay-100g', [
    ['suonquay-100g', '100g', 65000, 72000, [['suon', 100]]],
  ]],
  ['comvit', 'Cơm vịt quay', 'com', 'nau', 'comvit-phan', [['comvit-phan', 'Phần', 45000, 55000, [['vitquay', 150]]]]],
  ['comga', 'Cơm gà quay', 'com', 'nau', 'comga-phan', [['comga-phan', 'Phần', 40000, 50000, [['gaquay', 120]]]]],
  ['comheo', 'Cơm heo quay', 'com', 'nau', 'comheo-phan', [['comheo-phan', 'Phần', 40000, 50000, [['heoquay', 120]]]]],
  ['comthapcam', 'Cơm thập cẩm (vịt+heo)', 'com', 'nau', 'comthapcam-phan', [
    ['comthapcam-phan', 'Phần', 50000, 60000, [['vitquay', 80], ['heoquay', 80]]],
  ]],
  ['bunvit', 'Bún vịt quay', 'com', 'nau', 'bunvit-phan', [['bunvit-phan', 'Phần', 45000, 55000, [['vitquay', 150]]]]],
  ['rausong', 'Rau sống', 'phu', 'chat', 'rausong-phan', [['rausong-phan', 'Phần', 10000, 15000, []]]],
  ['comthem', 'Cơm thêm', 'phu', 'nau', 'comthem-phan', [['comthem-phan', 'Phần', 5000, 8000, []]]],
  ['nuocchamthem', 'Nước chấm thêm', 'phu', 'nau', 'nuocchamthem-phan', [['nuocchamthem-phan', 'Phần', 5000, 5000, []]]],
  ['caphe', 'Cà phê', 'uong', 'nau', 'caphe-ly', [['caphe-ly', 'Ly', 15000, 20000, []]]],
  ['trada', 'Trà đá', 'uong', 'nau', 'trada-ly', [['trada-ly', 'Ly', 5000, 8000, []]]],
  ['nuocngot', 'Nước ngọt', 'uong', null, 'nuocngot-lon', [['nuocngot-lon', 'Lon', 15000, 18000, []]]],
  ['bia', 'Bia', 'uong', null, 'bia-lon', [['bia-lon', 'Lon', 20000, 25000, []]]],
];
items.forEach(([id, name, cat, station, def, units], i) => {
  insert('menu_items', { id, store_id: S, category_id: cat, station_id: station, name, default_unit_id: def, available: true, sort: i });
  units.forEach(([uid, uname, price, grab, stock], j) => {
    insert('menu_units', { id: uid, store_id: S, item_id: id, name: uname, price, sort: j });
    insert('channel_prices', { store_id: S, unit_id: uid, source: 'GrabFood', price: grab });
    for (const [pid, grams] of stock) insert('unit_stock', { store_id: S, unit_id: uid, product_id: pid, grams });
  });
});

// ---------- Tùy chọn (menu-pricing.md "Tùy chọn") ----------
insert('option_groups', { id: 'nuoccham', store_id: S, name: 'Nước chấm', multi: false });
insert('option_groups', { id: 'them', store_id: S, name: 'Thêm', multi: true });
[['mamgung', 'Mắm gừng', 0], ['mamtoi', 'Mắm tỏi', 0], ['tuongden', 'Tương đen', 0]].forEach(([id, name, p], i) =>
  insert('options', { id, store_id: S, group_id: 'nuoccham', name, extra_price: p, sort: i }),
);
[['themthit', 'Thêm thịt', 15000], ['themtrung', 'Thêm trứng', 5000], ['themrau', 'Rau sống', 10000]].forEach(([id, name, p], i) =>
  insert('options', { id, store_id: S, group_id: 'them', name, extra_price: p, sort: i }),
);
// Gắn nhóm tùy chọn: spec không ghi món nào dùng nhóm nào → mẫu: nước chấm cho món quay + cơm/bún, "Thêm" cho cơm/bún.
for (const it of ['vitquay', 'gaquay', 'heoquay', 'suonquay', 'comvit', 'comga', 'comheo', 'comthapcam', 'bunvit']) {
  insert('item_option_groups', { store_id: S, item_id: it, group_id: 'nuoccham' });
}
for (const it of ['comvit', 'comga', 'comheo', 'comthapcam', 'bunvit']) {
  insert('item_option_groups', { store_id: S, item_id: it, group_id: 'them' });
}

// ---------- Bàn ----------
insert('areas', { id: 'trong', store_id: S, name: 'Trong quán' });
for (let i = 1; i <= 6; i++) insert('tables', { id: `b${i}`, store_id: S, area_id: 'trong', name: `Bàn ${i}`, seats: 4 });

const header = `-- Sinh tự động bởi scripts/gen-seed.ts — KHÔNG sửa tay. Dữ liệu mẫu, không phải dữ liệu thật.
-- PIN mẫu: Chủ 27394 · QL 58162 · NV Hà 40817 · NV quay 61503 (băm bằng PIN_PEPPER của .dev.vars)
`;
writeFileSync(join(root, 'seed', 'seed.sql'), header + out.join('\n') + '\n');
console.log(`seed/seed.sql: ${out.length} dòng`);
