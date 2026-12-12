/**
 * CMP-P-16 ReadySidebar (Bếp: Đang làm → Xong → Đã giao, pos-order.md "Bếp") và CMP-P-15 PrintCard.
 */
import clsx from 'clsx';
import { useEffect, useState } from 'react';
import { CountBadge, Button, toast } from '../../design-system/components';
import { api, errorMessage } from '../../shared/api';
import { ting } from '../../shared/sound';
import { withApproval } from './Approve';
import { usePos, type ReadyOrder } from './store';
import { sendHub } from './sync';

export function ReadySidebar() {
  const kitchen = usePos((s) => s.kitchen);
  const ready = usePos((s) => s.ready);
  const online = usePos((s) => s.online);
  const [open, setOpen] = useState(true);
  if (!kitchen.length && !ready.length) return null;

  const mark = async (o: ReadyOrder, to: 'ready' | 'served') => {
    try {
      if (online) await api('POST', `/orders/${o.order_id}/${to}`);
      else sendHub({ type: to === 'ready' ? 'order.ready' : 'order.served', data: { order_id: o.order_id, queue_no: o.queue_no } });
      usePos.setState((s) =>
        to === 'ready'
          ? { kitchen: s.kitchen.filter((x) => x.order_id !== o.order_id), ready: [...s.ready, o] }
          : { ready: s.ready.filter((x) => x.order_id !== o.order_id) },
      );
      if (to === 'ready') ting();
    } catch (e) {
      toast(errorMessage(e), 'danger');
    }
  };

  if (!open) {
    return (
      <button type="button" onClick={() => setOpen(true)} className="sticky top-[72px] flex w-12 flex-col items-center gap-2 rounded border border-line bg-surface py-2 max-[900px]:w-full max-[900px]:flex-row max-[900px]:px-2" aria-label="Mở danh sách chặt xong">
        <CountBadge n={ready.length} />
        {ready.map((o) => (
          <span key={o.order_id} className="flex h-8 w-8 items-center justify-center rounded-btn bg-accent-soft font-display font-bold text-accent">{o.queue_no ?? (o.label ? o.label.slice(0, 1) : '·')}</span>
        ))}
      </button>
    );
  }
  const row = (o: ReadyOrder, to: 'ready' | 'served') => (
    <div key={o.order_id} className="flex flex-col gap-1 border-b border-line py-2 last:border-b-0 max-[900px]:min-w-[200px] max-[900px]:border-b-0 max-[900px]:border-r max-[900px]:pr-2">
      <div className="flex items-center justify-between">
        <span className={clsx('font-display font-bold', o.label ? 'text-md' : 'text-lg', to === 'served' && 'text-accent')}>{o.queue_no != null ? `Số ${o.queue_no}` : o.label ?? `#${o.code}`}</span>
        <Button size="sm" variant={to === 'served' ? 'primary' : 'default'} onClick={() => mark(o, to)}>
          {to === 'ready' ? 'Xong' : o.label ? 'Đã giao shipper' : 'Đã giao'}
        </Button>
      </div>
      <div className="line-clamp-2 text-sm text-muted">{o.summary}</div>
    </div>
  );
  return (
    <aside className="sticky top-[72px] flex w-[220px] flex-col rounded border border-line bg-surface px-3 py-2 max-[900px]:static max-[900px]:w-full">
      <div className="flex items-center justify-between">
        <span className="text-label font-semibold uppercase text-muted">Bếp</span>
        <button type="button" className="h-8 px-2 text-muted max-[900px]:hidden" onClick={() => setOpen(false)} aria-label="Thu gọn">
          ‹
        </button>
      </div>
      <div className="max-h-[calc(100vh-160px)] overflow-y-auto max-[900px]:flex max-[900px]:max-h-none max-[900px]:gap-2 max-[900px]:overflow-x-auto">
        {ready.length ? <div className="mt-1 text-sm font-semibold text-accent max-[900px]:hidden">Chặt xong ({ready.length})</div> : null}
        {ready.map((o) => row(o, 'served'))}
        {kitchen.length ? <div className="mt-2 text-sm font-semibold text-warn max-[900px]:hidden">Đang làm ({kitchen.length})</div> : null}
        {kitchen.map((o) => row(o, 'ready'))}
      </div>
    </aside>
  );
}

export function PrintCard() {
  const card = usePos((s) => s.printCard);
  const bridgeOnline = usePos((s) => s.bridgeOnline);
  useEffect(() => {
    if (!card) return;
    const allDone = card.jobs.every((j) => j.status === 'done');
    const hasError = card.jobs.some((j) => j.status === 'error');
    if (hasError) return;
    const t = setTimeout(() => usePos.setState({ printCard: null }), allDone ? 5000 : 30000);
    return () => clearTimeout(t);
  }, [card]);
  if (!card) return null;
  const error = card.jobs.find((j) => j.status === 'error');
  const done = card.jobs.filter((j) => j.status === 'done').length;
  const reprint = async () => {
    try {
      const r = await withApproval(`In lại HĐ #${card.code}`, (token) => api<{ print_job: { id: string } }>('POST', `/orders/${card.order_id}/reprint`, { reason: error ? 'In lỗi, in lại' : 'In lại' }, { approverToken: token }));
      if (r) usePos.setState({ printCard: { ...card, jobs: [{ id: r.print_job.id, type: 'receipt', status: 'pending' }], at: Date.now() } });
    } catch (e) {
      toast(errorMessage(e), 'danger');
    }
  };
  return (
    <div className={clsx('fixed right-4 top-[72px] z-30 w-[300px] rounded-lg border p-3 shadow', error ? 'border-danger bg-danger-soft' : 'border-line bg-surface')}>
      <div className="flex items-center justify-between">
        <b>{error ? 'In lỗi' : done === card.jobs.length ? 'Đã in xong' : 'Đang in…'}</b>
        <button type="button" className="h-8 w-8 text-muted" onClick={() => usePos.setState({ printCard: null })} aria-label="Đóng">
          ×
        </button>
      </div>
      <div className="text-sm text-muted">
        HĐ #{card.code} · {done}/{card.jobs.length} phiếu
      </div>
      <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-surface-2">
        <div className="h-full origin-left bg-accent transition-transform duration-200" style={{ transform: `scaleX(${card.jobs.length ? done / card.jobs.length : 0})` }} />
      </div>
      {!bridgeOnline ? <div className="mt-2 text-sm font-semibold text-warn">Máy in chưa sẵn sàng — lệnh in đang chờ.</div> : null}
      {error ? <div className="mt-1 text-sm text-danger">{error.error ?? 'Không in được'}</div> : null}
      <div className="mt-2 flex gap-2">
        <Button size="sm" variant={error ? 'primary' : 'default'} onClick={reprint}>
          {error ? 'Thử lại' : 'In lại'}
        </Button>
      </div>
    </div>
  );
}
