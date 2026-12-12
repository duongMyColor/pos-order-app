/**
 * POS ↔ server: bootstrap (LDB-05), outbox (OFF-03), bán offline (OFF-01, OFF-04, OFF-05), realtime (RT-05),
 * đăng nhập offline (LDB-09).
 */
import {
  businessDate,
  hashPinOffline,
  safeEqual,
  uuidv7,
  type CartSnapshot,
  type HubEvent,
  type QuickOrderRequest,
  type PaymentInput,
} from '@pos/shared';
import { api, ApiError, getAuth, NetworkError, setAuth } from '../../shared/api';
import { delMeta, getMeta, getPosDb, setMeta, type LocalOrder, type OutboxRow } from '../../shared/db';
import { connectHub, type HubConn } from '../../shared/socket';
import { ting } from '../../shared/sound';
import { toast } from '../../design-system/components';
import { onOrderHubEvent, refreshOrderLists } from './orders';
import { cartLines, cartTotals, clearCart, usePos, type Catalog, type SessionInfo, type ShiftInfo } from './store';

const db = () => getPosDb(usePos.getState().storeId!);

// ---------------------------------------------------------------- Bootstrap (LDB-05)
export async function loadCatalogFromCache(): Promise<boolean> {
  const cached = await getMeta<Catalog>('pos', 'catalog');
  if (cached) usePos.setState({ catalog: cached });
  const q = await getMeta<number>('pos', `queue:${businessDate(Date.now())}`);
  if (q) usePos.setState({ lastQueueNo: q });
  return !!cached;
}

export async function refreshCatalog(): Promise<void> {
  const prev = usePos.getState().catalog;
  const data = await api<Catalog | null>('GET', '/bootstrap', undefined, {
    headers: prev?.snapshot_version ? { 'If-None-Match': prev.snapshot_version } : {},
  });
  if (!data) return; // 304: không đổi
  // Ghi đè bảng tham chiếu trong 1 transaction (LDB-05).
  const d = db();
  await d.transaction('rw', [d.categories, d.items, d.units, d.option_groups, d.options, d.promotions, d.staff, d.permissions, d.stock, d.customers], async () => {
    await Promise.all([d.categories.clear(), d.items.clear(), d.units.clear(), d.option_groups.clear(), d.options.clear(), d.promotions.clear(), d.staff.clear(), d.permissions.clear(), d.stock.clear(), d.customers.clear()]);
    await d.categories.bulkPut(data.categories);
    await d.items.bulkPut(data.items);
    await d.units.bulkPut(data.units);
    await d.option_groups.bulkPut(data.option_groups);
    await d.options.bulkPut(data.options);
    await d.promotions.bulkPut(data.promotions);
    await d.staff.bulkPut(data.staff);
    await d.permissions.bulkPut(Object.entries(data.permissions).map(([role, matrix]) => ({ role, matrix })));
    await d.stock.bulkPut(data.stock);
    await d.customers.bulkPut(data.customers);
  });
  await setMeta('pos', 'catalog', data);
  usePos.setState({ catalog: data });
}

// ---------------------------------------------------------------- Đăng nhập
export async function loginOnline(staffId: string, pin: string): Promise<void> {
  const r = await api<{ token: string; staff: SessionInfo['staff']; permissions: SessionInfo['permissions']; offline: { salt: string; hash: string } }>('POST', '/auth/pin', { staff_id: staffId, pin });
  const session: SessionInfo = { token: r.token, staff: r.staff, permissions: r.permissions, offline: false };
  setAuth({ session: r.token });
  // Giữ phiên theo NV để đơn offline gửi bằng đúng người tạo.
  const tokens = (await getMeta<Record<string, string>>('pos', 'staff_sessions')) ?? {};
  tokens[r.staff.id] = r.token;
  await setMeta('pos', 'staff_sessions', tokens);
  await setMeta('pos', 'session', session);
  // Cập nhật mã băm PIN offline trong bản sao (LDB-09).
  const st = usePos.getState().storeId;
  if (st) await getPosDb(st).staff.update(staffId, { offline_pin_hash: r.offline.hash });
  usePos.setState({ session });
}

