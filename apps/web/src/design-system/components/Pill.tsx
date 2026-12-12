/** CMP-B-05 Pill — trạng thái theo CLR-03. Luôn có chữ (CLR-05). */
import clsx from 'clsx';
import type { ReactNode } from 'react';

const tones = {
  new: 'bg-info-soft text-info',
  cooking: 'bg-warn-soft text-warn',
  ready: 'bg-accent-soft text-accent',
  served: 'bg-surface-2 text-muted',
  danger: 'bg-danger-soft text-danger',
  low: 'bg-warn-soft text-warn',
  stock: 'bg-surface-2 text-muted',
} as const;

export function Pill({ tone, children, className }: { tone: keyof typeof tones; children: ReactNode; className?: string }) {
  return (
    <span className={clsx('inline-flex items-center rounded-full px-2 py-0.5 text-xs font-semibold leading-tight', tones[tone], className)}>
      {children}
    </span>
  );
}

/** CMP-B-06 CountBadge */
export function CountBadge({ n }: { n: number }) {
  if (n <= 0) return null;
  return <span className="ml-1 inline-flex h-[18px] min-w-[18px] items-center justify-center rounded-full bg-danger px-1 text-[11px] font-bold text-white">{n}</span>;
}
