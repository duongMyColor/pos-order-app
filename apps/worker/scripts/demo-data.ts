/**
 * Nạp dữ liệu vận hành MẪU cho hôm nay vào D1 cục bộ, đi qua API thật (để kho, két, sổ sách, nhật ký khớp nhau):
 * nhập lò, mở ca, chấm công, khách thành viên, đơn bán nhanh / bàn / đơn hẹn / Grab, phiếu chi (1 phiếu chờ duyệt),
 * mua thịt sống, nguyên liệu. Chạy được nhiều lần (mỗi lần thêm 1 lượt bán).
 *
 *   1. Đang chạy `npm run dev` (wrangler dev, cổng 8787) với DB đã seed (`npm run db:reset:local`)
 *   2. cd apps/worker && npm run db:demo
 *
 * CHỈ dùng cho máy dev. KHÔNG chạy với --remote / production.
 */
import { execSync } from 'node:child_process';
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { computeTotals, PAIRING_CODE_MINUTES, randomDigits, uuidv7, type CartLine } from '@pos/shared';

const base = process.argv[2] ?? 'http://127.0.0.1:8787';
if (!/^http:\/\/(127\.0\.0\.1|localhost)/.test(base)) throw new Error('Chỉ chạy với wrangler dev trên máy (127.0.0.1)');
const API = `${base}/api/v1`;
const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const STORE = '01938a00-0000-7000-8000-000000000001';
const STAFF = {
  owner: ['01938a00-0000-7000-8000-0000000000a1', '27394'],
  manager: ['01938a00-0000-7000-8000-0000000000a2', '58162'],
  ha: ['01938a00-0000-7000-8000-0000000000a3', '40817'],
  tung: ['01938a00-0000-7000-8000-0000000000a4', '61503'],
  binh: ['01938a00-0000-7000-8000-0000000000a5', ''],
} as const;

let device = '';
let session = '';
let warn = 0;

