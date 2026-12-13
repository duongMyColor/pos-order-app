/**
 * Màn "Bán mới": lưới món (CMP-P-02..04) + giỏ hàng (CMP-P-08..12). ui/pos-screen.md, features/pos-order.md.
 * TECH-06: thêm món chỉ làm giỏ hàng render lại — ô món bọc memo, chỉ đọc catalog.
 */
import clsx from 'clsx';
import { lazy, memo, Suspense, useEffect, useMemo, useState } from 'react';
import { formatMoney, formatVnd, formatWeight, isPeakHour, LIMITS, matchesSearch, uuidv7, type CartLine, type MenuItem, type MenuUnit } from '@pos/shared';
import { Button, Chip, InfoBox, Pill, QtyStepper, Seg, toast } from '../../design-system/components';
import { api, ApiError, errorMessage } from '../../shared/api';
import { withApproval } from './Approve';
import { ItemPicker } from './ItemPicker';
import { LoyaltyModal } from './Loyalty';
import { PaymentModal } from './Payment';
import { refreshTables } from './orders';
import { addLine, cartLines, cartTotals, clearCart, hasPerm, setQty, unitPriceFor, unitState, usePos, type DeliverySource, type OrderKind } from './store';
import { logCartCleared, sendCartMirror } from './sync';

// ---------------------------------------------------------------- Lưới món
/** Pill tồn kho góc phải ô món (CMP-P-03): xanh "Còn x kg" · vàng sắp hết · đỏ "Hết". */
const STOCK_PILL = { stock: 'bg-accent-soft text-accent', low: 'bg-warn-soft text-warn', danger: 'bg-danger-soft text-danger' } as const;

const MenuTile = memo(function MenuTile({ item, units, stationName, onPick }: { item: MenuItem; units: MenuUnit[]; stationName: string | undefined; onPick: (item: MenuItem) => void }) {
  const stock = usePos((s) => s.catalog?.stock);
  // Đơn Grab/Shopee: hiện giá kênh (delivery.md).
  const source = usePos((s) => (s.orderType === 'delivery' ? s.source : null));
  const def = units.find((u) => u.id === item.default_unit_id) ?? units[0];
  if (!def || !stock) return null;
  const st = unitState(def, item, stock);
  const prices = units.map((u) => unitPriceFor(u, source));
  const min = Math.min(...prices);
  const max = Math.max(...prices);
  // Món không trừ kho → không có pill.
  const product = st.low ?? (def.stock[0] ? stock.find((p) => p.id === def.stock[0]!.product_id) : undefined);
  const pill: { tone: keyof typeof STOCK_PILL; text: string } | null = !st.sellable
    ? { tone: 'danger', text: 'Hết' }
    : product
      ? { tone: st.low ? 'low' : 'stock', text: `Còn ${formatWeight(product.qty)}` }
      : null;
  const sub = [stationName, units.length > 1 ? 'nhiều đơn vị' : null].filter(Boolean).join(' · ');
  return (
    <button
      type="button"
      disabled={!st.sellable}
      onClick={() => onPick(item)}
      className={clsx(
        'flex min-h-[104px] flex-col items-stretch gap-1.5 rounded border border-line bg-surface p-3 text-left transition-colors duration-150 enabled:hover:border-accent enabled:active:border-accent',
        !st.sellable && 'cursor-not-allowed opacity-50',
      )}
    >
      <span className="block font-semibold leading-tight">
        {pill ? <span className={clsx('float-right ml-1 whitespace-nowrap rounded-full px-1.5 py-0.5 text-[11px] font-semibold leading-tight', STOCK_PILL[pill.tone])}>{pill.text}</span> : null}
        {item.name}
      </span>
      {sub ? <span className="text-[11px] text-muted">{sub}</span> : null}
      <span className="mt-auto font-bold text-accent">
        {formatMoney(min)}
        {max > min ? `–${formatMoney(max)}` : ''}
      </span>
    </button>
  );
});

