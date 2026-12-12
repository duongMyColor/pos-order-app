/**
 * Màn hình khách — ui/customer-display.md, design-system/12. Chỉ NGHE sự kiện (SEC-05), không đăng nhập PIN.
 * Mirror (đang gõ đơn) · QR thanh toán · Cảm ơn (5s; khách mới QR Zalo 60s) · Bảng gọi số.
 */
import clsx from 'clsx';
import { lazy, Suspense, useEffect, useRef, useState } from 'react';
import { formatClock, formatMoney, formatVnd, type CartSnapshot, type HubEvent, type OrderPaidData, type StoreInfo } from '@pos/shared';
import { api, getAuth, onAuthEvents, setAuth } from '../../shared/api';
import { getMeta, setMeta, wipeDevice } from '../../shared/db';
// QR tải sau để giữ JS ban đầu dưới ngân sách PERF-04.
const LazyQr = lazy(() => import('../../shared/qr').then((m) => ({ default: m.QrCode })));
function QrCode({ text, size }: { text: string; size: number }) {
  return (
    <Suspense fallback={<div style={{ width: size, height: size }} />}>
      <LazyQr text={text} size={size} />
    </Suspense>
  );
}
import { PairScreen, type PairResult } from '../../shared/screens';
import { connectHub } from '../../shared/socket';
import { ting } from '../../shared/sound';

interface QueueItem {
  order_id: string;
  queue_no: number;
}
/** Đơn hẹn sẵn sàng (preorder.md "Trên bảng số"): "Đơn hẹn 16:00 — Chị Lan · Sẵn sàng lấy!". */
interface PreorderReady {
  order_id: string;
  name: string;
  pickup_at: string;
}
type Mode = { kind: 'board' } | { kind: 'mirror'; cart: CartSnapshot } | { kind: 'qr'; qr: string; amount: number; cart: CartSnapshot | null } | { kind: 'thanks'; data: OrderPaidData };

