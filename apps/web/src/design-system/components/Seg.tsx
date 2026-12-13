/** CMP-B-03 SegmentedControl + CMP-B-04 Chip + CMP-B-02 Tabs. */
import clsx from 'clsx';
import type { ReactNode } from 'react';
import { CountBadge } from './Pill';

export function Seg<T extends string>({ value, options, onChange, className }: { value: T; options: Array<{ value: T; label: ReactNode }>; onChange: (v: T) => void; className?: string }) {
  return (
    <div className={clsx('flex gap-1 overflow-x-auto rounded-btn bg-surface-2 p-1', className)} role="group">
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          aria-pressed={o.value === value}
          onClick={() => onChange(o.value)}
          className={clsx(
            'min-h-[34px] flex-1 whitespace-nowrap rounded-sm px-3 font-semibold transition-colors duration-150',
            o.value === value ? 'bg-surface text-fg shadow' : 'text-muted hover:text-fg',
          )}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

export function Chip({ active, children, onClick }: { active: boolean; children: ReactNode; onClick: () => void }) {
  return (
    <button
      type="button"
      aria-pressed={active}
      onClick={onClick}
      className={clsx('inline-flex min-h-[36px] flex-none items-center whitespace-nowrap rounded-full border px-3 py-1.5 font-medium transition-colors duration-150', active ? 'border-fg bg-fg text-bg' : 'border-line bg-surface text-fg hover:border-muted')}
    >
      {children}
    </button>
  );
}

export function Tabs<T extends string>({ value, tabs, onChange }: { value: T; tabs: Array<{ value: T; label: string; count?: number }>; onChange: (v: T) => void }) {
  return (
    <div className="flex gap-1 overflow-x-auto rounded-btn bg-surface-2 p-1" role="tablist">
      {tabs.map((t) => (
        <button
          key={t.value}
          type="button"
          role="tab"
          aria-selected={t.value === value}
          onClick={() => onChange(t.value)}
          className={clsx('flex min-h-[38px] items-center whitespace-nowrap rounded-sm px-3 font-semibold', t.value === value ? 'bg-surface shadow' : 'text-muted')}
        >
          {t.label}
          {t.count ? <CountBadge n={t.count} /> : null}
        </button>
      ))}
    </div>
  );
}
