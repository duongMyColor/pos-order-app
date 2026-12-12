/**
 * Kiểm thử nhanh luồng chính trên `wrangler dev` cục bộ (dữ liệu seed). Không chạy trên production.
 *   npm run pair:code -- pos "Máy test"   → lấy mã
 *   npx tsx scripts/smoke.ts <mã ghép> [http://127.0.0.1:8787]
 */
import { uuidv7, computeTotals, type CartLine } from '@pos/shared';

const [code, base = 'http://127.0.0.1:8787'] = process.argv.slice(2);
if (!code) throw new Error('Thiếu mã ghép');
const API = `${base}/api/v1`;
const STAFF = { owner: '01938a00-0000-7000-8000-0000000000a1', manager: '01938a00-0000-7000-8000-0000000000a2', ha: '01938a00-0000-7000-8000-0000000000a3' };

let device = '';
let session = '';
let failed = 0;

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

function check(name: string, ok: boolean, info?: unknown) {
  console.log(`${ok ? 'OK  ' : 'FAIL'} ${name}${ok ? '' : ` → ${JSON.stringify(info)}`}`);
  if (!ok) failed++;
}

const pair = await call('POST', '/auth/pair', { code, name: 'Máy test' });
check('ghép thiết bị', pair.status === 200, pair.json);
device = pair.json.token;

const staffList = await call('GET', '/auth/staff');
check('danh sách NV đăng nhập được (4, trừ NV chặt)', staffList.json.items?.length === 4, staffList.json);

const bad = await call('POST', '/auth/pin', { staff_id: STAFF.ha, pin: '11111' });
check('sai PIN → 401', bad.status === 401, bad.json);

const login = await call('POST', '/auth/pin', { staff_id: STAFF.ha, pin: '40817' });
check('NV Hà đăng nhập PIN', login.status === 200 && !!login.json.offline?.hash, login.json);
session = login.json.token;

const me = await call('GET', '/me');
check('/me', me.json.staff?.name === 'Hà', me.json);

const boot = await call('GET', '/bootstrap');
check('bootstrap có 16 món, 22 đơn vị', boot.json.items?.length === 16 && boot.json.units?.length === 22, Object.keys(boot.json));
const boot304 = await call('GET', '/bootstrap', undefined, { 'If-None-Match': boot.json.snapshot_version });
check('bootstrap 304 khi không đổi', boot304.status === 304, boot304.status);

const noShift = await call('POST', '/orders', {}, { 'Idempotency-Key': 'x' });
check('tạo đơn sai dữ liệu → 400', noShift.status === 400, noShift.json);

const stockDenied = await call('POST', '/stock/in', { id: uuidv7(), product_id: 'vitquay', con: 6, grams: null }, { 'Idempotency-Key': uuidv7() });
check('NV order không được nhập lò → 403', stockDenied.status === 403, stockDenied.json);
{
  const k = uuidv7();
  const nvOpen = await call('POST', '/shifts/open', { id: k, name: 'Ca sáng', cashier_id: STAFF.ha, opening_cash: 1_000_000 }, { 'Idempotency-Key': k });
  check('NV order không được mở ca → 403 (EP-40)', nvOpen.status === 403, nvOpen.json);
}

// QL nhập lò
session = (await call('POST', '/auth/pin', { staff_id: STAFF.manager, pin: '58162' })).json.token;
const sin = await call('POST', '/stock/in', { id: uuidv7(), product_id: 'vitquay', con: 6, grams: null }, { 'Idempotency-Key': uuidv7() });
check('QL nhập lò 6 con vịt = 13.200 g', sin.status === 201 && sin.json.added === 13200, sin.json);
await call('POST', '/stock/in', { id: uuidv7(), product_id: 'heoquay', con: null, grams: 3000 }, { 'Idempotency-Key': uuidv7() });

