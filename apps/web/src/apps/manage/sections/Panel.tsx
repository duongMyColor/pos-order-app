import { Suspense, type ReactNode } from 'react';
import { EmptyState } from '../../../design-system/components';
import { Why } from './Why';

export const loading = <EmptyState>Đang tải…</EmptyState>;

export function Panel({ title, note, action, why, children }: { title: ReactNode; note?: ReactNode; action?: ReactNode; why?: [ReactNode, ReactNode]; children: ReactNode }) {
  return (
    <section className="flex min-w-0 flex-col gap-3 rounded border border-line bg-surface p-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex min-w-0 flex-[1_1_260px] flex-col gap-0.5">
          <h3 className="m-0 font-display text-md font-bold">{title}</h3>
          {why ? <Why what={why[0]} example={why[1]} /> : null}
          {note ? <span className="text-sm text-muted">{note}</span> : null}
        </div>
        {action}
      </div>
      <Suspense fallback={loading}>{children}</Suspense>
    </section>
  );
}
