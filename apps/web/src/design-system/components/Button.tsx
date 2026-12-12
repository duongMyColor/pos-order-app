/** CMP-B-01 Button — default · primary · ghost · danger · block · sm (36px, chỉ Quản lý). Cao ≥ 44px trên POS (LAY-04). */
import clsx from 'clsx';
import type { ButtonHTMLAttributes } from 'react';

const variants = {
  default: 'bg-surface text-fg border border-line hover:bg-surface-2',
  primary: 'bg-accent text-accent-fg border border-accent hover:opacity-90',
  ghost: 'bg-transparent text-fg border border-transparent hover:bg-surface-2',
  danger: 'bg-surface text-danger border border-line hover:bg-danger-soft',
} as const;

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: keyof typeof variants;
  size?: 'md' | 'sm' | 'lg';
  block?: boolean;
}

export function Button({ variant = 'default', size = 'md', block, className, type = 'button', ...rest }: ButtonProps) {
  return (
    <button
      type={type}
      className={clsx(
        'inline-flex items-center justify-center gap-2 rounded-btn font-semibold transition-colors duration-150 disabled:cursor-not-allowed disabled:opacity-50 active:scale-[.98]',
        variants[variant],
        size === 'sm' && 'h-9 px-3 text-sm',
        size === 'md' && 'min-h-[44px] px-4',
        size === 'lg' && 'min-h-[52px] px-5 text-md',
        block && 'w-full',
        className,
      )}
      {...rest}
    />
  );
}