// Mở ca
const shiftId = uuidv7();
const shift = await call('POST', '/shifts/open', { id: shiftId, name: 'Ca sáng', cashier_id: STAFF.ha, opening_cash: 1_000_000 }, { 'Idempotency-Key': shiftId });
check('mở ca', shift.status === 201 || shift.json.error?.code === 'SHIFT_ALREADY_OPEN', shift.json);

session = (await call('POST', '/auth/pin', { staff_id: STAFF.ha, pin: '40817' })).json.token;

// Đơn tiền mặt: nửa con vịt + cơm thập cẩm
const lines: CartLine[] = [
  { id: uuidv7(), item_id: 'vitquay', unit_id: 'vitquay-nua', item_name: '', unit_name: '', qty: 1, unit_price: 330000, options: [{ id: 'mamgung', name: '', extra_price: 0 }], note: 'chặt nhỏ' },
  { id: uuidv7(), item_id: 'comthapcam', unit_id: 'comthapcam-phan', item_name: '', unit_name: '', qty: 2, unit_price: 50000, options: [], note: '' },
];
const t = computeTotals(lines, { at: Date.now(), channel: 'counter', promotions: [], customer: null, milestoneGiftPrice: null });
const orderId = uuidv7();
const orderBody = {
  id: orderId,
  created_at: new Date().toISOString(),
  type: 'quick',
  is_dine_in: false,
  customer_id: null,
  lines: lines.map((l) => ({ id: l.id, item_id: l.item_id, unit_id: l.unit_id, qty: l.qty, option_ids: l.options.map((o) => o.id), note: l.note })),
  payment: { method: 'cash', received: 500000 },
  expected: { subtotal: t.subtotal, total: t.total, points_used: 0 },
  offline: false,
  queue_no: null,
};
const order = await call('POST', '/orders', orderBody, { 'Idempotency-Key': orderId });
check('tạo đơn tiền mặt 430.000, thối 70.000', order.status === 201 && order.json.order.total === 430000 && order.json.change === 70000, order.json);
check('có số thứ tự + 3 lệnh in (HĐ + 2 trạm)', order.json.order?.queue_no >= 1 && order.json.print_jobs?.length === 3, order.json);
const replay = await call('POST', '/orders', orderBody, { 'Idempotency-Key': orderId });
check('gửi lại cùng Idempotency-Key → trả kết quả cũ', replay.status === 201 && replay.json.order.code === order.json.order.code, replay.json);

const stock = await call('GET', '/stock');
const vit = stock.json.products.find((p: any) => p.id === 'vitquay');
const heo = stock.json.products.find((p: any) => p.id === 'heoquay');
check('trừ kho: vịt 13200-1100-160=11940, heo 3000-160=2840', vit.qty === 11940 && heo.qty === 2840, { vit: vit.qty, heo: heo.qty });

// Khách hàng + điểm
const staffPhone = await call('GET', '/customers/lookup?phone=0933333333');
check('chặn tích điểm SĐT NV', staffPhone.status === 403 && staffPhone.json.error.code === 'STAFF_PHONE_BLOCKED', staffPhone.json);
const cid = uuidv7();
const cust = await call('POST', '/customers', { id: cid, phone: '0987654321', name: 'Chị Lan' }, { 'Idempotency-Key': cid });
check('tạo thành viên', cust.status === 201 || cust.json.error?.code === 'CUSTOMER_EXISTS', cust.json);
const custId = cust.json.customer.id;
const o2 = uuidv7();
const l2 = [{ id: uuidv7(), item_id: 'comvit', unit_id: 'comvit-phan', item_name: '', unit_name: '', qty: 3, unit_price: 45000, options: [], note: '' }];
const look = await call('GET', '/customers/lookup?phone=0987654321');
const t2 = computeTotals(l2, { at: Date.now(), channel: 'counter', promotions: [], customer: { available_points: look.json.customer.available_points, visits: look.json.customer.visits }, milestoneGiftPrice: null });
const qrOrder = await call(
  'POST',
  '/orders',
  { ...orderBody, id: o2, customer_id: custId, lines: l2.map((l) => ({ id: l.id, item_id: l.item_id, unit_id: l.unit_id, qty: l.qty, option_ids: [], note: '' })), payment: { method: 'qr' }, expected: { subtotal: t2.subtotal, total: t2.total, points_used: t2.points_used } },
  { 'Idempotency-Key': o2 },
);
check('đơn QR có khách: 135.000 → +13 điểm', qrOrder.status === 201 && qrOrder.json.customer?.points_earned === 13, qrOrder.json);

