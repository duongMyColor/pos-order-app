/**
 * Gian lận (features/fraud-detection.md, ui/management-panel.md "Gian lận") — chỉ Chủ (report.fraud).
 * Dashboard 24 tình huống, cảnh báo tự động, việc chủ cần làm, trend 7 ngày, mua thử bí mật. API EP-55.
 */
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import clsx from 'clsx';
import { useState } from 'react';
import { businessDate, formatClock, formatDateTime, formatMoney, formatPermille, formatVnd, formatWeight } from '@pos/shared';
import { Button, EmptyState, Field, InfoBox, Input, Modal, Pill, Seg, toast } from '../../../design-system/components';
import { api, errorMessage } from '../../../shared/api';

type Level = 'ok' | 'info' | 'warn' | 'bad';
interface Situation {
  no: string;
  group: string;
  title: string;
  status: 'active' | 'prevention' | 'not_available';
  level: Level;
  count: number;
  summary: string;
  detect: string;
  prevent: string;
  rows: Array<Record<string, unknown>>;
}
interface FraudResp {
  period: { from: string; to: string };
  groups: Record<string, string>;
  summary: { bad: number; warn: number; ok: number; prevention: number; not_available: number };
  situations: Situation[];
  alerts: Array<{ level: 'bad' | 'warn'; title: string; count: number; ref: string }>;
  notices: Record<string, Array<Record<string, unknown>>>;
  trends: { days: string[]; cash_by_staff: Array<{ staff: string; values: number[] }>; shrink_by_day: Array<number | null>; discards_by_day: number[] };
  tasks: Array<{ kind: string; title: string; detail: string; at: string | null }>;
}

const LEVEL_PILL: Record<Level, { tone: 'ready' | 'low' | 'danger' | 'stock'; text: string }> = {
  ok: { tone: 'ready', text: 'OK' },
  info: { tone: 'stock', text: 'Xem' },
  warn: { tone: 'low', text: 'Cần xem' },
  bad: { tone: 'danger', text: 'Có vấn đề' },
};
const COL_LABEL: Record<string, string> = {
  day: 'Ngày', at: 'Lúc', staff: 'Người', approver: 'Người duyệt', order_code: 'HĐ', amount: 'Số tiền', reason: 'Lý do', product: 'Mặt hàng',
  variance_g: 'Lệch (g)', pct: '%', in_g: 'Nhập (g)', note: 'Ghi chú', shift: 'Ca', cashier: 'NV order', expected: 'Phải có', counted: 'Đếm được',
  staff_counted: 'NV đếm', diff: 'Lệch', item: 'Mặt hàng', missing: 'Thiếu', supplier: 'Nơi mua', con: 'Con', issue: 'Vấn đề', grams: 'Gram',
  unit_price: 'Đơn giá', avg_price: 'Giá bình quân', category: 'Danh mục', description: 'Nội dung', status: 'Trạng thái', avg: 'Bình quân',
  phone: 'SĐT', name: 'Tên', times: 'Lần', points: 'Điểm', count: 'Số lần', days: 'Ngày liên tiếp', hand_over: 'Nộp chủ', self_approved: 'Tự duyệt',
  qr_share_now: '% QR kỳ này', qr_share_before: '% QR 28 ngày trước', system: 'Sổ', actual: 'Thực tế', type: 'Loại', qr_code: 'Mã QR', pair: 'Cặp NV',
};
const MONEY_KEYS = new Set(['amount', 'expected', 'counted', 'staff_counted', 'diff', 'unit_price', 'avg_price', 'avg', 'hand_over']);
const PCT_KEYS = new Set(['pct', 'qr_share_now', 'qr_share_before']);
const GRAM_KEYS = new Set(['variance_g', 'in_g', 'grams']);
const HIDE_KEYS = new Set(['photo', 'flag', 'data']);

