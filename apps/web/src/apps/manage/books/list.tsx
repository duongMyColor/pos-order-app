/** Thành phần dùng chung của Sổ sách: bộ chọn kỳ (`.bk-per2`) và danh sách sổ theo ngày (CMP-M-18 `.bk-list`). */
import clsx from 'clsx';
import type { ReactNode } from 'react';
import { formatDateTime, formatVnd } from '@pos/shared';
import { Input, Seg } from '../../../design-system/components';
import { rangeOf, today, vnDate, type Period } from './shared';
import { dowVN } from './ui';

/** Tiền có dấu: âm hiện "−". */
export const sgn = (v: number) => (!v ? formatVnd(0) : v < 0 ? `−${formatVnd(-v)}` : formatVnd(v));
export const hhmm = (at: string) => formatDateTime(Date.parse(at)).slice(11);

/** Bộ chọn kỳ gọn (`.bk-per2`): KỲ · seg · khoảng ngày. */
export function PeriodBar({ value, onChange }: { value: Period; onChange: (p: Period) => void }) {
  const r = rangeOf(value);
  return (
    <div className="flex flex-wrap items-center gap-2">
      <span className="text-label font-semibold uppercase text-muted">Kỳ</span>
      <Seg
        className="max-w-full text-[13px]"
        value={value.period}
        onChange={(period) => onChange({ ...value, period })}
        options={[
          { value: 'today', label: 'Hôm nay' },
          { value: '7d', label: '7 ngày' },
          { value: 'month', label: 'Tháng này' },
          { value: 'prev_month', label: 'Tháng trước' },
          { value: 'custom', label: 'Tùy chọn' },
        ]}
      />
      {value.period === 'custom' ? (
        <span className="inline-flex items-center gap-1.5">
          <Input type="date" className="w-auto" value={value.from} max={value.to} onChange={(e) => onChange({ ...value, from: e.target.value })} />
          →
          <Input type="date" className="w-auto" value={value.to} min={value.from} max={today()} onChange={(e) => onChange({ ...value, to: e.target.value })} />
        </span>
      ) : null}
      <span className="text-sm text-muted">
        {vnDate(r.from)}
        {r.from !== r.to ? ` – ${vnDate(r.to)}` : ''}
      </span>
    </div>
  );
}

export interface DayLine {
  id: string;
  day: string;
  at: string;
  direction: 'in' | 'out';
  amount: number;
  title: ReactNode;
  badges?: ReactNode;
  sub: string;
  deleted?: boolean;
  /** Dòng không qua quỹ (fund = none) — không cộng vào tổng ngày, như tổng của máy chủ. */
  noFund?: boolean;
  /** Ảnh chứng từ (nút xem), đặt trước số tiền. */
  photo?: ReactNode;
  actions?: ReactNode;
}

/** Danh sách dòng sổ nhóm theo ngày, mới nhất trước; ngày đã khóa có 🔒. */
export function DayGroups({ lines, locked, actions }: { lines: DayLine[]; locked?: (day: string) => boolean; actions?: boolean }) {
  if (!lines.length) return <div className="rounded border border-dashed border-line p-4 text-center text-muted">Không có dòng nào.</div>;
  const days = [...new Set(lines.map((l) => l.day))].sort().reverse();
  return (
    <div className="flex flex-col gap-2.5">
      {days.map((d) => {
        const rows = lines.filter((l) => l.day === d);
        const tin = rows.filter((l) => !l.deleted && !l.noFund && l.direction === 'in').reduce((a, l) => a + l.amount, 0);
        const tout = rows.filter((l) => !l.deleted && !l.noFund && l.direction === 'out').reduce((a, l) => a + l.amount, 0);
        return (
          <div key={d} className="rounded-[12px] border border-line">
            <div className="flex flex-wrap items-center gap-2 rounded-t-[12px] bg-surface-2 px-3 py-2">
              <b>{dowVN(d)}, {vnDate(d)}</b>
              {locked?.(d) ? <span className="text-xs text-muted" title="Ngày đã khóa sổ">🔒 đã khóa</span> : null}
              <span className="ml-auto flex gap-3 whitespace-nowrap text-[13.5px] font-bold">
                <span className="text-accent">+{formatVnd(tin)}</span>
                <span className="text-danger">−{formatVnd(tout)}</span>
              </span>
            </div>
            {rows.map((l) => (
              <div
                key={l.id}
                className={clsx(
                  'grid items-center gap-2.5 border-t border-line px-3 py-2',
                  actions ? 'grid-cols-[48px_minmax(0,1fr)_auto_auto_auto]' : 'grid-cols-[48px_minmax(0,1fr)_auto_auto]',
                  l.deleted && 'opacity-55',
                )}
              >
                <span className="text-[12.5px] text-muted">{hhmm(l.at)}</span>
                <span className="flex min-w-0 flex-wrap items-center gap-x-1.5 gap-y-0.5">
                  <span className={clsx('font-semibold', l.deleted && 'line-through')}>{l.title}</span>
                  {l.badges}
                  <small className="basis-full [overflow-wrap:anywhere] text-[12.5px] text-muted">{l.sub}</small>
                </span>
                <span>{l.photo}</span>
                <b className={clsx('whitespace-nowrap text-right', l.direction === 'in' ? 'text-accent' : 'text-danger')}>
                  {l.direction === 'in' ? '+' : '−'}
                  {formatVnd(l.amount)}
                </b>
                {actions ? <span className="flex justify-end">{l.actions}</span> : null}
              </div>
            ))}
          </div>
        );
      })}
    </div>
  );
}
