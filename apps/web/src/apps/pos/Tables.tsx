/**
 * Tab "Bàn đang mở" + chọn bàn (pos-order.md loại 2, DESIGN 3.2; CMP-P-19 TableCard, CMP-P-20 TableGrid).
 * Mở bàn → gửi bếp (chưa thu) → thêm món → chuyển bàn / hủy món (PIN QL) → thanh toán → bàn trống.
 * Bàn mở > 90 phút hiện cảnh báo (chống sót bill).
 */
import clsx from 'clsx';
import { useEffect, useState } from 'react';
import { formatClock, formatMoney, formatVnd, LIMITS } from '@pos/shared';
import { Button, EmptyState, InfoBox, Modal, Seg, toast } from '../../design-system/components';
import { api, errorMessage } from '../../shared/api';
import { SettleModal, VoidItemsModal } from './OrderOps';
import { refreshTables } from './orders';
import { usePos, type TableRow } from './store';
import { sendCartMirror } from './sync';

/** Đồng hồ 30 giây để số phút / cảnh báo 90 phút tự cập nhật. */
function useTick(ms = 30_000) {
  const [, set] = useState(0);
  useEffect(() => {
    const t = setInterval(() => set((x) => x + 1), ms);
    return () => clearInterval(t);
  }, [ms]);
}

const minutesOf = (t: TableRow) => (t.order ? Math.max(0, Math.floor((Date.now() - Date.parse(t.order.opened_at)) / 60_000)) : 0);
const isWarn = (t: TableRow) => !!t.order && (t.order.warn || minutesOf(t) > LIMITS.TABLE_WARN_MINUTES);
const liveLines = (t: TableRow) => (t.order?.lines ?? []).filter((l) => l.status !== 'void');

function TableGrid({ onPick, only }: { onPick: (t: TableRow) => void; only?: 'free' }) {
  const data = usePos((s) => s.tables);
  const [area, setArea] = useState('all');
  useTick();
  if (!data) return <EmptyState>Đang tải sơ đồ bàn…</EmptyState>;
  if (!data.items.length) return <EmptyState>Chưa có bàn — Chủ/QL thêm bàn ở ứng dụng Quản lý.</EmptyState>;
  const items = data.items.filter((t) => (area === 'all' || t.area_id === area) && (only !== 'free' || !t.order));
  return (
    <div className="flex flex-col gap-3">
      {data.areas.length > 1 ? <Seg value={area} onChange={setArea} options={[{ value: 'all', label: 'Tất cả' }, ...data.areas.map((a) => ({ value: a.id, label: a.name }))]} /> : null}
      <div className="grid grid-cols-[repeat(auto-fill,minmax(110px,1fr))] gap-2.5">
        {items.map((t) => {
          const warn = isWarn(t);
          return (
            <button
              key={t.id}
              type="button"
              onClick={() => onPick(t)}
              className={clsx(
                'flex min-h-[80px] flex-col items-start justify-between rounded border-2 p-2.5 text-left transition-colors duration-150',
                !t.order && 'border-line bg-surface hover:border-accent',
                t.order && !warn && 'border-accent bg-accent-soft',
                warn && 'border-warn bg-warn-soft',
              )}
            >
              <span className="font-display text-lg font-bold leading-tight">{t.name}</span>
              {t.order ? (
                <>
                  <span className={clsx('text-sm font-semibold', warn ? 'text-warn' : 'text-accent')}>
                    {minutesOf(t)} phút{warn ? ' · quá 90 phút' : ''}
                  </span>
                  <span className="text-sm">{formatMoney(t.order.subtotal)}</span>
                </>
              ) : (
                <span className="text-sm text-muted">Trống{t.seats ? ` · ${t.seats} ghế` : ''}</span>
              )}
            </button>
          );
        })}
      </div>
      {!items.length ? <EmptyState>{only === 'free' ? 'Không còn bàn trống' : 'Không có bàn'}</EmptyState> : null}
    </div>
  );
}

/** Chọn bàn từ giỏ hàng: bàn trống → mở bàn mới; bàn đang có khách → thêm món vào bàn đó. */
export function TablePickModal({ onClose }: { onClose: () => void }) {
  useEffect(() => {
    void refreshTables().catch((e) => toast(errorMessage(e), 'danger'));
  }, []);
  const pick = (t: TableRow) => {
    usePos.setState({ orderType: 'table', tableSel: { table_id: t.id, name: t.name, order_id: t.order?.id ?? null, code: t.order?.code ?? null } });
    sendCartMirror();
    onClose();
  };
  return (
    <Modal title="Chọn bàn" onClose={onClose} wide>
      <div className="flex flex-col gap-3">
        <InfoBox tone="neutral">Bàn trống → mở bàn mới. Bàn đang có khách (xanh) → thêm món vào bàn đó.</InfoBox>
        <TableGrid onPick={pick} />
      </div>
    </Modal>
  );
}