/** LDB-09: đăng nhập offline bằng mã băm riêng của máy. Sai 5 lần → khóa tới khi có mạng. */
export async function loginOffline(staffId: string, pin: string): Promise<void> {
  const fails = (await getMeta<number>('pos', 'offline_fails')) ?? 0;
  if (fails >= 5) throw new Error('Sai PIN 5 lần. Máy bị khóa tới khi có mạng');
  const cat = usePos.getState().catalog;
  const st = cat?.staff.find((s) => s.id === staffId);
  const local = await db().staff.get(staffId);
  const hash = local?.offline_pin_hash ?? st?.offline_pin_hash;
  if (!cat || !st || !hash) throw new Error('NV này chưa đăng nhập online trên máy trong 7 ngày gần nhất');
  const h = await hashPinOffline(pin, cat.offline_salt, staffId);
  if (!safeEqual(h, hash)) {
    await setMeta('pos', 'offline_fails', fails + 1);
    throw new Error(`PIN không đúng (còn ${4 - fails} lần)`);
  }
  await setMeta('pos', 'offline_fails', 0);
  const tokens = (await getMeta<Record<string, string>>('pos', 'staff_sessions')) ?? {};
  const role = cat.permissions[st.role_id] ?? {};
  const session: SessionInfo = { token: tokens[staffId] ?? null, staff: { id: st.id, name: st.name, role_id: st.role_id, base: st.base }, permissions: role, offline: true };
  setAuth({ session: session.token });
  await setMeta('pos', 'session', session);
  usePos.setState({ session });
}

export async function login(staffId: string, pin: string) {
  try {
    await loginOnline(staffId, pin);
    await setMeta('pos', 'offline_fails', 0);
  } catch (e) {
    if (e instanceof NetworkError) return loginOffline(staffId, pin);
    throw e;
  }
}

export async function logout() {
  const s = usePos.getState().session;
  if (s?.token && !s.offline) await api('POST', '/auth/logout').catch(() => undefined);
  setAuth({ session: null });
  await delMeta('pos', 'session');
  usePos.setState({ session: null });
  clearCart();
}

// ---------------------------------------------------------------- Outbox (OFF-03)
let flushing = false;
let backoff = 1000;
let flushTimer: ReturnType<typeof setTimeout> | null = null;

async function countOutbox() {
  const all = await db().outbox.toArray();
  usePos.setState({ outboxCount: all.length, outboxFailed: all.filter((x) => x.status === 'failed').length });
}

async function sendRow(row: OutboxRow): Promise<unknown> {
  return api('POST', row.endpoint, row.body, { idempotencyKey: row.id, session: row.session ?? getAuth().session, timeoutMs: 8000 });
}

async function onOrderSynced(row: OutboxRow, res: OrderResult) {
  await db().orders.update(row.id, { code: res.order.code, queue_no: res.order.queue_no, synced: true });
  if (res.order.queue_no) noteQueue(res.order.queue_no);
}

/** Gửi lần lượt theo thứ tự. Lỗi mạng → thử lại chờ lâu dần. Lỗi 4xx → "cần xử lý". */
export async function flushOutbox(): Promise<void> {
  if (flushing || !usePos.getState().storeId) return;
  flushing = true;
  try {
    const rows = await db().outbox.where('status').equals('pending').sortBy('created_at');
    for (const row of rows) {
      try {
        const res = await sendRow(row);
        if (row.kind === 'order') await onOrderSynced(row, res as OrderResult);
        await db().outbox.delete(row.id);
        backoff = 1000;
      } catch (e) {
        if (e instanceof NetworkError) {
          usePos.setState({ online: false });
          scheduleFlush();
          break;
        }
        const msg = e instanceof ApiError ? `${e.code}: ${e.message}` : String(e);
        await db().outbox.update(row.id, { status: 'failed', tries: row.tries + 1, error: msg });
        toast(`Đơn gửi lỗi, cần QL xử lý: ${msg}`, 'danger', 6000);
      }
    }
  } finally {
    flushing = false;
    await countOutbox();
  }
}

function scheduleFlush() {
  if (flushTimer) return;
  flushTimer = setTimeout(() => {
    flushTimer = null;
    void flushOutbox();
  }, backoff);
  backoff = Math.min(backoff * 2, 30_000);
}

// ---------------------------------------------------------------- Số thứ tự (OFF-04)
function noteQueue(n: number) {
  const day = businessDate(Date.now());
  if (n > usePos.getState().lastQueueNo) {
    usePos.setState({ lastQueueNo: n });
    void setMeta('pos', `queue:${day}`, n);
  }
}

// ---------------------------------------------------------------- Bán hàng
export interface OrderResult {
  order: { id: string; code: string; queue_no: number | null; total: number; status: string; discount_label: string | null };
  change: number | null;
  customer: { id: string; points_earned: number; points_after: number; visits: number } | null;
  print_jobs: Array<{ id: string; type: string; station_id: string | null }>;
}

