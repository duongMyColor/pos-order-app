/** Bảng gọn cho các thẻ Cài đặt (CMP-M-10 DataTable: tiêu đề 11px chữ HOA, cột số căn phải). */
import clsx from 'clsx';
import type { ReactNode, TdHTMLAttributes, ThHTMLAttributes } from 'react';

export function Tbl({ children, minWidth = 560 }: { children: ReactNode; minWidth?: number }) {
  return (
    <div className="overflow-x-auto">
      <table className="w-full border-collapse text-left" style={{ minWidth }}>
        {children}
      </table>
    </div>
  );
}

export function Th({ className, r, ...rest }: ThHTMLAttributes<HTMLTableCellElement> & { r?: boolean }) {
  return <th className={clsx('border-b border-line px-1.5 py-2 text-label font-semibold uppercase text-muted', r && 'text-right', className)} {...rest} />;
}

export function Td({ className, r, ...rest }: TdHTMLAttributes<HTMLTableCellElement> & { r?: boolean }) {
  return <td className={clsx('border-b border-line px-1.5 py-2 align-middle', r && 'text-right tabular-nums', className)} {...rest} />;
}

/** Thẻ số nhỏ căn giữa (CMP-M-11 StatCard). */
export function StatCard({ value, label }: { value: ReactNode; label: ReactNode }) {
  return (
    <div className="rounded border border-line bg-surface p-3 text-center">
      <div className="font-display text-[22px] font-bold text-accent">{value}</div>
      <div className="mt-0.5 text-xs text-muted">{label}</div>
    </div>
  );
}