async function call(method: string, path: string, body?: unknown, headers: Record<string, string> = {}) {
  const res = await fetch(`${API}${path}`, {
    method,
    headers: {
      'Content-Type': 'application/json',
      ...(device ? { 'X-Device-Token': device } : {}),
      ...(session ? { Authorization: `Bearer ${session}` } : {}),
      ...headers,
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await res.text();
  let json: any = null;
  try {
    json = JSON.parse(text);
  } catch {
    json = text;
  }
  return { status: res.status, json };
}
const post = (path: string, body: unknown, key = uuidv7()) => call('POST', path, body, { 'Idempotency-Key': key });
function step(name: string, ok: boolean, info?: unknown) {
  console.log(`${ok ? '✓' : '!'} ${name}${ok ? '' : ` → ${JSON.stringify(info)}`}`);
  if (!ok) warn++;
}
async function login(who: keyof typeof STAFF) {
  const [id, pin] = STAFF[who];
  const r = await call('POST', '/auth/pin', { staff_id: id, pin });
  if (r.status !== 200) throw new Error(`Không đăng nhập được (${who}): ${JSON.stringify(r.json)} — đã chạy db:reset:local chưa?`);
  session = r.json.token;
}

// ---------- Ghép thiết bị: tự tạo mã trong D1 cục bộ (giống pair:code) ----------
{
  try {
    await fetch(`${base}/api/v1/auth/staff`);
  } catch {
    throw new Error(`Không kết nối được ${base} — hãy chạy \`npm run dev\` trước`);
  }
  const code = randomDigits(6);
  const t = Date.now();
  const tmp = join(root, '.wrangler', 'tmp-demo-pairing.sql');
  mkdirSync(dirname(tmp), { recursive: true });
  writeFileSync(
    tmp,
    `INSERT INTO pairing_codes (code, store_id, kind, name, created_by, expires_at, created_at, updated_at) VALUES ('${code}', '${STORE}', 'pos', 'Máy nạp dữ liệu mẫu', 'cli', ${t + PAIRING_CODE_MINUTES * 60_000}, ${t}, ${t});`,
  );
  try {
    execSync(`npx wrangler d1 execute pos-db --local --file="${tmp}"`, { cwd: root, stdio: 'ignore' });
  } finally {
    rmSync(tmp, { force: true });
  }
  const pair = await call('POST', '/auth/pair', { code, name: 'Máy nạp dữ liệu mẫu' });
  if (pair.status !== 200) throw new Error(`Ghép thiết bị lỗi: ${JSON.stringify(pair.json)}`);
  device = pair.json.token;
  step('ghép thiết bị "Máy nạp dữ liệu mẫu"', true);
}

// Ảnh mẫu (PNG 1×1) cho phiếu chi / phiếu mua — tải lên R2 cục bộ.
const PNG = Uint8Array.from(
  atob('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg=='),
  (ch) => ch.charCodeAt(0),
);
async function photo(): Promise<string> {
  const res = await fetch(`${API}/uploads`, { method: 'POST', headers: { 'Content-Type': 'image/png', 'X-Device-Token': device, Authorization: `Bearer ${session}` }, body: PNG });
  const j: any = await res.json();
  if (res.status !== 201) throw new Error(`Tải ảnh lỗi: ${JSON.stringify(j)}`);
  return j.key;
}

// ================= Quản lý: nhập lò, mở ca, chấm công, nguyên liệu, thịt sống =================
await login('manager');
const boot = (await call('GET', '/bootstrap')).json;
const unit = (id: string) => boot.units.find((u: any) => u.id === id);

for (const [product_id, con, grams, label] of [
  ['vitquay', 8, null, '8 con vịt'],
  ['gaquay', 6, null, '6 con gà'],
  ['heoquay', null, 4000, '4 kg heo quay'],
  ['suon', null, 2000, '2 kg sườn'],
] as const) {
  const r = await post('/stock/in', { id: uuidv7(), product_id, con, grams });
  step(`nhập lò ${label}`, r.status === 201, r.json);
}

const cur0 = await call('GET', '/shifts/current');
if (cur0.json?.shift) {
  step('ca đang mở sẵn — dùng tiếp', true);
} else {
  const id = uuidv7();
  const r = await post('/shifts/open', { id, name: 'Ca sáng', cashier_id: STAFF.ha[0], opening_cash: 1_000_000 }, id);
  step('mở ca sáng, đầu ca 1.000.000 (thu ngân: Hà)', r.status === 201, r.json);
}

{
  const att = (await call('GET', '/attendance')).json;
  for (const who of ['ha', 'tung', 'binh'] as const) {
    const row = att.staff?.find((x: any) => x.id === STAFF[who][0]);
    if (row?.working) continue;
    const id = uuidv7();
    const r = await post('/attendance/clock', { id, staff_id: STAFF[who][0] }, id);
    step(`chấm công vào ca: ${({ ha: "Hà", tung: "Tùng (quay)", binh: "Bình (chặt)" } as const)[who]}`, r.status === 201, r.json);
  }
}

{
  await post('/ingredients/defaults', {}); // 409 nếu đã có — bỏ qua
  const ings = (await call('GET', '/ingredients')).json.items ?? [];
  const lines = ings.slice(0, 3).map((x: any) => ({ ingredient_id: x.id, qty: 5000, unit_price: 20000 }));
  if (lines.length) {
    const r = await post('/ingredients/purchases', { batch_id: uuidv7(), supplier: 'Chợ Bến Thành', payment: 'cash', photo: await photo(), lines });
    step(`mua nguyên liệu (${ings.slice(0, 3).map((x: any) => x.name).join(', ')})`, r.status === 201, r.json);
  }
}

{
  const r = await post('/raw-meat/purchases', { id: uuidv7(), raw_id: 'vitquay', con: 10, amount: 1_500_000, supplier: 'Trại vịt Ba Tư', payment: 'debt', photo: await photo() });
  step('mua 10 con vịt sống, ghi nợ trại 1.500.000', r.status === 201, r.json);
}

// ================= NV Hà: khách, bán hàng =================
await login('ha');

const CUSTOMERS: Array<[string, string]> = [
  ['0987654321', 'Chị Lan'],
  ['0978123456', 'Anh Tuấn'],
  ['0965432109', 'Cô Hoa'],
  ['0901234567', 'Anh Khoa'],
  ['0356789012', 'Chị Mai'],
];
const custIds: string[] = [];
for (const [phone, name] of CUSTOMERS) {
  const id = uuidv7();
  const r = await post('/customers', { id, phone, name }, id);
  if (r.status === 201) custIds.push(r.json.customer.id);
  else {
    const look = await call('GET', `/customers/lookup?phone=${phone}`);
    if (look.json?.customer) custIds.push(look.json.customer.id);
  }
}
step(`khách thành viên: ${custIds.length}`, custIds.length === CUSTOMERS.length);

const line = (unit_id: string, qty: number, option_ids: string[] = [], note = ''): CartLine => {
  const u = unit(unit_id);
  const opts = option_ids.map((id) => boot.options.find((o: any) => o.id === id)).map((o: any) => ({ id: o.id, name: o.name, extra_price: o.extra_price }));
  return { id: uuidv7(), item_id: u.item_id, unit_id, item_name: '', unit_name: '', qty, unit_price: u.price, options: opts, note };
};
const wire = (ls: CartLine[]) => ls.map((l) => ({ id: l.id, item_id: l.item_id, unit_id: l.unit_id, qty: l.qty, option_ids: l.options.map((o) => o.id), note: l.note }));

// Bán nhanh: [món], thanh toán, khách (chỉ số trong custIds hoặc null)
const QUICK: Array<[CartLine[], 'cash' | 'qr', number | null]> = [
  [[line('vitquay-nua', 1, ['mamgung']), line('comthem-phan', 2)], 'cash', null],
  [[line('comvit-phan', 2), line('trada-ly', 2)], 'cash', 0],
  [[line('gaquay-con', 1, ['mamtoi'])], 'qr', 1],
  [[line('comthapcam-phan', 1), line('nuocngot-lon', 1)], 'cash', null],
  [[line('heoquay-500g', 1), line('rausong-phan', 1)], 'cash', 2],
  [[line('bunvit-phan', 3, [], 'ít bún')], 'qr', null],
  [[line('vitquay-tu', 1), line('comga-phan', 1)], 'cash', 3],
  [[line('suonquay-100g', 3), line('bia-lon', 2)], 'cash', null],
  [[line('comheo-phan', 2), line('caphe-ly', 2)], 'cash', 4],
  [[line('vitquay-con', 1, ['mamgung'], 'chặt sẵn')], 'qr', 0],
  [[line('gaquay-nua', 1), line('comthem-phan', 1)], 'cash', null],
  [[line('comvit-phan', 1, ['themtrung'])], 'cash', null],
];
const orderIds: string[] = [];
let revenue = 0;
for (const [ls, method, ci] of QUICK) {
  const customer_id = ci === null ? null : custIds[ci] ?? null;
  let cust = null;
  if (customer_id) {
    const look = await call('GET', `/customers/lookup?phone=${CUSTOMERS[ci!]![0]}`);
    cust = { available_points: look.json.customer.available_points, visits: look.json.customer.visits };
  }
  const t = computeTotals(ls, { at: Date.now(), channel: 'counter', promotions: boot.promotions ?? [], customer: cust, milestoneGiftPrice: null });
  const id = uuidv7();
  const received = Math.ceil(t.total / 50_000) * 50_000;
  const r = await post(
    '/orders',
    {
      id,
      created_at: new Date().toISOString(),
      type: 'quick',
      is_dine_in: false,
      customer_id,
      lines: wire(ls),
      payment: method === 'cash' ? { method: 'cash', received } : { method: 'qr' },
      expected: { subtotal: t.subtotal, total: t.total, points_used: t.points_used },
      offline: false,
      queue_no: null,
    },
    id,
  );
  if (r.status === 201) {
    orderIds.push(id);
    revenue += r.json.order.total;
  } else step('đơn bán nhanh', false, r.json);
}
step(`${orderIds.length} đơn bán nhanh, ${revenue.toLocaleString('vi-VN')}đ`, orderIds.length === QUICK.length);
// Một nửa đã chặt xong, vài đơn khách đã lấy → bảng số có cả "Đang làm" và "Mời nhận món".
for (const [i, id] of orderIds.entries()) {
  if (i < orderIds.length - 4) await call('POST', `/orders/${id}/ready`);
  if (i < orderIds.length - 7) await call('POST', `/orders/${id}/served`);
}

// Bàn: 1 bàn đã thanh toán, 2 bàn đang ăn
{
  const tables = (await call('GET', '/tables')).json.items?.filter((x: any) => !x.order) ?? [];
  const plan: Array<[CartLine[], boolean]> = [
    [[line('comvit-phan', 2), line('trada-ly', 2)], true],
    [[line('vitquay-nua', 1), line('comthem-phan', 3), line('bia-lon', 3)], false],
    [[line('comga-phan', 2), line('nuocngot-lon', 2)], false],
  ];
  let n = 0;
  for (const [ls, pay] of plan) {
    const tb = tables[n];
    if (!tb) break;
    const id = uuidv7();
    const r = await post('/orders', { id, created_at: new Date().toISOString(), type: 'table', table_id: tb.id, lines: wire(ls) }, id);
    if (r.status !== 201) {
      step(`mở ${tb.name}`, false, r.json);
      continue;
    }
    n++;
    if (pay) {
      const total = r.json.order.total;
      const p = await post(`/orders/${id}/payments`, { customer_id: null, payment: { method: 'cash', received: Math.ceil(total / 50_000) * 50_000 }, expected: { subtotal: total, total, points_used: 0 } });
      step(`${tb.name}: ăn xong, đã thanh toán`, p.status === 200, p.json);
    } else step(`${tb.name}: đang ăn (chưa thanh toán)`, true);
  }
}

// Đơn hẹn: chiều nay có cọc; tối nay chưa cọc
{
  const today = (h: number) => {
    const d = new Date(Date.now() + 7 * 3600_000); // giờ VN
    d.setUTCHours(h - 7, 0, 0, 0);
    return d.getTime() > Date.now() + 3600_000 ? d.toISOString() : new Date(Date.now() + 2 * 3600_000).toISOString();
  };
  const PRE: Array<[string, string, number, CartLine[], number]> = [
    ['Chị Hương', '0912888999', 16, [line('vitquay-con', 2, ['mamgung'])], 300_000],
    ['Anh Bảo (đám giỗ)', '0933444555', 18, [line('heoquay-500g', 2), line('gaquay-con', 1)], 0],
  ];
  for (const [name, phone, h, ls, dep] of PRE) {
    const t = computeTotals(ls, { at: Date.now(), channel: 'counter', promotions: [], customer: null, milestoneGiftPrice: null });
    const id = uuidv7();
    const r = await post(
      '/preorders',
      { id, created_at: new Date().toISOString(), type: 'preorder', customer_id: null, customer_name: name, phone, pickup_at: today(h), note: '', lines: wire(ls), deposit: dep ? { method: 'cash', amount: dep, received: dep } : null, expected: { subtotal: t.subtotal, total: t.total } },
      id,
    );
    step(`đơn hẹn ${name}${dep ? `, cọc ${dep.toLocaleString('vi-VN')}` : ''}`, r.status === 201, r.json);
  }
}

// Giao hàng qua app
for (const [source, code, name, ls] of [
  ['GrabFood', 'GF-8821', 'Chị Thảo', [line('comvit-phan', 2), line('nuocngot-lon', 2)]],
  ['ShopeeFood', 'SPF-5530', 'Anh Long', [line('vitquay-nua', 1)]],
] as const) {
  const t = computeTotals(
    ls.map((l) => ({ ...l, unit_price: unit(l.unit_id).channel_prices?.[source] ?? l.unit_price })),
    { at: Date.now(), channel: 'delivery', promotions: [], customer: null, milestoneGiftPrice: null },
  );
  const id = uuidv7();
  const r = await post('/orders', { id, created_at: new Date().toISOString(), type: 'delivery', source, app_code: code, customer_name: name, phone: null, address: null, lines: wire([...ls]), expected: { subtotal: t.subtotal, total: t.total } }, id);
  step(`đơn ${source} ${code}`, r.status === 201, r.json);
}

// Phiếu chi: 1 phiếu nhỏ (xong ngay), 1 phiếu vượt hạn mức (chờ QL duyệt)
{
  const a = await post('/expenses', { id: uuidv7(), category: 'da', description: 'Đá cây', amount: 30_000, source: 'cash', photo: await photo() });
  step('phiếu chi đá cây 30.000', a.status === 201, a.json);
  const b = await post('/expenses', { id: uuidv7(), category: 'than', description: 'Than quay lò', amount: 400_000, source: 'cash', photo: await photo() });
  step(`phiếu chi than 400.000 → ${b.json?.status === 'pending' ? 'chờ duyệt' : b.json?.status}`, b.status === 201, b.json);
}

console.log(
  warn
    ? `\nXong, có ${warn} bước không thành công (xem dấu "!" ở trên).`
    : '\nĐã nạp xong dữ liệu mẫu. Mở http://localhost:5173/manage/ (PIN Chủ 27394 / QL 58162) để xem.',
);