export interface SubmitResult {
  offline: boolean;
  queue_no: number | null;
  code: string | null;
  total: number;
  change: number | null;
  result?: OrderResult;
}

/**
 * Thu tiền: mọi đơn vào outbox TRƯỚC rồi mới gửi (OFF-03). Có mạng → chờ phản hồi để lấy số thứ tự.
 * Lỗi mạng → chuyển thành đơn offline, POS tự cấp số tiếp theo (OFF-04), giữ giờ POS (OFF-05).
 */
export async function submitOrder(payment: PaymentInput, orderId?: string): Promise<SubmitResult> {
  const s = usePos.getState();
  const totals = cartTotals(s);
  const id = orderId ?? uuidv7();
  const now = Date.now();
  const offlineNow = !s.online;
  const req: QuickOrderRequest = {
    id,
    created_at: new Date(now).toISOString(),
    type: 'quick',
    is_dine_in: s.isDineIn,
    customer_id: s.customer?.id ?? null,
    lines: s.lines.map((l) => ({ id: l.id, item_id: l.item_id, unit_id: l.unit_id, qty: l.qty, option_ids: l.options.map((o) => o.id), note: l.note })),
    payment,
    expected: { subtotal: totals.subtotal, total: totals.total, points_used: totals.points_used },
    offline: offlineNow,
    queue_no: offlineNow ? s.lastQueueNo + 1 : null,
  };
  if (offlineNow) noteQueue(req.queue_no!);
  const row: OutboxRow = { id, endpoint: '/orders', method: 'POST', body: req, created_at: now, tries: 0, status: 'pending', session: s.session?.token ?? null, kind: 'order' };
  const local: LocalOrder = { id, business_date: businessDate(now), status: 'paid', code: null, queue_no: req.queue_no, total: totals.total, created_at: now, synced: false, request: req };
  const d = db();
  await d.transaction('rw', [d.outbox, d.orders], async () => {
    await d.outbox.put(row);
    await d.orders.put(local);
  });

  const asOffline = async (): Promise<SubmitResult> => {
    if (!req.offline) {
      req.offline = true;
      req.queue_no = usePos.getState().lastQueueNo + 1;
      req.created_at = new Date(now).toISOString();
      noteQueue(req.queue_no);
      await d.outbox.update(id, { body: req });
      await d.orders.update(id, { queue_no: req.queue_no, request: req });
    }
    usePos.setState({ online: false });
    scheduleFlush();
    await countOutbox();
    return { offline: true, queue_no: req.queue_no, code: null, total: totals.total, change: payment.method === 'cash' ? payment.received - totals.total : null };
  };

  if (offlineNow) return asOffline();
  try {
    const res = (await sendRow(row)) as OrderResult;
    await onOrderSynced(row, res);
    await d.outbox.delete(id);
    await countOutbox();
    return { offline: false, queue_no: res.order.queue_no, code: res.order.code, total: res.order.total, change: res.change, result: res };
  } catch (e) {
    if (e instanceof NetworkError) return asOffline();
    // Lỗi nghiệp vụ (giá cũ, hết món, chưa mở ca…) → bỏ khỏi outbox, báo NV sửa giỏ.
    await d.transaction('rw', [d.outbox, d.orders], async () => {
      await d.outbox.delete(id);
      await d.orders.delete(id);
    });
    if (e instanceof ApiError && e.code === 'TOTAL_MISMATCH') void refreshCatalog().catch(() => undefined);
    throw e;
  }
}

/** Ghi nhật ký "Xóa đơn" (pos-order.md): gửi ngay nếu có mạng (có thể cần PIN QL), mất mạng thì xếp hàng. */
export async function logCartCleared(amount: number, items: string, approverToken?: string) {
  const id = uuidv7();
  const body = { id, amount, items: items.slice(0, 500) };
  if (usePos.getState().online) {
    try {
      return await api<{ free_left: number }>('POST', '/pos/cart-cleared', body, { idempotencyKey: id, approverToken });
    } catch (e) {
      if (!(e instanceof NetworkError)) throw e;
    }
  }
  await db().outbox.put({ id, endpoint: '/pos/cart-cleared', method: 'POST', body, created_at: Date.now(), tries: 0, status: 'pending', session: getAuth().session, kind: 'other' });
  await countOutbox();
  return null;
}