const o3 = uuidv7();
const mismatch = await call('POST', '/orders', { ...orderBody, id: o3, lines: orderBody.lines.map((l) => ({ ...l, id: uuidv7() })), expected: { subtotal: 1, total: 1, points_used: 0 } }, { 'Idempotency-Key': o3 });
check('giá lệch (online) → 422 TOTAL_MISMATCH', mismatch.status === 422 && mismatch.json.error.code === 'TOTAL_MISMATCH', mismatch.json);

// In lại: NV cần QL duyệt
const rp = await call('POST', `/orders/${orderId}/reprint`, { reason: 'Khách yêu cầu' });
check('NV in lại → APPROVAL_REQUIRED', rp.status === 403 && rp.json.error.code === 'APPROVAL_REQUIRED', rp.json);
const self = await call('POST', '/auth/approve', { pin: '40817', action: 'pos.reprint', reason: 'tự duyệt' });
check('không tự duyệt cho mình', self.status === 403 && self.json.error.code === 'SELF_APPROVAL', self.json);
const ap = await call('POST', '/auth/approve', { pin: '58162', action: 'pos.reprint', reason: 'In lại HĐ' });
check('QL nhập PIN duyệt', ap.status === 200 && !!ap.json.token, ap.json);
const rp2 = await call('POST', `/orders/${orderId}/reprint`, { reason: 'Khách yêu cầu' }, { 'X-Approver-Token': ap.json.token });
check('in lại lần 1 với approver token', rp2.status === 200 && rp2.json.print_job.n === 1, rp2.json);
const rp3 = await call('POST', `/orders/${orderId}/reprint`, { reason: 'Khách yêu cầu' }, { 'X-Approver-Token': ap.json.token });
check('approver token chỉ dùng 1 lần', rp3.status === 403, rp3.json);

const ready = await call('POST', `/orders/${orderId}/ready`);
check('chặt xong', ready.status === 200, ready.json);

const dash = await call('GET', '/reports/dashboard');
check('NV không xem doanh thu', dash.status === 403, dash.json);

// ----- Bàn (pos-order.md loại 2): mở bàn → thêm món → thanh toán sau
const comvitLine = () => ({ id: uuidv7(), item_id: 'comvit', unit_id: 'comvit-phan', qty: 1, option_ids: [] as string[], note: '' });
const tables = await call('GET', '/tables');
check('sơ đồ bàn', tables.status === 200 && tables.json.items?.length > 0, tables.json);
const tableId = tables.json.items?.find((x: any) => !x.order)?.id;
const tOrder = uuidv7();
const tab = await call('POST', '/orders', { id: tOrder, created_at: new Date().toISOString(), type: 'table', table_id: tableId, lines: [comvitLine()] }, { 'Idempotency-Key': tOrder });
check('mở bàn: đơn new, chưa thu', tab.status === 201 && tab.json.order?.status === 'new' && tab.json.order?.total === 45000, tab.json);
const tBusy = uuidv7();
const busy = await call('POST', '/orders', { id: tBusy, created_at: new Date().toISOString(), type: 'table', table_id: tableId, lines: [comvitLine()] }, { 'Idempotency-Key': tBusy });
check('bàn đang có khách → 409 TABLE_BUSY', busy.status === 409 && busy.json.error?.code === 'TABLE_BUSY', busy.json);
const add = await call('POST', `/orders/${tOrder}/items`, { lines: [comvitLine()] }, { 'Idempotency-Key': uuidv7() });
check('thêm món vào bàn (+45.000, in phiếu bếp)', add.status === 201 && add.json.added === 45000, add.json);

