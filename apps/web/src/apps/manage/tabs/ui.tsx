/** Thành phần Quản lý dùng chung: KpiCard (CMP-M-02), StockCard (CMP-M-06). */
import clsx from 'clsx';
import type { ReactNode } from 'react';
import { formatWeight } from '@pos/shared';

export function KpiCard({ label, value, sub, tone }: { label: string; value: ReactNode; sub?: ReactNode; tone?: 'ok' | 'warn' | 'bad' }) {
  return (
    <div className="col-span-3 flex flex-col gap-1 rounded border border-line bg-surface px-4 py-3.5 max-[900px]:col-span-6 max-[520px]:col-span-12">
      <div className="text-label font-semibold uppercase text-muted">{label}</div>
      <div className={clsx('font-display text-2xl font-bold', tone === 'bad' && 'text-danger', tone === 'warn' && 'text-warn', tone === 'ok' && 'text-accent')}>{value}</div>
      {sub ? <div className="text-sm text-muted">{sub}</div> : null}
    </div>
  );
}

export interface ProductRow {
  id: string;
  name: string;
  qty: number;
  low: number;
  per_con?: number | null;
  sold?: number;
  discard?: number;
  off: boolean;
}

export function StockCard({ p, children }: { p: ProductRow; children?: ReactNode }) {
  const state = p.off || p.qty <= 0 ? 'out' : p.qty <= p.low ? 'low' : 'ok';
  const pct = Math.max(0, Math.min(1, p.qty / Math.max(p.low * 3, 1)));
  return (
    <div className="col-span-3 overflow-hidden rounded border border-line bg-surface max-[900px]:col-span-6 max-[520px]:col-span-12">
      <div className={clsx('h-1', state === 'ok' && 'bg-accent', state === 'low' && 'bg-warn', state === 'out' && 'bg-danger')} />
      <div className="flex flex-col gap-2 p-3">
        <div className="flex items-baseline justify-between">
          <span className="font-semibold">{p.name}</span>
          <span className={clsx('text-xs font-semibold', state === 'ok' && 'text-accent', state === 'low' && 'text-warn', state === 'out' && 'text-danger')}>
            {p.off ? 'NGƯNG' : state === 'out' ? 'HẾT' : state === 'low' ? 'SẮP HẾT' : 'ĐỦ'}
          </span>
        </div>
        <div className="font-display text-[22px] font-bold">
          {formatWeight(p.qty)}
          {p.per_con ? <span className="ml-2 text-sm font-normal text-muted">≈ {Math.floor(Math.max(0, p.qty) / p.per_con)} con</span> : null}
        </div>
        <div className="h-2 overflow-hidden rounded-full bg-surface-2">
          <div className={clsx('h-full origin-left', state === 'ok' ? 'bg-accent' : state === 'low' ? 'bg-warn' : 'bg-danger')} style={{ transform: `scaleX(${pct})` }} />
        </div>
        <div className="text-sm text-muted">
          Ngưỡng {formatWeight(p.low)}
          {p.sold != null ? ` · Đã bán ${formatWeight(p.sold)}` : ''}
          {p.discard ? ` · Bỏ ${formatWeight(p.discard)}` : ''}
        </div>
        {children}
      </div>
    </div>
  );
}