function MenuGrid({ onPick }: { onPick: (item: MenuItem) => void }) {
  const catalog = usePos((s) => s.catalog);
  const [cat, setCat] = useState('all');
  const [q, setQ] = useState('');
  const unitsByItem = useMemo(() => {
    const m = new Map<string, MenuUnit[]>();
    for (const u of catalog?.units ?? []) m.set(u.item_id, [...(m.get(u.item_id) ?? []), u]);
    return m;
  }, [catalog?.units]);
  const stationById = useMemo(() => new Map((catalog?.stations ?? []).map((st) => [st.id, st.name])), [catalog?.stations]);
  if (!catalog) return null;
  const items = catalog.items.filter((i) => (cat === 'all' || i.category_id === cat) && matchesSearch(i.name, q));
  return (
    <section className="flex min-w-0 flex-col gap-3">
      {/* CMP-P-02: ô tìm (rộng hết hàng) ở trên, chip danh mục bên dưới. */}
      <input
        type="search"
        value={q}
        onChange={(e) => setQ(e.target.value)}
        placeholder="Tìm món (gõ không dấu: com vit)…"
        className="h-[42px] w-full rounded-btn border border-line bg-surface px-3 text-[15px]"
      />
      <div className="flex flex-wrap gap-1.5" role="group" aria-label="Danh mục">
        {[{ id: 'all', name: 'Tất cả' }, ...catalog.categories].map((c) => (
          <Chip key={c.id} active={cat === c.id} onClick={() => setCat(c.id)}>
            {c.name}
          </Chip>
        ))}
      </div>
      <div className="grid grid-cols-[repeat(auto-fill,minmax(150px,1fr))] gap-2.5 max-[900px]:grid-cols-[repeat(auto-fill,minmax(130px,1fr))]">
        {items.map((i) => (
          <MenuTile key={i.id} item={i} units={unitsByItem.get(i.id) ?? []} stationName={i.station_id ? stationById.get(i.station_id) : undefined} onPick={onPick} />
        ))}
      </div>
      {!items.length ? <div className="py-8 text-center text-muted">Không tìm thấy món</div> : null}
    </section>
  );
}

// ---------------------------------------------------------------- Giỏ hàng
const TYPE_LABEL: Record<OrderKind, string> = { quick: 'Bán nhanh', table: 'Mở bàn', preorder: 'Đặt trước', delivery: 'Giao hàng' };

/** CMP-P-09 OrderTypePills: Bán nhanh / Mở bàn / Đặt trước / Giao hàng. Cao ≥ 42px, đang chọn nền accent. */
function OrderTypePills() {
  const orderType = usePos((s) => s.orderType);
  const online = usePos((s) => s.online);
  const tableSel = usePos((s) => s.tableSel);
  const canPreorder = hasPerm('pos.preorder') === 'yes';
  const pick = (t: OrderKind) => {
    if (t === orderType) return;
    // Tích điểm / ăn tại chỗ chỉ dùng cho đơn quầy (đơn bàn / hẹn tích điểm lúc thanh toán).
    usePos.setState({ orderType: t, tableSel: t === 'table' ? usePos.getState().tableSel : null, ...(t !== 'quick' ? { customer: null, isDineIn: false } : {}) });
    sendCartMirror();
  };
  return (
    <div className="flex flex-wrap gap-1" role="group" aria-label="Loại đơn">
      {(Object.keys(TYPE_LABEL) as OrderKind[]).map((t) => (
        <button
          key={t}
          type="button"
          aria-pressed={orderType === t}
          // Đơn bàn / hẹn / Grab cần mạng (server cấp mã, in bếp). Đang thêm món cho bàn thì khóa loại đơn.
          disabled={(t !== 'quick' && !online) || (t === 'preorder' && !canPreorder) || (!!tableSel?.order_id && t !== 'table')}
          onClick={() => pick(t)}
          className={clsx(
            'min-h-[42px] whitespace-nowrap rounded-full border-[1.5px] px-3.5 text-[13.5px] font-semibold transition-colors duration-150 disabled:opacity-40',
            orderType === t ? 'border-accent bg-accent text-accent-fg' : 'border-line bg-surface hover:border-muted',
          )}
        >
          {TYPE_LABEL[t]}
        </button>
      ))}
    </div>
  );
}