// ----- Đơn hẹn có cọc tiền mặt
const pOrder = uuidv7();
const pickup = new Date(Date.now() + 2 * 3600_000).toISOString();
const pre = await call(
  'POST',
  '/preorders',
  { id: pOrder, created_at: new Date().toISOString(), type: 'preorder', customer_id: null, customer_name: 'Anh Minh', phone: '0911222333', pickup_at: pickup, note: 'lấy 11h', lines: [comvitLine(), comvitLine()], deposit: { method: 'cash', amount: 50000, received: 50000 }, expected: { subtotal: 90000, total: 90000 } },
  { 'Idempotency-Key': pOrder },
);
check('nhận đơn hẹn, cọc 50.000', pre.status === 201 && pre.json.order?.deposit === 50000, pre.json);
const preList = await call('GET', '/preorders');
check('đơn hẹn ở trạng thái Đã cọc', preList.json.items?.find((x: any) => x.id === pOrder)?.stage === 'deposited', preList.json);
const notSent = await call('POST', `/orders/${pOrder}/ready`);
check('chưa gửi bếp thì chưa "Sẵn sàng" được', notSent.status === 409, notSent.json);
const kit = await call('POST', `/orders/${pOrder}/kitchen`);
check('gửi bếp đơn hẹn (in phiếu bếp + trừ kho)', kit.status === 200, kit.json);
const pReady = await call('POST', `/orders/${pOrder}/ready`);
check('đơn hẹn sẵn sàng giao', pReady.status === 200, pReady.json);
const pPay = await call('POST', `/orders/${pOrder}/payments`, { customer_id: null, payment: { method: 'cash', received: 40000 }, expected: { subtotal: 90000, total: 90000, points_used: 0 } }, { 'Idempotency-Key': uuidv7() });
check('khách lấy: thu nốt 40.000 → Hoàn tất', pPay.status === 200 && pPay.json.order?.due === 40000 && pPay.json.order?.status === 'completed', pPay.json);

// ----- Giao hàng Grab (app trả, không vào két)
const bootU = boot.json.units.find((u: any) => u.id === 'comvit-phan');
const grabPrice = bootU?.channel_prices?.GrabFood ?? bootU?.price;
const dOrder = uuidv7();
const del = await call(
  'POST',
  '/orders',
  { id: dOrder, created_at: new Date().toISOString(), type: 'delivery', source: 'GrabFood', app_code: 'GF-123', customer_name: 'Chị Mai', phone: '0912345678', address: '12 Lê Lợi', lines: [comvitLine()], expected: { subtotal: grabPrice, total: grabPrice } },
  { 'Idempotency-Key': dOrder },
);
check('đơn Grab: đã thu qua app', del.status === 201 && del.json.order?.status === 'paid', del.json);

// ----- Chi vượt hạn mức → Chờ duyệt (approval-workflow.md)
const noPhoto = await call('POST', '/expenses', { id: uuidv7(), category: 'da', description: 'Đá cây', amount: 50000, source: 'cash' }, { 'Idempotency-Key': uuidv7() });
check('NV chi không có ảnh → 422', noPhoto.status === 422, noPhoto.json);
const expOver = await call('POST', '/expenses', { id: uuidv7(), category: 'khac', description: 'Sửa bếp', amount: 300000, source: 'cash', photo: 'test/photo.jpg' }, { 'Idempotency-Key': uuidv7() });
check('NV chi 300.000 > hạn mức → chờ duyệt', expOver.status === 201 && expOver.json.status === 'pending', expOver.json);