export function App() {
  const [boot, setBoot] = useState<'loading' | 'pair' | 'ready'>('loading');
  const [store, setStore] = useState<StoreInfo | null>(null);
  const [mode, setMode] = useState<Mode>({ kind: 'board' });
  const [preparing, setPreparing] = useState<QueueItem[]>([]);
  const [ready, setReady] = useState<QueueItem[]>([]);
  const [readyPre, setReadyPre] = useState<PreorderReady[]>([]);
  const [pulse, setPulse] = useState<string | null>(null);
  const [online, setOnline] = useState(false);
  const lastCart = useRef<CartSnapshot | null>(null);
  const thanksTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    (async () => {
      const dev = await getMeta<{ token: string }>('display', 'device');
      if (!dev) return setBoot('pair');
      setAuth({ device: dev.token });
      setBoot('ready');
    })();
    onAuthEvents({ revoked: () => void wipeDevice('display').then(() => location.reload()) });
  }, []);

  const loadState = async () => {
    const r = await api<{ store: StoreInfo; queue: { preparing: QueueItem[]; ready: QueueItem[]; preorders_ready?: PreorderReady[] } }>('GET', '/bootstrap');
    setStore(r.store);
    setPreparing(r.queue.preparing);
    setReady(r.queue.ready);
    setReadyPre(r.queue.preorders_ready ?? []);
    void setMeta('display', 'store', r.store);
  };

  useEffect(() => {
    if (boot !== 'ready') return;
    void getMeta<StoreInfo>('display', 'store').then((s) => s && setStore(s));
    void loadState().catch(() => undefined);
    const hub = connectHub(() => (getAuth().device ? { token: getAuth().device! } : null));
    const offStatus = hub.onStatus((o) => {
      setOnline(o);
      // RT-06: nối lại thì gọi API lấy trạng thái mới nhất.
      if (o) void loadState().catch(() => undefined);
    });
    const off = hub.on((e: HubEvent) => {
      switch (e.type) {
        case 'cart.updated':
          lastCart.current = e.data;
          setMode((m) => (m.kind === 'thanks' ? m : { kind: 'mirror', cart: e.data }));
          break;
        case 'cart.cleared':
          lastCart.current = null;
          setMode((m) => (m.kind === 'thanks' ? m : { kind: 'board' }));
          break;
        case 'payment.qr_shown':
          setMode({ kind: 'qr', qr: e.data.qr, amount: e.data.amount, cart: lastCart.current });
          break;
        case 'order.paid': {
          lastCart.current = null;
          // Khách lấy đơn hẹn = thanh toán phần còn lại → bỏ khỏi "Gọi khách lấy".
          setReadyPre((r) => r.filter((x) => x.order_id !== e.data.order_id));
          if (e.data.queue_no != null) setPreparing((p) => [...p.filter((x) => x.order_id !== e.data.order_id), { order_id: e.data.order_id, queue_no: e.data.queue_no! }]);
          setMode({ kind: 'thanks', data: e.data });
          if (thanksTimer.current) clearTimeout(thanksTimer.current);
          // Cảm ơn 5s; khách mới hiện QR Zalo OA to 60s.
          thanksTimer.current = setTimeout(() => setMode({ kind: 'board' }), e.data.customer?.is_new ? 60_000 : 5_000);
          break;
        }
        case 'order.ready':
          if (e.data.preorder) {
            const pre = e.data.preorder;
            setReadyPre((r) => [...r.filter((x) => x.order_id !== e.data.order_id), { order_id: e.data.order_id, name: pre.name, pickup_at: pre.pickup_at }]);
            setPulse(e.data.order_id);
            ting();
            break;
          }
          if (e.data.queue_no == null) break;
          setPreparing((p) => p.filter((x) => x.order_id !== e.data.order_id));
          setReady((r) => [...r.filter((x) => x.order_id !== e.data.order_id), { order_id: e.data.order_id, queue_no: e.data.queue_no! }]);
          setPulse(e.data.order_id);
          ting();
          break;
        case 'order.served':
        case 'order.voided':
          setReadyPre((r) => r.filter((x) => x.order_id !== e.data.order_id));
          setPreparing((p) => p.filter((x) => x.order_id !== e.data.order_id));
          setReady((r) => r.filter((x) => x.order_id !== e.data.order_id));
          break;
        default:
          break;
      }
    });
    return () => {
      off();
      offStatus();
      hub.close();
    };
  }, [boot]);

  const onPaired = async (r: PairResult) => {
    await setMeta('display', 'device', { token: r.token });
    setAuth({ device: r.token });
    setBoot('ready');
  };

  if (boot === 'loading') return null;
  if (boot === 'pair') return <PairScreen title="Ghép màn hình khách" defaultName="Màn hình khách" onPaired={onPaired} />;

  return (
    <div className="relative flex min-h-screen flex-col bg-bg">
      {/* CMP-C-09: chấm trạng thái nhỏ khi mất kết nối */}
      {!online ? <span className="absolute right-3 top-3 h-3 w-3 rounded-full bg-danger" title="Mất kết nối" /> : null}
      <header className="flex items-center justify-center gap-3 py-5">
        <span className="flex h-[52px] w-[52px] items-center justify-center rounded-lg bg-accent font-display text-2xl font-bold text-accent-fg">Q</span>
        <h1 className="m-0 font-display text-[26px] font-bold">{store?.name ?? 'Quán Quay'}</h1>
      </header>
      <main className="flex flex-1 flex-col items-center px-6 pb-6">
        {mode.kind === 'mirror' ? <Mirror cart={mode.cart} store={store} /> : null}
        {mode.kind === 'qr' ? (
          <div className="flex w-full max-w-[520px] flex-col items-center gap-4">
            <div className="text-lg text-muted">Quét mã để chuyển khoản</div>
            <QrCode text={mode.qr} size={260} />
            <div className="font-display text-4xl font-bold text-accent">{formatVnd(mode.amount)}</div>
            <div className="text-muted">Mã QR đã có sẵn số tiền và nội dung — vui lòng không sửa.</div>
          </div>
        ) : null}
        {mode.kind === 'thanks' ? <Thanks data={mode.data} store={store} /> : null}
        {mode.kind === 'board' ? <QueueBoard preparing={preparing} ready={ready} readyPre={readyPre} pulse={pulse} store={store} /> : null}
      </main>
    </div>
  );
}

function Mirror({ cart, store }: { cart: CartSnapshot; store: StoreInfo | null }) {
  return (
    <div className="flex w-full max-w-[520px] flex-col gap-2">
      {cart.lines.map((l) => (
        <div key={l.id} className="flex items-baseline gap-3 py-1">
          <span className="w-8 text-lg font-bold text-accent">{l.qty}×</span>
          <span className="flex-1 text-lg">
            {l.item_name} {l.unit_name}
            {l.options.length ? <span className="block text-md text-muted">{l.options.map((o) => o.name).join(', ')}</span> : null}
          </span>
          <span className="font-display text-lg">{formatMoney(l.amount)}</span>
        </div>
      ))}
      <div className="mt-2 flex flex-col gap-1 border-t-2 border-fg pt-3">
        {cart.discount ? (
          <div className="flex justify-between text-md text-muted">
            <span>{cart.discount_label}</span>
            <span>-{formatMoney(cart.discount)}</span>
          </div>
        ) : null}
        {cart.points_discount ? (
          <div className="flex justify-between text-md text-muted">
            <span>Dùng 100 điểm</span>
            <span>-{formatMoney(cart.points_discount)}</span>
          </div>
        ) : null}
        <div className="flex items-baseline justify-between">
          <span className="text-xl font-semibold">Thanh toán</span>
          <span className="font-display text-4xl font-bold text-accent">{formatVnd(cart.total)}</span>
        </div>
      </div>
      {store?.zalo_oa_url ? (
        <div className="mt-4 flex items-center justify-center gap-4">
          <QrCode text={store.zalo_oa_url} size={120} />
          <div className="text-sm text-muted">Quét nhận ưu đãi thành viên</div>
        </div>
      ) : null}
    </div>
  );
}