const lineInputs = (lines: CartLine[]) => lines.map((l) => ({ id: l.id, item_id: l.item_id, unit_id: l.unit_id, qty: l.qty, option_ids: l.options.map((o) => o.id), note: l.note }));

function Cart({ onPay, onLoyalty, onPickTable, onPreorder, onDelivery }: { onPay: () => void; onLoyalty: () => void; onPickTable: () => void; onPreorder: () => void; onDelivery: () => void }) {
  const lines = usePos((s) => s.lines);
  const isDineIn = usePos((s) => s.isDineIn);
  const customer = usePos((s) => s.customer);
  const online = usePos((s) => s.online);
  const catalog = usePos((s) => s.catalog);
  const shift = usePos((s) => s.shift);
  const orderType = usePos((s) => s.orderType);
  const source = usePos((s) => s.source);
  const tableSel = usePos((s) => s.tableSel);
  const shown = useMemo(() => cartLines({ lines, isDineIn, customer, online, catalog, orderType, source }), [lines, isDineIn, customer, online, catalog, orderType, source]);
  const totals = useMemo(() => cartTotals({ lines, isDineIn, customer, online, catalog, orderType, source }), [lines, isDineIn, customer, online, catalog, orderType, source]);
  const [undo, setUndo] = useState<{ lines: typeof lines; customer: typeof customer; isDineIn: boolean; orderType: OrderKind; tableSel: typeof tableSel } | null>(null);
  const [busy, setBusy] = useState(false);
  const quick = orderType === 'quick';
  const peak = isPeakHour(Date.now());

  useEffect(() => {
    if (!undo) return;
    const t = setTimeout(() => setUndo(null), LIMITS.CLEAR_CART_UNDO_SECONDS * 1000);
    return () => clearTimeout(t);
  }, [undo]);

  const clearOrder = async () => {
    if (!window.confirm('Xóa toàn bộ đơn đang gõ?')) return;
    const snapshot = { lines, customer, isDineIn, orderType, tableSel };
    const desc = lines.map((l) => `${l.qty}× ${l.item_name} ${l.unit_name}`).join(', ');
    try {
      // Tự do 3 lần/ngày, từ lần 4 cần PIN quản lý (pos-order.md "Xóa đơn").
      const r = await withApproval(`Xóa đơn: ${desc} · ${formatVnd(totals.total)}`, (token) => logCartCleared(totals.total, desc, token));
      if (r === null && usePos.getState().online) return;
      clearCart();
      sendCartMirror();
      setUndo(snapshot);
    } catch (e) {
      toast(errorMessage(e), 'danger');
    }
  };

  /** Mở bàn mới / thêm món vào bàn đang mở → gửi bếp, chưa thu tiền (pos-order.md loại 2). */
  const sendTable = async () => {
    const st = usePos.getState();
    const sel = st.tableSel;
    if (!sel || !st.lines.length) return;
    setBusy(true);
    try {
      let code = sel.code ?? '';
      let orderId = sel.order_id;
      let jobs: Array<{ id: string; type: string }>;
      if (sel.order_id) {
        const r = await api<{ print_jobs: Array<{ id: string; type: string }> }>('POST', `/orders/${sel.order_id}/items`, { lines: lineInputs(st.lines) }, { idempotencyKey: uuidv7() });
        jobs = r.print_jobs;
      } else {
        const id = uuidv7();
        const r = await api<{ order: { id: string; code: string }; print_jobs: Array<{ id: string; type: string }> }>(
          'POST',
          '/orders',
          { id, created_at: new Date().toISOString(), type: 'table', table_id: sel.table_id, lines: lineInputs(st.lines), offline: false },
          { idempotencyKey: id },
        );
        code = r.order.code;
        orderId = r.order.id;
        jobs = r.print_jobs;
      }
      clearCart();
      sendCartMirror();
      if (jobs.length && orderId) usePos.setState({ printCard: { order_id: orderId, code, jobs: jobs.map((j) => ({ id: j.id, type: j.type, status: 'pending' as const })), at: Date.now() } });
      toast(`Đã gửi bếp · Bàn ${sel.name}`);
      void refreshTables().catch(() => undefined);
    } catch (e) {
      toast(errorMessage(e), 'danger');
      if (e instanceof ApiError && e.code === 'TABLE_BUSY') void refreshTables().catch(() => undefined);
    } finally {
      setBusy(false);
    }
  };

  const title = quick
    ? 'Đơn mới · Bán nhanh'
    : orderType === 'table'
      ? tableSel
        ? tableSel.order_id
          ? `Thêm món · Bàn ${tableSel.name}`
          : `Mở bàn · Bàn ${tableSel.name}`
        : 'Mở bàn'
      : orderType === 'preorder'
        ? 'Đơn mới · Đặt trước'
        : `Đơn mới · Giao hàng · ${source}`;

  return (
    <aside className="sticky top-[72px] flex max-h-[calc(100vh-100px)] flex-col rounded border border-line bg-surface max-[699px]:static max-[699px]:max-h-none">
      <div className="flex flex-col gap-2 border-b border-line px-3 py-2.5">
        <div className="flex min-h-[36px] items-center justify-between gap-2">
          <div className="font-display text-md font-bold">{title}</div>
          {orderType === 'table' && tableSel && !tableSel.order_id ? (
            <Button variant="ghost" onClick={onPickTable}>Đổi bàn</Button>
          ) : null}
          {orderType === 'table' && tableSel?.order_id ? (
            <Button variant="ghost" onClick={() => (usePos.setState({ tableSel: null }), sendCartMirror())}>Bỏ chọn bàn</Button>
          ) : null}
        </div>
        <span className="text-label font-semibold uppercase text-muted">Loại đơn</span>
        <OrderTypePills />
        {quick ? (
          <label className="flex cursor-pointer items-center gap-1.5 text-sm text-muted">
            <input type="checkbox" className="h-4 w-4 accent-[var(--accent)]" checked={isDineIn} onChange={(e) => (usePos.setState({ isDineIn: e.target.checked }), sendCartMirror())} />
            Ăn tại chỗ <span>(trả trước, tự đến quầy nhận)</span>
          </label>
        ) : null}
        {orderType === 'delivery' ? (
          <Seg
            value={source}
            onChange={(v: DeliverySource) => (usePos.setState({ source: v }), sendCartMirror())}
            options={[
              { value: 'GrabFood', label: 'GrabFood' },
              { value: 'ShopeeFood', label: 'ShopeeFood' },
            ]}
          />
        ) : null}
      </div>
      <div className="flex-1 overflow-y-auto px-3">
        {undo ? (
          <div className="my-2 flex items-center justify-between gap-2 rounded-btn bg-warn-soft px-3 py-2 text-sm text-warn">
            <span>Đã xóa đơn</span>
            <Button size="sm" onClick={() => (usePos.setState(undo), setUndo(null), sendCartMirror())}>Hoàn tác</Button>
          </div>
        ) : null}
        {!lines.length ? <div className="py-10 text-center text-muted">Chưa có món. Bấm món bên trái để thêm.</div> : null}
        {shown.map((l) => (
          <div key={l.id} className="flex items-start gap-2 border-b border-line py-2.5 last:border-b-0">
            <div className="min-w-0 flex-1">
              <div className="font-semibold leading-tight">
                {l.item_name} <span className="text-muted">{l.unit_name}</span>
              </div>
              {l.options.length || l.note ? (
                <div className="text-sm text-muted">
                  {[...l.options.map((o) => o.name + (o.extra_price ? ` +${formatMoney(o.extra_price)}` : '')), l.note].filter(Boolean).join(' · ')}
                </div>
              ) : null}
              <div className="mt-1.5 flex items-center gap-2">
                <QtyStepper value={l.qty} onChange={(v) => (setQty(l.id, v), sendCartMirror())} />
                <button type="button" aria-label="Bỏ món" onClick={() => (setQty(l.id, 0), sendCartMirror())} className="h-[34px] w-[34px] rounded-btn text-danger hover:bg-danger-soft">
                  ✕
                </button>
              </div>
            </div>
            <div className="whitespace-nowrap font-semibold">{formatMoney((l.unit_price + l.options.reduce((a, o) => a + o.extra_price, 0)) * l.qty)}</div>
          </div>
        ))}
        {/* Món tặng KM (promotions.md loại 3): 0₫, vẫn gửi bếp. Máy tự thêm, không sửa tay. */}
        {(totals.discount?.gift_lines ?? []).map((g) => (
          <div key={`gift:${g.unit_id}`} className="flex items-start gap-2 border-b border-line py-2.5 last:border-b-0">
            <div className="min-w-0 flex-1">
              <div className="font-semibold leading-tight">
                {g.item_name} <span className="text-muted">{g.unit_name}</span> <span className="text-muted">×{g.qty}</span>
              </div>
              <Pill tone="ready" className="mt-1">KM tặng</Pill>
            </div>
            <div className="whitespace-nowrap font-semibold">0</div>
          </div>
        ))}
      </div>
      <div className="flex flex-col gap-2 border-t border-line px-3 py-3">
        <div className="flex justify-between text-muted">
          <span>Tạm tính</span>
          <span>{formatMoney(totals.subtotal)}</span>
        </div>
        {totals.discount ? (
          <div className="flex justify-between text-accent">
            <span className="truncate pr-2">{totals.discount.label}</span>
            <span>-{formatMoney(totals.discount.amount)}</span>
          </div>
        ) : null}
        {totals.points_discount ? (
          <div className="flex justify-between text-accent">
            <span>Điểm ({totals.points_used} điểm)</span>
            <span>-{formatMoney(totals.points_discount)}</span>
          </div>
        ) : null}
        {quick ? (
          <button type="button" onClick={onLoyalty} className="flex min-h-[44px] items-center justify-between rounded-btn border border-dashed border-line px-3 text-left hover:bg-surface-2">
            {customer ? (
              <span>
                <b>{customer.name ?? customer.phone}</b> · {customer.available_points} điểm{customer.visits ? ` · lần ${customer.visits + 1}` : ' · khách mới'}
              </span>
            ) : (
              <span className="text-muted">Tích điểm? Nhập SĐT khách</span>
            )}
            {customer ? (
              <span
                role="button"
                tabIndex={0}
                className="text-muted"
                onClick={(e) => (e.stopPropagation(), usePos.setState({ customer: null }), sendCartMirror())}
              >
                Bỏ
              </span>
            ) : (
              <span>›</span>
            )}
          </button>
        ) : null}
        <div className="flex items-baseline justify-between font-display text-[20px] font-bold">
          <span>Tổng</span>
          <span>{formatVnd(totals.total)}</span>
        </div>
        {quick && customer && !online ? <InfoBox tone="warn">Mất mạng: vẫn cộng điểm sau, nhưng chưa đổi điểm được.</InfoBox> : null}
        {quick && !shift && online ? <InfoBox tone="warn">Chưa mở ca — mở ca ở tab "Ca của tôi" để thu tiền.</InfoBox> : null}
        {orderType === 'table' ? <InfoBox tone="neutral">Gửi bếp, chưa thu tiền. KM / tích điểm áp khi thanh toán bàn.</InfoBox> : null}
        {/* DESIGN 3.6 giờ cao điểm: không mở bàn trả sau, để đơn Grab/Shopee lại nhập khi vãn (nhắc, không chặn). */}
        {peak && orderType === 'table' && !tableSel?.order_id ? <InfoBox tone="warn">Giờ cao điểm: không mở bàn trả sau — ưu tiên bán trả trước.</InfoBox> : null}
        {peak && orderType === 'delivery' ? <InfoBox tone="warn">Giờ cao điểm: để đơn Grab/Shopee lại, nhập khi vãn khách.</InfoBox> : null}
        {!quick && !online ? <InfoBox tone="warn">Mất mạng: chỉ bán tại quầy.</InfoBox> : null}
        {/* CMP-P-12: hàng nút cuối chia đôi — [Xóa đơn] (viền, chữ đỏ) · [hành động chính] (primary). */}
        <div className="grid grid-cols-2 gap-2">
          <Button variant="danger" size="lg" disabled={!lines.length} onClick={clearOrder}>
            Xóa đơn
          </Button>
          {quick ? (
            <Button variant="primary" size="lg" disabled={!lines.length || (!shift && online)} onClick={onPay}>
              Thanh toán
            </Button>
          ) : null}
          {orderType === 'table' ? (
            tableSel ? (
              <Button variant="primary" size="lg" disabled={!lines.length || !online || busy} onClick={sendTable}>
                {busy ? 'Đang gửi…' : `Gửi bếp · Bàn ${tableSel.name}`}
              </Button>
            ) : (
              <Button variant="primary" size="lg" disabled={!online} onClick={onPickTable}>
                Chọn bàn
              </Button>
            )
          ) : null}
          {orderType === 'preorder' ? (
            <Button variant="primary" size="lg" disabled={!lines.length || !online} onClick={onPreorder}>
              Tạo đơn hẹn
            </Button>
          ) : null}
          {orderType === 'delivery' ? (
            <Button variant="primary" size="lg" disabled={!lines.length || !online} onClick={onDelivery}>
              Tạo đơn {source}
            </Button>
          ) : null}
        </div>
      </div>
    </aside>
  );
}