// Chốt ca: NV gửi số đếm, QL chốt
const cur = await call('GET', '/shifts/current');
check('NV không thấy số máy tính của két', cur.json.cash === null, cur.json);
const cnt = await call('POST', `/shifts/${cur.json.shift.id}/count`, { counted_cash: 1_610_000 });
check('NV gửi số đếm', cnt.status === 200, cnt.json);
session = (await call('POST', '/auth/pin', { staff_id: STAFF.manager, pin: '58162' })).json.token;
const d2 = await call('GET', '/reports/dashboard');
check('QL xem Tổng quan', d2.status === 200 && d2.json.orders >= 2, d2.json);
const blocked = await call('POST', `/shifts/${cur.json.shift.id}/close`, { counted_cash: 1_000_000, keep_cash: 1_000_000 }, { 'Idempotency-Key': uuidv7() });
check('chốt ca bị chặn: còn bàn chưa thanh toán', blocked.status === 409 && blocked.json.error?.code === 'SHIFT_BLOCKED', blocked.json);
const tPay = await call('POST', `/orders/${tOrder}/payments`, { customer_id: null, payment: { method: 'cash', received: 100000 }, expected: { subtotal: 90000, total: 90000, points_used: 0 } }, { 'Idempotency-Key': uuidv7() });
check('thanh toán bàn 90.000, thối 10.000', tPay.status === 200 && tPay.json.change === 10000 && tPay.json.order?.status === 'paid', tPay.json);
const blocked2 = await call('POST', `/shifts/${cur.json.shift.id}/close`, { counted_cash: 1_000_000, keep_cash: 1_000_000 }, { 'Idempotency-Key': uuidv7() });
check('chốt ca bị chặn: còn phiếu chi chờ duyệt', blocked2.status === 409 && /chờ duyệt/.test(blocked2.json.error?.message ?? ''), blocked2.json);
const queue = await call('GET', '/approvals');
const req1 = queue.json.items?.find((x: any) => x.type === 'expense');
check('QL thấy yêu cầu chi trong Chờ duyệt', !!req1 && req1.can_resolve === true, queue.json);
const rejNoReason = await call('POST', `/approvals/${req1?.id}/resolve`, { decision: 'reject' });
check('từ chối phải ghi lý do', rejNoReason.status === 400, rejNoReason.json);
const rej = await call('POST', `/approvals/${req1?.id}/resolve`, { decision: 'reject', reason: 'Không cần sửa' });
check('QL từ chối phiếu chi', rej.status === 200 && rej.json.status === 'rejected', rej.json);
const cur2 = await call('GET', '/shifts/current');
// Két = 1.000.000 + 430.000 (bán nhanh) + 90.000 (bàn) + 50.000 (cọc) + 40.000 (đơn hẹn); chi bị từ chối không tính.
check('két phải có = 1.610.000', cur2.json.cash?.expected === 1_610_000, cur2.json);
const close = await call('POST', `/shifts/${cur.json.shift.id}/close`, { counted_cash: 1_610_000, keep_cash: 1_000_000 }, { 'Idempotency-Key': uuidv7() });
check('QL chốt ca khớp, nộp chủ 610.000', close.status === 200 && close.json.diff === 0 && close.json.hand_over === 610_000, close.json);

// Hủy HĐ (QL tự làm), cộng lại kho
const v = await call('POST', `/orders/${o2}/void`, { reason: 'Khách đổi ý', stock_mode: 'back', refund_mode: 'ck' }, { 'Idempotency-Key': uuidv7() });
check('QL hủy HĐ QR, cộng lại kho', v.status === 200, v.json);