function Thanks({ data, store }: { data: OrderPaidData; store: StoreInfo | null }) {
  const c = data.customer;
  return (
    <div className="flex flex-col items-center gap-3 text-center">
      {c?.is_new ? (
        <>
          <h2 className="m-0 text-4xl font-bold text-accent">Chào mừng thành viên mới!</h2>
          <div className="font-display text-3xl font-bold">+{c.points_earned} điểm</div>
          <div className="text-lg text-muted">Tích đủ 100 điểm = giảm 10.000₫!</div>
          {store?.zalo_oa_url ? <QrCode text={store.zalo_oa_url} size={260} /> : null}
          <div className="text-lg">Quét nhận ưu đãi thành viên!</div>
        </>
      ) : c ? (
        <>
          <h2 className="m-0 text-4xl font-bold text-accent">Cảm ơn {c.name ?? 'quý khách'}!</h2>
          <div className="font-display text-3xl font-bold">+{c.points_earned} điểm</div>
          <div className="text-lg text-muted">
            Tổng: {c.points_after} điểm · Lần thứ {c.visits}
          </div>
        </>
      ) : (
        <h2 className="m-0 text-4xl font-bold text-accent">Cảm ơn quý khách!</h2>
      )}
      {data.queue_no != null ? (
        <div className="mt-2">
          <div className="text-lg text-muted">Số thứ tự</div>
          <div className="font-display text-[96px] font-bold leading-none">{data.queue_no}</div>
        </div>
      ) : null}
    </div>
  );
}

function QueueBoard({ preparing, ready, readyPre, pulse, store }: { preparing: QueueItem[]; ready: QueueItem[]; readyPre: PreorderReady[]; pulse: string | null; store: StoreInfo | null }) {
  const col = (title: string, items: QueueItem[], tone: 'warn' | 'accent') => (
    <section className={clsx('flex flex-1 flex-col gap-3 rounded-lg border border-line bg-surface p-4', tone === 'accent' ? 'bg-gradient-to-b from-accent-soft to-surface' : 'bg-gradient-to-b from-warn-soft to-surface')}>
      <div className="flex items-baseline justify-between">
        <h2 className={clsx('m-0 text-[22px] font-bold', tone === 'accent' ? 'text-accent' : 'text-warn')}>{title}</h2>
        <span className="font-display text-5xl font-bold">{items.length}</span>
      </div>
      <div className="flex flex-wrap gap-3">
        {items.map((i) => (
          <div
            key={i.order_id}
            className={clsx(
              'flex h-[72px] min-w-[110px] items-center justify-center rounded border border-line border-l-4 bg-surface font-display text-3xl font-bold',
              tone === 'accent' ? 'border-l-accent' : 'border-l-warn',
              pulse === i.order_id && 'qb-pulse border-[3px] border-accent',
            )}
          >
            {i.queue_no}
          </div>
        ))}
      </div>
    </section>
  );
  return (
    <div className="flex w-full flex-1 flex-col gap-4">
      {readyPre.length ? (
        <section className="flex flex-col gap-3 rounded-lg border border-line bg-gradient-to-b from-info-soft to-surface p-4">
          <h2 className="m-0 text-[22px] font-bold uppercase text-info">Gọi khách lấy</h2>
          <div className="flex flex-wrap gap-3">
            {[...readyPre]
              .sort((a, b) => Date.parse(a.pickup_at) - Date.parse(b.pickup_at))
              .map((p) => (
                <div
                  key={p.order_id}
                  className={clsx('flex min-w-[220px] flex-col rounded border border-line border-l-4 border-l-info bg-surface px-4 py-2', pulse === p.order_id && 'qb-pulse border-[3px] border-info')}
                >
                  <span className="font-display text-2xl font-bold">
                    Đơn hẹn {p.pickup_at ? formatClock(Date.parse(p.pickup_at)) : ''} — {p.name || 'Quý khách'}
                  </span>
                  <span className="text-lg font-semibold text-info">Sẵn sàng lấy!</span>
                </div>
              ))}
          </div>
        </section>
      ) : null}
      {!preparing.length && !ready.length && !readyPre.length ? (
        <div className="flex flex-1 flex-col items-center justify-center gap-3 text-center">
          <h2 className="m-0 text-4xl font-bold text-accent">Chào mừng quý khách!</h2>
          <div className="text-lg text-muted">Vịt quay · Gà quay · Heo quay</div>
        </div>
      ) : !preparing.length && !ready.length ? null : (
        <div className="flex flex-1 gap-4 max-[520px]:flex-col">
          {col('Đang chuẩn bị', [...preparing].sort((a, b) => a.queue_no - b.queue_no), 'warn')}
          {col('Mời nhận món', [...ready].sort((a, b) => a.queue_no - b.queue_no), 'accent')}
        </div>
      )}
      {store?.zalo_oa_url ? (
        <div className="flex items-center justify-center gap-4">
          <QrCode text={store.zalo_oa_url} size={120} />
          <div className="text-sm text-muted">Quét QR Zalo OA nhận ưu đãi thành viên</div>
        </div>
      ) : null}
    </div>
  );
}