function MoveModal({ table, onClose }: { table: TableRow; onClose: () => void }) {
  const [busy, setBusy] = useState(false);
  const move = async (to: TableRow) => {
    if (busy || !table.order) return;
    setBusy(true);
    try {
      await api('POST', `/orders/${table.order.id}/move`, { table_id: to.id });
      toast(`Đã chuyển Bàn ${table.name} → Bàn ${to.name}`);
      void refreshTables().catch(() => undefined);
      onClose();
    } catch (e) {
      toast(errorMessage(e), 'danger');
      void refreshTables().catch(() => undefined);
    } finally {
      setBusy(false);
    }
  };
  return (
    <Modal title={`Chuyển Bàn ${table.name} sang…`} onClose={onClose} wide>
      <TableGrid onPick={move} only="free" />
    </Modal>
  );
}

function TableDetail({ table, onClose, onAddItems }: { table: TableRow; onClose: () => void; onAddItems: () => void }) {
  const [sub, setSub] = useState<'move' | 'void' | 'pay' | null>(null);
  const o = table.order!;
  const lines = liveLines(table);
  const warn = isWarn(table);
  if (sub === 'move') return <MoveModal table={table} onClose={onClose} />;
  if (sub === 'void') return <VoidItemsModal orderId={o.id} title={`Bàn ${table.name}`} lines={lines} sent onClose={() => setSub(null)} onDone={() => setSub(null)} />;
  if (sub === 'pay') {
    return (
      <SettleModal
        target={{ kind: 'table', order_id: o.id, code: o.code, title: `Bàn ${table.name}`, lines, deposit: 0, customer_phone: null }}
        onClose={() => setSub(null)}
        onDone={onClose}
      />
    );
  }
  return (
    <Modal
      title={`Bàn ${table.name} · #${o.code}`}
      onClose={onClose}
      wide
      footer={
        <>
          <Button onClick={onAddItems}>Thêm món</Button>
          <Button onClick={() => setSub('move')}>Chuyển bàn</Button>
          <Button variant="danger" disabled={!lines.length} onClick={() => setSub('void')}>Hủy món</Button>
          <Button variant="primary" className="ml-auto" disabled={!lines.length} onClick={() => setSub('pay')}>
            Thanh toán {formatVnd(o.subtotal)}
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-3">
        <div className="text-sm text-muted">
          Mở lúc {formatClock(Date.parse(o.opened_at))} · {minutesOf(table)} phút
        </div>
        {warn ? <InfoBox tone="warn">Bàn mở quá {LIMITS.TABLE_WARN_MINUTES} phút — kiểm tra khách đã thanh toán chưa.</InfoBox> : null}
        <div className="flex flex-col">
          {lines.map((l) => (
            <div key={l.id} className="flex items-start justify-between gap-2 border-b border-line py-1.5 last:border-b-0">
              <div className="min-w-0">
                <span className="font-semibold">{l.qty}× {l.item_name}</span> <span className="text-muted">{l.unit_name}</span>
                {l.options.length || l.note ? <div className="text-sm text-muted">{[...l.options.map((x) => x.name), l.note].filter(Boolean).join(' · ')}</div> : null}
              </div>
              <span className="whitespace-nowrap">{formatMoney((l.unit_price + l.options.reduce((a, x) => a + x.extra_price, 0)) * l.qty)}</span>
            </div>
          ))}
        </div>
        {!lines.length ? <EmptyState>Bàn chưa còn món nào.</EmptyState> : null}
      </div>
    </Modal>
  );
}

export function TablesScreen({ onGoSell }: { onGoSell: () => void }) {
  const tables = usePos((s) => s.tables);
  const [openId, setOpenId] = useState<string | null>(null);
  useEffect(() => {
    void refreshTables().catch((e) => toast(errorMessage(e), 'danger'));
  }, []);
  const open = tables?.items.find((t) => t.id === openId && t.order) ?? null;
  const busy = tables?.items.filter((t) => t.order).length ?? 0;

  const toSell = (t: TableRow) => {
    const s = usePos.getState();
    usePos.setState({ orderType: 'table', tableSel: { table_id: t.id, name: t.name, order_id: t.order?.id ?? null, code: t.order?.code ?? null }, customer: null, isDineIn: false });
    sendCartMirror();
    if (s.lines.length) toast('Giỏ đang có món — các món này sẽ gửi vào bàn khi bấm Gửi bếp');
    onGoSell();
  };

  return (
    <div className="flex flex-col gap-3">
      <div className="flex items-baseline justify-between">
        <h2 className="m-0 text-lg font-bold">
          Bàn đang mở: {busy}/{tables?.items.length ?? 0}
        </h2>
        <span className="text-sm text-muted">Bấm bàn trống để mở bàn · bấm bàn có khách để xem / thêm món / thanh toán</span>
      </div>
      <TableGrid onPick={(t) => (t.order ? setOpenId(t.id) : toSell(t))} />
      {open ? <TableDetail key={open.id} table={open} onClose={() => setOpenId(null)} onAddItems={() => (setOpenId(null), toSell(open))} /> : null}
    </div>
  );
}
