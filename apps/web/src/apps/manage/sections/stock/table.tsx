/** Bảng gọn kiểu prototype cho mục Kho (CMP-M-10 DataTable: tiêu đề 11px chữ HOA, cột số căn phải). */
import clsx from 'clsx';
import type { ReactNode, TdHTMLAttributes, ThHTMLAttributes } from 'react';

export function Table({ children, min = 640, className }: { children: ReactNode; min?: number; className?: string }) {
  return (
    <div className={clsx('overflow-x-auto', className)}>
      <table className="w-full border-collapse text-left" style={{ minWidth: min }}>
        {children}
      </table>
    </div>
  );
}

export function Th({ r, className, ...rest }: ThHTMLAttributes<HTMLTableCellElement> & { r?: boolean }) {
  return <th className={clsx('whitespace-nowrap border-b border-line px-1.5 py-2 text-label font-semibold uppercase text-muted', r && 'text-right', className)} {...rest} />;
}

export function Td({ r, className, ...rest }: TdHTMLAttributes<HTMLTableCellElement> & { r?: boolean }) {
  return <td className={clsx('border-b border-line px-1.5 py-2.5 align-middle', r && 'text-right', className)} {...rest} />;
}

/** Dòng chú thích nhỏ dưới bảng. */
export function Foot({ children, className }: { children: ReactNode; className?: string }) {
  return <div className={clsx('text-xs text-muted', className)}>{children}</div>;
}

export const dm = (day: string) => `${day.slice(8, 10)}/${day.slice(5, 7)}`;
