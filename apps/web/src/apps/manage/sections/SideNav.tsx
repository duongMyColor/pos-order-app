import clsx from 'clsx';
import type { ReactNode } from 'react';

interface SideNavItem<T extends string> {
  value: T;
  label: string;
  icon?: string;
}

export function SideNav<T extends string>({ value, onChange, items, children }: {
  value: T;
  onChange: (v: T) => void;
  items: SideNavItem<T>[];
  children: ReactNode;
}) {
  return (
    <div className="flex gap-3.5 max-[760px]:flex-col">
      <nav className="flex w-[172px] shrink-0 flex-col gap-0.5 max-[760px]:w-full max-[760px]:flex-row max-[760px]:gap-1 max-[760px]:overflow-x-auto max-[760px]:pb-1">
        {items.map((item) => (
          <button
            key={item.value}
            type="button"
            role="tab"
            aria-selected={value === item.value}
            onClick={() => onChange(item.value)}
            className={clsx(
              'rounded-[8px] px-3 py-2 text-left text-[14px] font-medium transition-colors max-[760px]:whitespace-nowrap max-[760px]:text-center',
              value === item.value
                ? 'bg-accent text-accent-fg'
                : 'text-muted hover:bg-surface-2 hover:text-fg',
            )}
          >
            {item.icon ? <span className="mr-1.5">{item.icon}</span> : null}
            {item.label}
          </button>
        ))}
      </nav>
      <div className="min-w-0 flex-1">{children}</div>
    </div>
  );
}