// ---------------------------------------------------------------- Realtime
let hubConn: HubConn | null = null;
let lastMirror = 0;
let mirrorTimer: ReturnType<typeof setTimeout> | null = null;

export function startHub() {
  if (hubConn) return hubConn;
  hubConn = connectHub(() => {
    const a = getAuth();
    return a.device ? { token: a.device, session: a.session } : null;
  });
  hubConn.onStatus((online) => {
    if (online) {
      usePos.setState({ online: true });
      backoff = 1000;
      void flushOutbox();
      void refreshCatalog().catch(() => undefined);
      void refreshShift().catch(() => undefined);
      // RT-06: nối lại → tải lại bàn đang mở / đơn hẹn.
      refreshOrderLists();
    }
  });
  hubConn.on(onHubEvent);
  hubConn.on(onOrderHubEvent);
  return hubConn;
}

export function stopHub() {
  hubConn?.close();
  hubConn = null;
}

function onHubEvent(e: HubEvent) {
  const s = usePos.getState();
  switch (e.type) {
    case 'stock.changed': {
      if (!s.catalog) return;
      const stock = s.catalog.stock.map((p) => (p.id === e.data.product_id ? { ...p, qty: e.data.qty, off: e.data.off } : p));
      usePos.setState({ catalog: { ...s.catalog, stock } });
      void db().stock.update(e.data.product_id, { qty: e.data.qty, off: e.data.off });
      break;
    }
    case 'menu.changed':
      void refreshCatalog().catch(() => undefined);
      break;
    case 'order.ready': {
      const k = s.kitchen.find((x) => x.order_id === e.data.order_id);
      if (k) usePos.setState({ kitchen: s.kitchen.filter((x) => x !== k), ready: [...s.ready.filter((x) => x.order_id !== k.order_id), k] });
      break;
    }
    case 'order.served':
      usePos.setState({ ready: s.ready.filter((x) => x.order_id !== e.data.order_id), kitchen: s.kitchen.filter((x) => x.order_id !== e.data.order_id) });
      break;
    case 'print.status': {
      const pc = s.printCard;
      if (pc && pc.order_id === e.data.order_id) {
        usePos.setState({ printCard: { ...pc, jobs: pc.jobs.map((j) => (j.id === e.data.job_id ? { ...j, status: e.data.status, error: e.data.error } : j)) } });
      }
      break;
    }
    case 'bridge.status':
      usePos.setState({ bridgeOnline: e.data.online });
      break;
    case 'bank.received':
      usePos.setState({ bankNotice: { amount: e.data.amount, code: e.data.code, at: Date.now() } });
      ting();
      break;
    default:
      break;
  }
}

/** Mirror lên màn khách, tối đa 5 lần/giây (RT-08). */
export function sendCartMirror() {
  if (!hubConn) return;
  const t = Date.now();
  const doSend = () => {
    lastMirror = Date.now();
    const s = usePos.getState();
    if (!s.lines.length) {
      hubConn?.send({ type: 'cart.cleared', data: {} });
      return;
    }
    const tot = cartTotals(s);
    // Giá theo kênh (Grab/Shopee) + món tặng KM 0₫.
    const gifts = (tot.discount?.gift_lines ?? []).map((g) => ({ id: `gift:${g.unit_id}`, item_name: g.item_name, unit_name: `${g.unit_name} (KM tặng)`, qty: g.qty, options: [], amount: 0 }));
    const snap: CartSnapshot = {
      lines: [...cartLines(s).map((l) => ({ id: l.id, item_name: l.item_name, unit_name: l.unit_name, qty: l.qty, options: l.options, amount: (l.unit_price + l.options.reduce((a, o) => a + o.extra_price, 0)) * l.qty })), ...gifts],
      subtotal: tot.subtotal,
      discount_label: tot.discount?.label ?? null,
      discount: tot.discount?.amount ?? 0,
      points_discount: tot.points_discount,
      total: tot.total,
    };
    hubConn?.send({ type: 'cart.updated', data: snap });
  };
  if (mirrorTimer) return;
  const wait = Math.max(0, 200 - (t - lastMirror));
  mirrorTimer = setTimeout(() => {
    mirrorTimer = null;
    doSend();
  }, wait);
}

export function sendHub(e: HubEvent) {
  hubConn?.send(e);
}

// ---------------------------------------------------------------- Ca
export async function refreshShift() {
  const r = await api<{ shift: ShiftInfo | null }>('GET', '/shifts/current');
  usePos.setState({ shift: r.shift });
}

export async function initOutboxCount() {
  await countOutbox();
}