// Form đơn hẹn / Grab-Shopee / chọn bàn: ít dùng → tải sau (PERF-04).
const PreorderFormModal = lazy(() => import('./OrderForms').then((m) => ({ default: m.PreorderFormModal })));
const DeliveryFormModal = lazy(() => import('./OrderForms').then((m) => ({ default: m.DeliveryFormModal })));
const TablePickModal = lazy(() => import('./Tables').then((m) => ({ default: m.TablePickModal })));

// ---------------------------------------------------------------- Màn bán
export function SellScreen({ sidebar }: { sidebar: React.ReactNode }) {
  const catalog = usePos((s) => s.catalog);
  const [picking, setPicking] = useState<MenuItem | null>(null);
  const [paying, setPaying] = useState(false);
  const [loyalty, setLoyalty] = useState(false);
  const [form, setForm] = useState<'table' | 'preorder' | 'delivery' | null>(null);

  const onPick = (item: MenuItem) => {
    const units = catalog?.units.filter((u) => u.item_id === item.id) ?? [];
    // Món 1 đơn vị, không tùy chọn → thêm luôn (ui/pos-screen.md "Khi bấm món").
    if (units.length === 1 && !item.option_group_ids.length) {
      const u = units[0]!;
      addLine({ item_id: item.id, unit_id: u.id, item_name: item.name, unit_name: u.name, qty: 1, unit_price: u.price, options: [], note: '' });
      sendCartMirror();
      return;
    }
    setPicking(item);
  };

  return (
    <div className="grid grid-cols-[minmax(0,1fr)_auto_360px] items-start gap-4 max-[900px]:grid-cols-[minmax(0,1fr)_300px] max-[699px]:grid-cols-1">
      <MenuGrid onPick={onPick} />
      <div className="max-[900px]:col-span-2 max-[900px]:row-start-1 max-[699px]:col-span-1">{sidebar}</div>
      <Cart
        onPay={() => setPaying(true)}
        onLoyalty={() => setLoyalty(true)}
        onPickTable={() => setForm('table')}
        onPreorder={() => setForm('preorder')}
        onDelivery={() => setForm('delivery')}
      />
      {picking ? <ItemPicker item={picking} onClose={() => setPicking(null)} /> : null}
      {paying ? <PaymentModal onClose={() => setPaying(false)} /> : null}
      {loyalty ? <LoyaltyModal onClose={() => setLoyalty(false)} /> : null}
      {form ? (
        <Suspense fallback={null}>
          {form === 'table' ? <TablePickModal onClose={() => setForm(null)} /> : null}
          {form === 'preorder' ? <PreorderFormModal onClose={() => setForm(null)} /> : null}
          {form === 'delivery' ? <DeliveryFormModal onClose={() => setForm(null)} /> : null}
        </Suspense>
      ) : null}
    </div>
  );
}
