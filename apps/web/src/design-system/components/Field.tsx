/** CMP-B-07 Field, CMP-B-08 QtyStepper, CMP-B-09 Switch, CMP-B-12 EmptyState, CMP-B-15 InfoBox. */
import clsx from 'clsx';
import { forwardRef, type InputHTMLAttributes, type ReactNode } from 'react';

export const Input = forwardRef<HTMLInputElement, InputHTMLAttributes<HTMLInputElement> & { num?: boolean }>(function Input({ className, num, ...rest }, ref) {
  return (
    <input
      ref={ref}
      className={clsx('min-h-[42px] w-full rounded-btn border border-line bg-surface px-3 text-md text-fg placeholder:text-muted', num && 'text-right', className)}
      {...rest}
    />
  );
});

export function Field({ label, children, hint }: { label: string; children: ReactNode; hint?: ReactNode }) {
  return (
    <label className="flex flex-col gap-1.5">
      <span className="text-label font-semibold uppercase text-muted">{label}</span>
      {children}
      {hint ? <span className="text-xs text-muted">{hint}</span> : null}
    </label>
  );
}

export function QtyStepper({ value, onChange, min = 1 }: { value: number; onChange: (v: number) => void; min?: number }) {
  const btn = 'h-10 w-10 rounded-btn bg-surface-2 text-lg font-bold disabled:opacity-50';
  return (
    <div className="inline-flex items-center gap-2">
      <button type="button" aria-label="Bớt" className={btn} disabled={value <= min} onClick={() => onChange(value - 1)}>−</button>
      <span className="min-w-[24px] text-center font-semibold">{value}</span>
      <button type="button" aria-label="Thêm" className={btn} onClick={() => onChange(value + 1)}>+</button>
    </div>
  );
}

export function Switch({ checked, onChange, label }: { checked: boolean; onChange: (v: boolean) => void; label: string }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      onClick={() => onChange(!checked)}
      className={clsx('relative h-[22px] w-10 rounded-full transition-colors duration-150', checked ? 'bg-accent' : 'bg-line')}
    >
      <span className={clsx('absolute left-0.5 top-0.5 h-[18px] w-[18px] rounded-full bg-white transition-transform duration-150', checked && 'translate-x-[18px]')} />
    </button>
  );
}

export function EmptyState({ children }: { children: ReactNode }) {
  return <div className="py-8 text-center text-muted">{children}</div>;
}

export function InfoBox({ tone = 'neutral', children }: { tone?: 'neutral' | 'info' | 'warn' | 'danger'; children: ReactNode }) {
  return (
    <div
      className={clsx(
        'rounded-btn px-3 py-2 text-sm',
        tone === 'neutral' && 'bg-surface-2',
        tone === 'info' && 'bg-info-soft text-info',
        tone === 'warn' && 'bg-warn-soft text-warn',
        tone === 'danger' && 'bg-danger-soft text-danger',
      )}
    >
      {children}
    </div>
  );
}