// Sửa phiếu kho (QL, phiếu của mình) → Chờ duyệt
const hist = await call('GET', '/stock/history?type=in');
const myIn = hist.json.items?.find((x: any) => x.product_id === 'heoquay');
const sedit = await call('POST', `/stock/logs/${myIn?.id}/edit`, { qty: 3200, reason: 'Cân nhầm' });
check('QL sửa phiếu kho → gửi duyệt', sedit.status === 202 && sedit.json.status === 'pending', sedit.json);
const selfAp = await call('POST', `/approvals/${sedit.json.approval_id}/resolve`, { decision: 'approve' });
check('QL không tự duyệt phiếu của mình (SELF_BLOCK)', selfAp.status === 403 && selfAp.json.error?.code === 'SELF_BLOCK', selfAp.json);

// Chốt kho cuối ngày
const st2 = await call('GET', '/stock');
const vit2 = st2.json.products.find((p: any) => p.id === 'vitquay');
const chk = await call('POST', '/stock/checks', { id: uuidv7(), rows: [{ product_id: 'vitquay', actual: vit2.qty, keep: vit2.qty, note: 'Giữ sang mai' }], photo: null }, { 'Idempotency-Key': uuidv7() });
check('chốt kho: khớp, giữ sang mai', chk.status === 201 && chk.json.rows?.[0]?.variance === 0, chk.json);
const chk2 = await call('POST', '/stock/checks', { id: uuidv7(), rows: [{ product_id: 'vitquay', actual: 0, keep: 0 }] }, { 'Idempotency-Key': uuidv7() });
check('chốt kho lần 2 trong ngày → 409', chk2.status === 409, chk2.json);

// Chấm công (attendance.md): QL chấm cho NV, không tự chấm cho mình
{
  const k1 = uuidv7();
  const self = await call('POST', '/attendance/clock', { id: k1, staff_id: STAFF.manager }, { 'Idempotency-Key': k1 });
  check('không tự chấm công cho mình', self.status === 403 && self.json.error?.code === 'SELF_CLOCK', self.json);
  const k2 = uuidv7();
  const cin = await call('POST', '/attendance/clock', { id: k2, staff_id: STAFF.ha }, { 'Idempotency-Key': k2 });
  check('QL bấm Vào ca cho Hà', cin.status === 201 && cin.json.action === 'in', cin.json);
  const k3 = uuidv7();
  const cout = await call('POST', '/attendance/clock', { id: k3, staff_id: STAFF.ha }, { 'Idempotency-Key': k3 });
  check('QL bấm Ra ca cho Hà', cout.status === 200 && cout.json.action === 'out', cout.json);
  const inAt = new Date(Date.parse(cin.json.entry.in_at) - 3600_000).toISOString();
  const noReason = await call('PATCH', `/attendance/${k2}`, { in_at: inAt, reason: '' });
  check('sửa giờ không có lý do → 400', noReason.status === 400, noReason.json);
  const fix = await call('PATCH', `/attendance/${k2}`, { in_at: inAt, reason: 'Quên bấm vào ca' });
  check('sửa giờ vào có lý do', fix.status === 200 && fix.json.entry.edited === true, fix.json);
  const sheet = await call('GET', '/attendance');
  const ha = sheet.json.sheet?.find((x: any) => x.staff_id === STAFF.ha);
  check('bảng giờ công: Hà ≈ 1 giờ, 1 ngày công', ha?.work_days === 1 && ha.total_hours >= 0.99 && ha.total_hours <= 1.1, sheet.json);
  const csv = await fetch(`${API}/attendance?format=csv`, { headers: { 'X-Device-Token': device, Authorization: `Bearer ${session}` } });
  const bytes = new Uint8Array(await csv.arrayBuffer());
  const csvText = new TextDecoder().decode(bytes);
  check('xuất CSV có BOM', csv.status === 200 && bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf && csvText.includes('Hà'), csv.status);
}

// Webhook SePay
const hook = await fetch(`${base}/webhooks/sepay`, { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Apikey sai' }, body: '{}' });
check('webhook sai API key → 401', hook.status === 401, hook.status);

console.log(failed ? `\n${failed} kiểm tra lỗi` : '\nTất cả kiểm tra đều đạt');
process.exit(failed ? 1 : 0);
