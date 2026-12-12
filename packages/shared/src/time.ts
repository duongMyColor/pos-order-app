import { BUSINESS_UTC_OFFSET_MS, PEAK_HOURS } from './constants';

/** Ngày kinh doanh `YYYY-MM-DD` theo giờ VN (ARC-07, API-03). */
export function businessDate(ms: number): string {
  return new Date(ms + BUSINESS_UTC_OFFSET_MS).toISOString().slice(0, 10);
}

/** Giờ (0–23) theo giờ VN. */
export function businessHour(ms: number): number {
  return new Date(ms + BUSINESS_UTC_OFFSET_MS).getUTCHours();
}

/** Mốc 0:00 giờ VN của ngày kinh doanh, trả về Unix ms UTC. */
export function startOfBusinessDay(date: string): number {
  return Date.parse(`${date}T00:00:00.000Z`) - BUSINESS_UTC_OFFSET_MS;
}

export function isPeakHour(ms: number): boolean {
  const h = businessHour(ms);
  return PEAK_HOURS.some(([from, to]) => h >= from && h < to);
}

/** "14:30" theo giờ VN. */
export function formatClock(ms: number): string {
  const d = new Date(ms + BUSINESS_UTC_OFFSET_MS);
  return `${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}`;
}

/** "11/12/2026 14:30" theo giờ VN. */
export function formatDateTime(ms: number): string {
  const d = new Date(ms + BUSINESS_UTC_OFFSET_MS);
  return `${pad(d.getUTCDate())}/${pad(d.getUTCMonth() + 1)}/${d.getUTCFullYear()} ${formatClock(ms)}`;
}

function pad(n: number): string {
  return n < 10 ? `0${n}` : String(n);
}