function cell(k: string, v: unknown): string {
  if (v == null || v === '') return '—';
  if (typeof v === 'boolean') return v ? 'Có' : '';
  if (k === 'at' && typeof v === 'string') return formatDateTime(Date.parse(v));
  if (k === 'day' && typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v)) return `${v.slice(8, 10)}/${v.slice(5, 7)}`;
  if (typeof v === 'number') {
    if (MONEY_KEYS.has(k)) return formatMoney(v);
    if (PCT_KEYS.has(k)) return formatPermille(v);
    if (GRAM_KEYS.has(k)) return formatWeight(v);
    return String(v);
  }
  if (typeof v === 'object') return JSON.stringify(v);
  return String(v);
}

function RowsTable({ rows }: { rows: Array<Record<string, unknown>> }) {
  if (!rows.length) return <EmptyState>Không có dòng nào</EmptyState>;
  const cols = [...new Set(rows.flatMap((r) => Object.keys(r)))].filter((k) => !HIDE_KEYS.has(k));
  return (
    <div className="overflow-x-auto rounded border border-line">
      <table className="w-full min-w-[520px] text-sm">
        <thead className="bg-surface-2 text-left text-muted">
          <tr>{cols.map((c) => <th key={c} className="whitespace-nowrap p-2">{COL_LABEL[c] ?? c}</th>)}</tr>
        </thead>
        <tbody className="divide-y divide-line">
          {rows.map((r, i) => (
            <tr key={i}>{cols.map((c) => <td key={c} className={clsx('p-2', typeof r[c] === 'number' && 'text-right')}>{cell(c, r[c])}</td>)}</tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** Cột nhỏ vẽ bằng div (không dùng thư viện biểu đồ — ngân sách JS Quản lý). */
function MiniBars({ values, days, fmt, danger }: { values: Array<number | null>; days: string[]; fmt: (v: number) => string; danger?: (v: number) => boolean }) {
  const max = Math.max(1, ...values.map((v) => Math.abs(v ?? 0)));
  return (
    <div className="flex h-28 items-end gap-1.5">
      {values.map((v, i) => (
        <div key={days[i]} className="flex flex-1 flex-col items-center justify-end gap-1" title={v == null ? 'Chưa có' : fmt(v)}>
          <span className="text-[10px] text-muted">{v == null ? '—' : fmt(v)}</span>
          <div className={clsx('w-full rounded-t', v != null && danger?.(v) ? 'bg-danger' : 'bg-accent')} style={{ height: `${v == null ? 0 : Math.max(2, (Math.abs(v) / max) * 72)}px` }} />
          <span className="text-[10px] text-muted">{days[i]?.slice(8, 10)}</span>
        </div>
      ))}
    </div>
  );
}

export default function Fraud() {
  const [period, setPeriod] = useState<'today' | '7d' | 'month'>('7d');
  const [open, setOpen] = useState<Situation | null>(null);
  const [mystery, setMystery] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const q = useQuery({ queryKey: ['fraud', period], queryFn: () => api<FraudResp>('GET', `/reports/fraud?period=${period}`), refetchInterval: 60_000 });
  const d = q.data;
  const NOTICE_LABEL: Record<string, string> = {
    cash_drawer_open: 'Mở ngăn két không bán hàng',
    reprints: 'In lại hóa đơn',
    multi_reprint: 'HĐ in lại nhiều lần',
    staff_pairs: '2 NV cùng liên quan nhiều lần hủy',
    mix_payments: 'Thanh toán mix (tiền mặt + QR) theo NV',
    pin_resets: 'Đổi / đặt lại PIN',
    stock_edits: 'Sửa / hủy phiếu kho',
    raw_cash: 'Mua thịt sống bằng tiền mặt',
    cash_streaks: 'NV thiếu két nhiều ca liên tiếp',
    high_void_days: 'Ngày có tỷ lệ hủy > 5%',
  };
  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center gap-2">
        <Seg value={period} onChange={setPeriod} options={[{ value: 'today', label: 'Hôm nay' }, { value: '7d', label: '7 ngày' }, { value: 'month', label: 'Tháng này' }]} className="flex-1" />
        <Button onClick={() => setMystery(true)}>Mua thử bí mật</Button>
      </div>
      {q.isLoading ? <EmptyState>Đang quét dữ liệu…</EmptyState> : null}
      {q.error ? <EmptyState>{errorMessage(q.error)}</EmptyState> : null}
      {d ? (
        <>
          <div className="flex flex-wrap gap-2 text-sm">
            <Pill tone="danger">{d.summary.bad} có vấn đề</Pill>
            <Pill tone="low">{d.summary.warn} cần xem</Pill>
            <Pill tone="ready">{d.summary.ok} ổn</Pill>
            <Pill tone="stock">{d.summary.prevention} phòng bằng quy trình</Pill>
            <Pill tone="stock">{d.summary.not_available} mở rộng sau</Pill>
          </div>

          <section className="flex flex-col gap-2">
            <div className="text-label font-semibold uppercase text-muted">Cảnh báo tự động</div>
            {!d.alerts.length ? <InfoBox tone="info">Không có cảnh báo trong kỳ.</InfoBox> : null}
            {d.alerts.map((a) => (
              <button
                key={a.title}
                type="button"
                onClick={() => setOpen(d.situations.find((x) => x.no === a.ref) ?? null)}
                className={clsx('flex items-center gap-2 rounded-btn border px-3 py-2 text-left text-sm', a.level === 'bad' ? 'border-danger bg-danger-soft' : 'border-warn bg-warn-soft')}
              >
                <span>{a.level === 'bad' ? '🔴' : '🟡'}</span>
                <b className="flex-1">{a.title}</b>
                <span>{a.count}</span>
              </button>
            ))}
          </section>

          {d.tasks.length ? (
            <section className="flex flex-col gap-2">
              <div className="text-label font-semibold uppercase text-muted">Việc chủ cần làm</div>
              <div className="flex flex-col divide-y divide-line rounded border border-line bg-surface">
                {d.tasks.slice(0, 30).map((t, i) => (
                  <div key={i} className="flex items-center gap-2 px-3 py-2 text-sm">
                    <div className="min-w-0 flex-1">
                      <b>{t.title}</b>
                      <div className="text-muted">{t.detail}</div>
                    </div>
                    {t.kind === 'mystery' ? <Button size="sm" onClick={() => setMystery(true)}>Làm ngay</Button> : null}
                  </div>
                ))}
              </div>
            </section>
          ) : null}

          {Object.entries(d.groups).map(([g, title]) => (
            <section key={g} className="flex flex-col gap-2">
              <div className="text-label font-semibold uppercase text-muted">{g}. {title}</div>
              <div className="grid grid-cols-[repeat(auto-fill,minmax(260px,1fr))] gap-2">
                {d.situations
                  .filter((x) => x.group === g)
                  .map((x) => (
                    <button
                      key={x.no}
                      type="button"
                      onClick={() => setOpen(x)}
                      className={clsx(
                        'flex flex-col gap-1 rounded border bg-surface p-3 text-left hover:bg-surface-2',
                        x.status === 'active' && x.level === 'bad' ? 'border-danger' : x.status === 'active' && x.level === 'warn' ? 'border-warn' : 'border-line',
                      )}
                    >
                      <div className="flex items-start gap-2">
                        <span className="font-semibold text-muted">#{x.no}</span>
                        <span className="flex-1 font-semibold">{x.title}</span>
                        {x.status === 'active' ? (
                          <Pill tone={LEVEL_PILL[x.level].tone}>{LEVEL_PILL[x.level].text}{x.count ? ` · ${x.count}` : ''}</Pill>
                        ) : (
                          <Pill tone="stock">{x.status === 'prevention' ? 'Phòng ngừa' : 'Mở rộng sau'}</Pill>
                        )}
                      </div>
                      <div className="text-sm text-muted">{x.summary}</div>
                    </button>
                  ))}
              </div>
            </section>
          ))}

          <section className="grid grid-cols-1 gap-3 md:grid-cols-2">
            <div className="rounded border border-line bg-surface p-3">
              <div className="mb-2 text-label font-semibold uppercase text-muted">Hao hụt kho theo ngày (7 ngày)</div>
              <MiniBars values={d.trends.shrink_by_day} days={d.trends.days} fmt={formatPermille} danger={(v) => v > 100} />
            </div>
            <div className="rounded border border-line bg-surface p-3">
              <div className="mb-2 text-label font-semibold uppercase text-muted">Báo hỏng theo ngày (7 ngày)</div>
              <MiniBars values={d.trends.discards_by_day} days={d.trends.days} fmt={(v) => String(v)} danger={(v) => v > 2} />
            </div>
            <div className="rounded border border-line bg-surface p-3 md:col-span-2">
              <div className="mb-2 text-label font-semibold uppercase text-muted">Lệch két theo NV (7 ngày)</div>
              {!d.trends.cash_by_staff.length ? <EmptyState>Chưa có ca nào</EmptyState> : null}
              <div className="overflow-x-auto">
                <table className="w-full min-w-[480px] text-sm">
                  <thead className="text-muted">
                    <tr>
                      <th className="p-1 text-left">NV</th>
                      {d.trends.days.map((x) => <th key={x} className="p-1 text-right">{x.slice(8, 10)}/{x.slice(5, 7)}</th>)}
                    </tr>
                  </thead>
                  <tbody>
                    {d.trends.cash_by_staff.map((r) => (
                      <tr key={r.staff}>
                        <td className="p-1">{r.staff}</td>
                        {r.values.map((v, i) => <td key={i} className={clsx('p-1 text-right', v < 0 && 'text-danger', v > 0 && 'text-warn')}>{v ? formatMoney(v) : '·'}</td>)}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </section>

          <section className="flex flex-col gap-2">
            <div className="text-label font-semibold uppercase text-muted">Nhật ký đáng ngờ</div>
            <div className="flex flex-wrap gap-2">
              {Object.entries(d.notices).map(([k, rows]) => (
                <Button key={k} size="sm" disabled={!rows.length} onClick={() => setNotice(k)}>
                  {NOTICE_LABEL[k] ?? k} · {rows.length}
                </Button>
              ))}
            </div>
          </section>
        </>
      ) : null}
      {open ? (
        <Modal wide title={`#${open.no} ${open.title}`} onClose={() => setOpen(null)}>
          <div className="flex flex-col gap-3">
            <div className="text-sm">{open.summary}</div>
            <InfoBox tone="neutral">
              <div><b>Phát hiện:</b> {open.detect}</div>
              <div><b>Phòng:</b> {open.prevent}</div>
            </InfoBox>
            {open.status === 'active' ? <RowsTable rows={open.rows} /> : <InfoBox tone="info">{open.status === 'prevention' ? 'Tình huống này phòng bằng quy trình / phân quyền — không có dữ liệu để máy quét.' : 'Mở rộng sau — chưa có dữ liệu để phát hiện.'}</InfoBox>}
          </div>
        </Modal>
      ) : null}
      {notice && d ? (
        <Modal wide title={NOTICE_LABEL[notice] ?? notice} onClose={() => setNotice(null)}>
          <RowsTable rows={d.notices[notice] ?? []} />
        </Modal>
      ) : null}
      {mystery ? <Mystery onClose={() => setMystery(false)} /> : null}
    </div>
  );
}

interface MysteryResp {
  status: 'ok' | 'not_found';
  message: string;
  matches: Array<{ code: string; total: number; status: string; method: string | null; at: string; staff: string | null }>;
  nearby: Array<{ code: string; total: number; status: string; at: string; staff: string | null }>;
}

export function Mystery({ onClose }: { onClose: () => void }) {
  const [date, setDate] = useState(businessDate(Date.now()));
  const [time, setTime] = useState('');
  const [amount, setAmount] = useState('');
  const amt = Number(amount.replace(/\D/g, '')) || 0;
  const m = useMutation({
    mutationFn: () => api<MysteryResp>('GET', `/reports/fraud/mystery?date=${date}&time=${encodeURIComponent(time)}&amount=${amt}`),
    onError: (e) => toast(errorMessage(e), 'danger'),
  });
  return (
    <Modal wide title="Mua thử bí mật" onClose={onClose} footer={<Button variant="primary" block disabled={!time || !amt || m.isPending} onClick={() => m.mutate()}>Tìm đơn khớp (±10 phút)</Button>}>
      <div className="flex flex-col gap-3">
        <div className="grid grid-cols-3 gap-2">
          <Field label="Ngày"><Input type="date" value={date} onChange={(e) => setDate(e.target.value)} /></Field>
          <Field label="Giờ mua"><Input type="time" value={time} onChange={(e) => setTime(e.target.value)} /></Field>
          <Field label="Số tiền đã trả"><Input num inputMode="numeric" value={amount ? amt.toLocaleString('vi-VN') : ''} onChange={(e) => setAmount(e.target.value)} /></Field>
        </div>
        {m.data ? (
          <>
            <InfoBox tone={m.data.status === 'ok' ? 'info' : 'danger'}>{m.data.message}</InfoBox>
            {m.data.matches.map((x) => (
              <div key={x.code} className="text-sm">✓ HĐ #{x.code} · {formatVnd(x.total)} · {formatDateTime(Date.parse(x.at))} · {x.staff ?? ''}</div>
            ))}
            {m.data.nearby.length ? (
              <>
                <div className="text-label font-semibold uppercase text-muted">Đơn gần giờ đó</div>
                <RowsTable rows={m.data.nearby.map((x) => ({ order_code: x.code, amount: x.total, status: x.status, at: x.at, staff: x.staff }))} />
              </>
            ) : null}
          </>
        ) : null}
      </div>
    </Modal>
  );
}

interface OwnerChecksResp {
  app_orders: Array<{ id: string; code: string; source: string | null; app_code: string | null; total: number; created_at: string; business_date: string }>;
  mystery: Array<{ id: string; day: string; time: string; amount: number; note: string | null; order_code: string | null; cashier: string | null }>;
  mystery_total: number;
  mystery_found: number;
}

/**
 * "📋 Đối chiếu của chủ" (management-panel.md › Tiền & Két mục 4; prototype ownerTasksHTML) — khung gạch đứt:
 * - So N đơn Grab/Shopee với app: từng đơn [✓ Có trên app] [✕ Không có] + [Đã so hết, tất cả đều có]. "Không có" → thẻ Khẩn cấp ở Tổng quan.
 * - Mua thử bí mật: giờ · số tiền · mua gì, ai mua → [Tìm đơn khớp] (±10 phút). Kết quả lưu server, hiện 5 lần gần nhất.
 */
export function OwnerChecks() {
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ['owner-checks'], queryFn: () => api<OwnerChecksResp>('GET', '/owner-checks'), refetchInterval: 60_000 });
  const refresh = () => {
    void qc.invalidateQueries({ queryKey: ['owner-checks'] });
    void qc.invalidateQueries({ queryKey: ['fraud'] });
  };
  const one = useMutation({
    mutationFn: ({ id, result }: { id: string; result: 'ok' | 'missing' }) => api('POST', `/owner-checks/app-orders/${id}`, { result }),
    onSuccess: (_r, v) => {
      if (v.result === 'missing') toast('Đã chuyển lên mục Khẩn cấp ở Tổng quan');
      refresh();
    },
    onError: (e) => toast(errorMessage(e), 'danger'),
  });
  const all = useMutation({
    mutationFn: (ids: string[]) => api('POST', '/owner-checks/app-orders-all-ok', { ids }),
    onSuccess: refresh,
    onError: (e) => toast(errorMessage(e), 'danger'),
  });
  const today = businessDate(Date.now());
  const orders = q.data?.app_orders ?? [];
  const box = 'flex flex-col gap-1.5 rounded-[10px] border border-dashed border-info p-3';
  const it = 'flex flex-wrap items-center justify-between gap-2 border-t border-line pt-1.5 text-[13px]';
  return (
    <div className="flex flex-col gap-2.5">
      {orders.length ? (
        <div className={box}>
          <b>So {orders.length} đơn Grab/Shopee với app</b>
          <span className="text-[12.5px] text-muted">Mở app Grab Merchant / Shopee Partner, tìm từng đơn theo giờ và số tiền.</span>
          <div className="flex flex-col gap-1">
            {orders.map((o) => (
              <div key={o.id} className={it}>
                <span>
                  #{o.code} · {o.source ?? 'App'}
                  {o.app_code ? ` (${o.app_code})` : ''} · {formatVnd(o.total)} · lúc {o.business_date === today ? '' : 'hôm qua '}
                  {formatClock(Date.parse(o.created_at))}
                </span>
                <span className="flex gap-1.5">
                  <Button size="sm" disabled={one.isPending} onClick={() => one.mutate({ id: o.id, result: 'ok' })}>
                    ✓ Có trên app
                  </Button>
                  <Button size="sm" variant="danger" disabled={one.isPending} onClick={() => one.mutate({ id: o.id, result: 'missing' })}>
                    ✕ Không có
                  </Button>
                </span>
              </div>
            ))}
          </div>
          <Button size="sm" block disabled={all.isPending} onClick={() => all.mutate(orders.map((o) => o.id))}>
            Đã so hết, tất cả đều có
          </Button>
        </div>
      ) : null}
      <MysteryInline data={q.data} onDone={refresh} />
    </div>
  );
}

/** Mua thử bí mật — khung gạch đứt trong "📋 Đối chiếu của chủ". Lưu server (EP-55d) kèm "Mua gì, ai mua". */
function MysteryInline({ data, onDone }: { data: OwnerChecksResp | undefined; onDone: () => void }) {
  const [time, setTime] = useState(() => {
    const d = new Date();
    return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
  });
  const [amount, setAmount] = useState('');
  const [note, setNote] = useState('');
  const amt = Number(amount.replace(/\D/g, '')) || 0;
  const m = useMutation({
    mutationFn: () => api<{ status: 'ok' | 'not_found'; order_code: string | null }>('POST', '/owner-checks/mystery', { time, amount: amt, note: note.trim() || undefined }),
    onSuccess: (r) => {
      toast(r.status === 'ok' ? `Tìm thấy đơn #${r.order_code}, không sao` : 'Không có đơn khớp: đã chuyển lên mục Khẩn cấp', r.status === 'ok' ? undefined : 'danger');
      setAmount('');
      setNote('');
      onDone();
    },
    onError: (e) => toast(errorMessage(e), 'danger'),
  });
  const log = data?.mystery ?? [];
  return (
    <div className="flex flex-col gap-1.5 rounded-[10px] border border-dashed border-info p-3">
      <b>Mua thử bí mật</b>
      <span className="text-[12.5px] text-muted">
        Nhờ người quen mua, ghi lại giờ và số tiền rồi gõ vào đây. Máy tìm đơn khớp trong ±10 phút. Nên làm 1–2 lần mỗi tháng.
        {data?.mystery_total ? ` Đã mua thử ${data.mystery_total} lần, ${data.mystery_found} lần có đơn.` : ''}
      </span>
      <div className="flex flex-wrap items-end gap-2">
        <div className="min-w-[140px] flex-1">
          <Field label="Giờ mua"><Input type="time" value={time} onChange={(e) => setTime(e.target.value)} /></Field>
        </div>
        <div className="min-w-[140px] flex-1">
          <Field label="Số tiền đã trả"><Input inputMode="numeric" placeholder="VD 330000" value={amount ? amt.toLocaleString('vi-VN') : ''} onChange={(e) => setAmount(e.target.value)} /></Field>
        </div>
        <div className="min-w-[140px] flex-1">
          <Field label="Mua gì, ai mua"><Input placeholder="VD nửa con vịt, chị Hoa" value={note} maxLength={100} onChange={(e) => setNote(e.target.value)} /></Field>
        </div>
        <Button variant="primary" disabled={!time || !amt || m.isPending} onClick={() => m.mutate()}>
          Tìm đơn khớp
        </Button>
      </div>
      {log.length ? (
        <div className="flex flex-col gap-1">
          {log.map((x) => (
            <div key={x.id} className="flex flex-wrap items-center justify-between gap-2 border-t border-line pt-1.5 text-[13px]">
              <span>
                {x.time} · {formatVnd(x.amount)}
                {x.note ? ` · ${x.note}` : ''}
              </span>
              {x.order_code ? <Pill tone="ready">Có đơn #{x.order_code}</Pill> : <Pill tone="danger">Không có đơn</Pill>}
            </div>
          ))}
        </div>
      ) : null}
    </div>
  );
}
