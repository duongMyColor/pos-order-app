/** Ô nhập dùng chung cho các tab Cài đặt / NV / KM / Khách (Quản lý). */
import clsx from 'clsx';
import type { ReactNode, SelectHTMLAttributes } from 'react';
import { formatMoney } from '@pos/shared';
import { Input } from '../../../design-system/components';

export function Select({ className, children, ...rest }: SelectHTMLAttributes<HTMLSelectElement>) {
  return (
    <select className={clsx('min-h-[42px] w-full rounded-btn border border-line bg-surface px-3 text-md text-fg', className)} {...rest}>
      {children}
    </select>
  );
}

/** Ô tiền: hiện "330.000", trả số đồng (null khi để trống). */
export function MoneyInput({ value, onChange, placeholder, autoFocus }: { value: number | null; onChange: (v: number | null) => void; placeholder?: string; autoFocus?: boolean }) {
  return (
    <Input
      num
      inputMode="numeric"
      autoFocus={autoFocus}
      placeholder={placeholder}
      value={value == null ? '' : formatMoney(value)}
      onChange={(e) => {
        const d = e.target.value.replace(/\D/g, '');
        onChange(d ? Math.min(Number(d), 10_000_000_000) : null);
      }}
    />
  );
}

/** Ô số nguyên (không định dạng). */
export function IntInput({ value, onChange, placeholder, max }: { value: number | null; onChange: (v: number | null) => void; placeholder?: string; max?: number }) {
  return (
    <Input
      num
      inputMode="numeric"
      placeholder={placeholder}
      value={value == null ? '' : String(value)}
      onChange={(e) => {
        const d = e.target.value.replace(/\D/g, '');
        onChange(d ? Math.min(Number(d), max ?? Number.MAX_SAFE_INTEGER) : null);
      }}
    />
  );
}

/** Ô phần trăm (1 chữ số thập phân) ↔ phần nghìn (API-03). */
export function PermilleInput({ value, onChange }: { value: number | null; onChange: (v: number | null) => void }) {
  return (
    <div className="flex items-center gap-2">
      <Input
        num
        inputMode="decimal"
        defaultValue={value == null ? '' : String(value / 10).replace('.', ',')}
        onChange={(e) => {
          const raw = e.target.value.replace(',', '.').replace(/[^\d.]/g, '');
          const n = Number(raw);
          onChange(raw === '' || Number.isNaN(n) ? null : Math.min(1000, Math.round(n * 10)));
        }}
      />
      <span className="text-muted">%</span>
    </div>
  );
}

export function Section({ title, action, children }: { title: ReactNode; action?: ReactNode; children: ReactNode }) {
  return (
    <section className="flex flex-col gap-2">
      <div className="flex items-center justify-between gap-2">
        <div className="text-label font-semibold uppercase text-muted">{title}</div>
        {action}
      </div>
      {children}
    </section>
  );
}

export function Card({ children, className }: { children: ReactNode; className?: string }) {
  return <div className={clsx('rounded border border-line bg-surface p-3', className)}>{children}</div>;
}

/** Nút chọn nhiều dạng chip nhỏ (thứ, kênh...). */
export function ToggleChips<T extends string | number>({ value, options, onChange }: { value: T[]; options: Array<{ value: T; label: string }>; onChange: (v: T[]) => void }) {
  return (
    <div className="flex flex-wrap gap-1.5">
      {options.map((o) => {
        const on = value.includes(o.value);
        return (
          <button
            key={String(o.value)}
            type="button"
            aria-pressed={on}
            onClick={() => onChange(on ? value.filter((x) => x !== o.value) : [...value, o.value])}
            className={clsx('h-9 rounded-full border px-3 text-sm font-semibold', on ? 'border-accent bg-accent text-accent-fg' : 'border-line bg-surface text-fg')}
          >
            {o.label}
          </button>
        );
      })}
    </div>
  );
}
