/** Bảng gọn kiểu prototype cho mục Kho (CMP-M-10 DataTable: tiêu đề 11px chữ HOA, cột số căn phải). */
import clsx from 'clsx';
import type { ReactNode, TdHTMLAttributes, ThHTMLAttributes } from 'react';
import { Input, Seg } from '../../../../design-system/components';

export function Table({ children, min = 640, className }: { children: ReactNode; min?: number; className?: string }) {
  return (
    <div className={clsx('overflow-x-auto', className)}>
      <table className="w-full border-collapse text-left" style={{ minWidth: min }}>
        {children}
      </table>
    </div>
  );
}

/** `sticky`: cột tên giữ cố định khi cuộn ngang (bảng ma trận kiểu Bảng lương). */
export function Th({ r, sticky, className, ...rest }: ThHTMLAttributes<HTMLTableCellElement> & { r?: boolean; sticky?: boolean }) {
  return (
    <th
      className={clsx('whitespace-nowrap border-b border-line px-1.5 py-2 text-label font-semibold uppercase text-muted', r && 'text-right', sticky && 'sticky left-0 z-10 bg-surface', className)}
      {...rest}
    />
  );
}

export function Td({ r, sticky, className, ...rest }: TdHTMLAttributes<HTMLTableCellElement> & { r?: boolean; sticky?: boolean }) {
  return <td className={clsx('border-b border-line px-1.5 py-2.5 align-middle', r && 'text-right', sticky && 'sticky left-0 z-10 bg-surface', className)} {...rest} />;
}

/** Dòng chú thích nhỏ dưới bảng. */
export function Foot({ children, className }: { children: ReactNode; className?: string }) {
  return <div className={clsx('text-xs text-muted', className)}>{children}</div>;
}

export const dm = (day: string) => `${day.slice(8, 10)}/${day.slice(5, 7)}`;

/** "YYYY-MM-DD" ± n ngày (lịch, không phụ thuộc múi giờ máy). */
export const addDays = (day: string, n: number) => {
  const d = new Date(`${day}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};

/** Mọi ngày từ `from` đến `to` (gồm cả 2 đầu). */
export function daysBetween(from: string, to: string): string[] {
  const out: string[] = [];
  for (let d = from; d <= to && out.length < 62; d = addDays(d, 1)) out.push(d);
  return out;
}

const WD = ['CN', 'T2', 'T3', 'T4', 'T5', 'T6', 'T7'];
/** Thứ trong tuần ngắn gọn cho tiêu đề cột ngày. */
export const weekdayShort = (day: string) => WD[new Date(`${day}T00:00:00Z`).getUTCDay()]!;

/** Kỳ xem của bảng ma trận: N ngày gần nhất hoặc 1 tháng ("YYYY-MM"). */
export type MatrixPeriod = { kind: 'days'; n: number } | { kind: 'month'; month: string };

export function periodRange(p: MatrixPeriod, today: string): { from: string; to: string } {
  if (p.kind === 'days') return { from: addDays(today, -(p.n - 1)), to: today };
  const from = `${p.month}-01`;
  const next = new Date(`${from}T00:00:00Z`);
  next.setUTCMonth(next.getUTCMonth() + 1);
  const end = addDays(next.toISOString().slice(0, 10), -1);
  return { from, to: end < today ? end : today };
}

/** Chọn kỳ: [N ngày | Tháng] + ô chọn tháng (như Bảng lương). */
export function PeriodPicker({ value, onChange, today, n = 7 }: { value: MatrixPeriod; onChange: (p: MatrixPeriod) => void; today: string; n?: number }) {
  return (
    <div className="flex flex-wrap items-center gap-2">
      <Seg
        className="flex-none"
        value={value.kind}
        onChange={(k) => onChange(k === 'days' ? { kind: 'days', n } : { kind: 'month', month: today.slice(0, 7) })}
        options={[
          { value: 'days', label: `${n} ngày` },
          { value: 'month', label: 'Tháng' },
        ]}
      />
      {value.kind === 'month' ? (
        <Input
          type="month"
          aria-label="Tháng"
          className="!min-h-[36px] !w-[150px]"
          max={today.slice(0, 7)}
          value={value.month}
          onChange={(e) => e.target.value && onChange({ kind: 'month', month: e.target.value })}
        />
      ) : null}
    </div>
  );
}

/** Tiêu đề cột ngày: "14/12" + thứ, tô đậm hôm nay. */
export function DayTh({ day, today, extra }: { day: string; today: string; extra?: ReactNode }) {
  return (
    <Th r className={clsx('!px-1 text-center', day === today && 'text-fg')}>
      <div className="flex flex-col items-center leading-tight">
        <span>{dm(day)}</span>
        <span className="text-[10px] font-normal normal-case">{day === today ? 'Hôm nay' : weekdayShort(day)}</span>
        {extra}
      </div>
    </Th>
  );
}
