/**
 * Kho thành phẩm (features/inventory.md, ui/management-panel.md "Kho"):
 * tồn realtime, Nhập lò, Báo bỏ/NV ăn, bật/tắt hết món (pos.soldOut), Chốt kho cuối ngày,
 * Bảng hao hụt 7 ngày, Gợi ý quay ngày mai, Lịch sử kho (sửa / hủy phiếu → duyệt).
 */
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import clsx from 'clsx';
import { useState } from 'react';
import { businessDate, formatClock, formatDateTime, formatPermille, formatWeight, LIMITS, uuidv7 } from '@pos/shared';
import { Button, EmptyState, Field, InfoBox, Input, Modal, Pill, Seg, Switch, Tabs, toast } from '../../../design-system/components';
import { api, errorMessage } from '../../../shared/api';
import { withApproval } from '../../pos/Approve';
import { useHubEvent } from '../hub';
import { PhotoInput } from '../photoInline';
import { can, useManage } from '../session';
import { StockCard, type ProductRow } from './ui';

type Product = ProductRow & { per_con: number | null; sold: number; discard: number; meal: number; keep: boolean };
interface StockResp {
  products: Product[];
  logs: Array<{ id: string; product_id: string; type: string; qty: number; con: number | null; reason: string; staff_id: string; void: boolean; created_at: string }>;
}
interface ShrinkItem {
  day: string;
  product_id: string;
  pos: number;
  actual: number;
  variance: number;
  variance_pct: number;
  in_qty: number;
  discard: number;
  keep: number;
  note: string | null;
  photo: string | null;
}
interface HistoryItem {
  id: string;
  business_date: string;
  product_id: string;
  product_name: string;
  type: 'in' | 'out' | 'meal' | 'count' | 'ing_in' | 'ing_count';
  /** Nguyên liệu: đơn vị (qty = phần nghìn đơn vị). */
  unit?: string;
  qty: number;
  con: number | null;
  reason: string;
  staff_id: string;
  staff_name: string | null;
  approved_name: string | null;
  void: boolean;
  void_reason: string | null;
  voided_name: string | null;
  voided_at: string | null;
  edit_of: string | null;
  old_qty: number | null;
  pending: 'stock_edit' | 'stock_void' | null;
  created_at: string;
}

const LOG_LABEL: Record<string, string> = { in: 'Nhập lò', out: 'Bỏ/hỏng', meal: 'NV ăn', count: 'Chốt kho', ing_in: 'Nhập NL', ing_count: 'Kiểm kê NL' };
const isIng = (t: string) => t === 'ing_in' || t === 'ing_count';
const ingQty = (q: number, unit?: string) => `${(q / 1000).toLocaleString('vi-VN', { maximumFractionDigits: 3 })} ${unit ?? ''}`.trim();
const kgToGrams = (v: string) => Math.round(Number(v.replace(',', '.')) * 1000) || 0;
const gramsToKg = (g: number) => String(g / 1000).replace('.', ',');
const today = () => businessDate(Date.now());

type Section = 'history' | 'count' | 'shrink' | 'suggest';

export default function Stock() {
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ['stock'], queryFn: () => api<StockResp>('GET', '/stock'), refetchInterval: 30_000 });
  useHubEvent(['stock.changed'], () => {
    void qc.invalidateQueries({ queryKey: ['stock'] });
    void qc.invalidateQueries({ queryKey: ['stock-history'] });
  });
  const [form, setForm] = useState<{ kind: 'in' | 'discard'; product: Product } | null>(null);
  const canCount = can('stock.close') !== 'no';
  const [section, setSection] = useState<Section>('history');
  if (q.isLoading) return <EmptyState>Đang tải…</EmptyState>;
  if (!q.data) return <EmptyState>Không tải được kho</EmptyState>;
  const sections: Array<{ value: Section; label: string }> = [
    { value: 'history', label: 'Lịch sử kho' },
    ...(canCount ? [{ value: 'count' as const, label: 'Chốt kho' }] : []),
    { value: 'shrink', label: 'Hao hụt 7 ngày' },
    { value: 'suggest', label: 'Gợi ý quay mai' },
  ];
  return (
    <div className="flex flex-col gap-4">
      <div className="grid grid-cols-12 gap-3.5">
        {q.data.products.map((p) => (
          <StockCard key={p.id} p={p}>
            <div className="flex gap-2">
              {can('stock.in') !== 'no' ? <Button size="sm" variant="primary" onClick={() => setForm({ kind: 'in', product: p })}>Nhập lò</Button> : null}
              {can('stock.discard') !== 'no' ? <Button size="sm" onClick={() => setForm({ kind: 'discard', product: p })}>Báo bỏ / NV ăn</Button> : null}
            </div>
          </StockCard>
        ))}
      </div>
      {can('pos.soldOut') === 'yes' ? <SoldOut /> : null}
      <Tabs value={section} onChange={setSection} tabs={sections} />
      {section === 'history' ? <History /> : null}
      {section === 'count' && canCount ? <StockCheck data={q.data} /> : null}
      {section === 'shrink' ? <ShrinkTable products={q.data.products} /> : null}
      {section === 'suggest' ? <Suggest /> : null}
      {form ? (
        <StockForm
          {...form}
          onClose={() => setForm(null)}
          onDone={() => {
            setForm(null);
            void qc.invalidateQueries({ queryKey: ['stock'] });
            void qc.invalidateQueries({ queryKey: ['stock-history'] });
          }}
        />
      ) : null}
    </div>
  );
}

function StockForm({ kind, product, onClose, onDone }: { kind: 'in' | 'discard'; product: Product; onClose: () => void; onDone: () => void }) {
  const [con, setCon] = useState('');
  const [kg, setKg] = useState('');
  const [type, setType] = useState<'out' | 'meal'>('out');
  const [reason, setReason] = useState('');
  const grams = kgToGrams(kg);
  const m = useMutation({
    mutationFn: async () => {
      const id = uuidv7();
      if (kind === 'in') {
        return api('POST', '/stock/in', { id, product_id: product.id, con: product.per_con ? Number(con) : null, grams: product.per_con ? null : grams }, { idempotencyKey: id });
      }
      return withApproval(`${type === 'meal' ? 'NV ăn' : 'Bỏ/hỏng'} ${product.name} ${formatWeight(grams)}: ${reason}`, (token) =>
        api('POST', '/stock/discard', { id, product_id: product.id, grams, kind: type, reason }, { idempotencyKey: id, approverToken: token }),
      );
    },
    onSuccess: (r) => {
      if (r === null) return;
      toast(kind === 'in' ? 'Đã nhập lò' : 'Đã ghi phiếu');
      onDone();
    },
    onError: (e) => toast(errorMessage(e), 'danger'),
  });
  const valid = kind === 'in' ? (product.per_con ? Number(con) > 0 : grams > 0) : grams > 0 && reason.trim().length > 0;
  return (
    <Modal
      title={`${kind === 'in' ? 'Nhập lò' : 'Báo bỏ / NV ăn'} · ${product.name}`}
      onClose={onClose}
      footer={
        <Button variant="primary" size="lg" block disabled={!valid || m.isPending} onClick={() => m.mutate()}>
          Xác nhận
        </Button>
      }
    >
      <div className="flex flex-col gap-3">
        {kind === 'in' && product.per_con ? (
          <Field label="Số con" hint={Number(con) > 0 ? `= ${formatWeight(Number(con) * product.per_con)}` : `1 con ≈ ${formatWeight(product.per_con)}`}>
            <Input num inputMode="numeric" autoFocus value={con} onChange={(e) => setCon(e.target.value.replace(/\D/g, ''))} />
          </Field>
        ) : (
          <Field label="Số kg trên cân">
            <Input num inputMode="decimal" autoFocus value={kg} onChange={(e) => setKg(e.target.value.replace(/[^\d.,]/g, ''))} placeholder="VD: 3,5" />
          </Field>
        )}
        {kind === 'discard' ? (
          <>
            <Field label="Loại">
              <Seg value={type} onChange={setType} options={[{ value: 'out', label: 'Bỏ / hỏng' }, { value: 'meal', label: 'NV ăn' }]} />
            </Field>
            <Field label="Lý do (bắt buộc)">
              <Input value={reason} maxLength={200} onChange={(e) => setReason(e.target.value)} />
            </Field>
          </>
        ) : null}
      </div>
    </Modal>
  );
}

/** Bật/tắt hết món thủ công (menu-pricing.md "Hết hàng"). */
function SoldOut() {
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ['catalog'], queryFn: () => api<{ items: Array<{ id: string; name: string; available: boolean }> }>('GET', '/bootstrap') });
  const m = useMutation({
    mutationFn: ({ id, available }: { id: string; available: boolean }) => api('PATCH', `/menu/items/${id}/availability`, { available }),
    onSuccess: () => void qc.invalidateQueries({ queryKey: ['catalog'] }),
    onError: (e) => toast(errorMessage(e), 'danger'),
  });
  if (!q.data) return null;
  return (
    <div>
      <div className="mb-2 text-label font-semibold uppercase text-muted">Bật / tắt món</div>
      <div className="grid grid-cols-[repeat(auto-fill,minmax(220px,1fr))] gap-2">
        {q.data.items.map((i) => (
          <label key={i.id} className="flex min-h-[44px] items-center justify-between gap-2 rounded border border-line bg-surface px-3">
            <span className={i.available ? '' : 'text-muted line-through'}>{i.name}</span>
            <Switch checked={i.available} label={`Bán ${i.name}`} onChange={(v) => m.mutate({ id: i.id, available: v })} />
          </label>
        ))}
      </div>
    </div>
  );
}

// ---------------------------------------------------------------- Chốt kho cuối ngày (inventory.md)

interface CountRow {
  actual: string;
  /** null = máy tự điền (giữ qua đêm → giữ hết; không giữ → 0, phần còn lại "Bỏ đi"). */
  keep: string | null;
  note: string;
}

const useShrink = () => useQuery({ queryKey: ['stock-shrink'], queryFn: () => api<{ items: ShrinkItem[] }>('GET', '/stock/shrink?days=7') });

function StockCheck({ data }: { data: StockResp }) {
  const qc = useQueryClient();
  const shrink = useShrink();
  const [rows, setRows] = useState<Record<string, CountRow>>({});
  const [photo, setPhoto] = useState<string | null>(null);
  const [note, setNote] = useState('');
  const day = today();
  const doneToday = shrink.data?.items.filter((x) => x.day === day) ?? [];
  const inQty = (pid: string) => data.logs.filter((l) => l.product_id === pid && l.type === 'in' && !l.void).reduce((s, l) => s + l.qty, 0);

  const calc = data.products.map((p) => {
    const r = rows[p.id] ?? { actual: '', keep: null, note: '' };
    const filled = /\d/.test(r.actual);
    const actual = kgToGrams(r.actual);
    const keep = r.keep == null ? (p.keep ? actual : 0) : kgToGrams(r.keep);
    const pos = Math.max(0, p.qty);
    const ins = inQty(p.id);
    const pct = filled && ins > 0 ? Math.round(((pos - actual) * 1000) / ins) : 0;
    const needNote = filled && (Math.abs(pct) > 50 || (!p.keep && keep > 0));
    const err = !filled ? null : keep > actual ? 'Giữ lại lớn hơn cân thực' : needNote && !(r.note.trim() || note.trim()) ? (Math.abs(pct) > 50 ? 'Lệch > 5%: cân lại lần 2 và ghi lý do' : 'Món không giữ qua đêm: ghi lý do khi giữ lại') : null;
    return { p, r, filled, actual, keep, discard: Math.max(0, actual - keep), pos, ins, pct, err };
  });
  const anyDiscard = calc.some((c) => c.filled && c.discard > 0);
  const allFilled = calc.every((c) => c.filled);
  const valid = allFilled && calc.every((c) => !c.err) && (!anyDiscard || !!photo);

  const m = useMutation({
    mutationFn: () => {
      const id = uuidv7();
      return api<{ ok: true; rows: Array<{ product_id: string; variance: number; variance_pct: number }> }>(
        'POST',
        '/stock/checks',
        {
          id,
          rows: calc.map((c) => ({ product_id: c.p.id, actual: c.actual, keep: c.keep, note: c.r.note.trim() || undefined })),
          photo,
          note: note.trim() || undefined,
        },
        { idempotencyKey: id },
      );
    },
    onSuccess: () => {
      toast('Đã chốt kho');
      setRows({});
      setPhoto(null);
      setNote('');
      void qc.invalidateQueries({ queryKey: ['stock'] });
      void qc.invalidateQueries({ queryKey: ['stock-shrink'] });
      void qc.invalidateQueries({ queryKey: ['stock-history'] });
    },
    onError: (e) => toast(errorMessage(e), 'danger'),
  });
  const set = (pid: string, patch: Partial<CountRow>) => setRows((s) => ({ ...s, [pid]: { ...(s[pid] ?? { actual: '', keep: null, note: '' }), ...patch } }));

  if (shrink.isLoading) return <EmptyState>Đang tải…</EmptyState>;
  if (doneToday.length) {
    const names = Object.fromEntries(data.products.map((p) => [p.id, p.name]));
    return (
      <div className="flex flex-col gap-2">
        <InfoBox tone="info">Hôm nay đã chốt kho.</InfoBox>
        <div className="flex flex-col divide-y divide-line rounded border border-line bg-surface">
          {doneToday.map((x) => (
            <ShrinkRow key={x.product_id} name={names[x.product_id] ?? x.product_id} pos={x.pos} actual={x.actual} pct={x.variance_pct} />
          ))}
        </div>
      </div>
    );
  }
  return (
    <div className="flex flex-col gap-3">
      <InfoBox tone="info">Quản lý tự cân từng loại còn lại (có NV chặt chứng kiến), gõ "Cân thực". Món không giữ qua đêm: máy tự điền "Bỏ đi".</InfoBox>
      <div className="flex flex-col gap-3">
        {calc.map((c) => (
          <div key={c.p.id} className="flex flex-col gap-2 rounded border border-line bg-surface p-3">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <b>{c.p.name}</b>
              <span className="text-sm text-muted">
                Máy tính còn {formatWeight(c.pos)} · Nhập hôm nay {formatWeight(c.ins)}
              </span>
            </div>
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
              <Field label="Cân thực (kg)">
                <Input num inputMode="decimal" value={c.r.actual} placeholder="VD: 1,2" onChange={(e) => set(c.p.id, { actual: e.target.value.replace(/[^\d.,]/g, '') })} />
              </Field>
              <Field label="Giữ sang mai (kg)">
                <Input
                  num
                  inputMode="decimal"
                  value={c.r.keep ?? (c.filled ? gramsToKg(c.keep) : '')}
                  onChange={(e) => set(c.p.id, { keep: e.target.value.replace(/[^\d.,]/g, '') })}
                />
              </Field>
              <div className="flex flex-col justify-end text-sm">
                <span className="text-muted">Bỏ đi</span>
                <b>{c.filled ? formatWeight(c.discard) : '—'}</b>
              </div>
              <div className="flex flex-col justify-end text-sm">
                <span className="text-muted">Hao hụt</span>
                <b className={shrinkTone(c.pct)}>{c.filled ? (c.ins > 0 ? formatPermille(c.pct) : '—') : '—'}</b>
              </div>
            </div>
            {!c.p.keep ? <div className="text-xs text-muted">Món không giữ qua đêm</div> : null}
            <Field label={c.err && c.err !== 'Giữ lại lớn hơn cân thực' ? 'Lý do (bắt buộc)' : 'Ghi chú'}>
              <Input value={c.r.note} maxLength={200} onChange={(e) => set(c.p.id, { note: e.target.value })} />
            </Field>
            {c.err ? <div className="text-sm font-semibold text-danger">{c.err}</div> : null}
          </div>
        ))}
      </div>
      <Field label={anyDiscard ? 'Ảnh phần bỏ cuối ngày (bắt buộc)' : 'Ảnh phần bỏ cuối ngày'}>
        <PhotoInput value={photo} onChange={setPhoto} label="Chụp ảnh phần bỏ" />
      </Field>
      <Field label="Ghi chú chung">
        <Input value={note} maxLength={300} onChange={(e) => setNote(e.target.value)} />
      </Field>
      {anyDiscard && !photo ? <InfoBox tone="warn">Có phần bỏ đi → phải chụp ảnh trước khi chốt.</InfoBox> : null}
      <Button variant="primary" size="lg" disabled={!valid || m.isPending} onClick={() => m.mutate()}>
        Xác nhận chốt kho
      </Button>
    </div>
  );
}

/** Màu theo mức hao hụt (inventory.md): < 5% bình thường, 5–10% vàng, > 10% đỏ. Lệch âm (thừa) xét theo trị tuyệt đối. */
function shrinkTone(permille: number) {
  const a = Math.abs(permille);
  return a > 100 ? 'text-danger' : a >= 50 ? 'text-warn' : '';
}
function shrinkCell(permille: number) {
  const a = Math.abs(permille);
  return a > 100 ? 'bg-danger-soft text-danger font-semibold' : a >= 50 ? 'bg-warn-soft text-warn font-semibold' : '';
}

/** CMP-M-07 ShrinkageRow: tên · thanh có nhãn % · tồn POS · tồn thực. */
function ShrinkRow({ name, pos, actual, pct }: { name: string; pos: number; actual: number; pct: number }) {
  const a = Math.abs(pct);
  const w = Math.min(100, a / 1.5);
  return (
    <div className="flex items-center gap-3 px-3 py-2">
      <span className="w-24 shrink-0 font-semibold">{name}</span>
      <div className="relative h-5 flex-1 overflow-hidden rounded bg-surface-2">
        <div className={clsx('h-full', a > 100 ? 'bg-danger' : a >= 50 ? 'bg-warn' : 'bg-accent')} style={{ width: `${w}%` }} />
        <span className="absolute inset-0 flex items-center px-2 text-xs font-semibold">{formatPermille(pct)}</span>
      </div>
      <span className="w-20 text-right text-sm text-muted">POS {formatWeight(pos)}</span>
      <span className="w-20 text-right text-sm">Thực {formatWeight(actual)}</span>
    </div>
  );
}

// ---------------------------------------------------------------- Bảng hao hụt 7 ngày

function ShrinkTable({ products }: { products: Product[] }) {
  const q = useShrink();
  if (q.isLoading) return <EmptyState>Đang tải…</EmptyState>;
  if (!q.data?.items.length) return <EmptyState>Chưa có dữ liệu chốt kho 7 ngày qua</EmptyState>;
  const days = [...new Set(q.data.items.map((x) => x.day))].sort();
  const cell = (pid: string, d: string) => q.data!.items.find((x) => x.product_id === pid && x.day === d);
  return (
    <div className="flex flex-col gap-2">
      <div className="overflow-x-auto rounded border border-line bg-surface">
        <table className="w-full min-w-[520px] border-collapse text-left">
          <thead>
            <tr className="text-label uppercase text-muted">
              <th className="border-b border-line px-3 py-2 font-semibold">Mặt hàng</th>
              {days.map((d) => (
                <th key={d} className="border-b border-line px-2 py-2 text-right font-semibold">
                  {d.slice(8, 10)}/{d.slice(5, 7)}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {products.map((p) => (
              <tr key={p.id} className="border-b border-line last:border-b-0">
                <td className="px-3 py-2 font-semibold">{p.name}</td>
                {days.map((d) => {
                  const c = cell(p.id, d);
                  return (
                    <td
                      key={d}
                      className={clsx('px-2 py-2 text-right text-sm', c && shrinkCell(c.variance_pct))}
                      title={c ? `Máy ${formatWeight(c.pos)} · Cân ${formatWeight(c.actual)} · Nhập ${formatWeight(c.in_qty)}${c.note ? ` · ${c.note}` : ''}` : undefined}
                    >
                      {c ? (c.in_qty > 0 ? formatPermille(c.variance_pct) : '—') : ''}
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="flex flex-wrap gap-3 text-xs text-muted">
        <span>&lt; 5%: bình thường</span>
        <span className="text-warn">5–10%: kiểm tra định lượng chặt</span>
        <span className="text-danger">&gt; 10%: có vấn đề</span>
        <span>0% nhiều ngày: đáng ngờ (có thể cân khống)</span>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------- Gợi ý quay ngày mai

function Suggest() {
  const q = useQuery({
    queryKey: ['stock-suggest'],
    queryFn: () => api<{ day: string; based_on: string; items: Array<{ product_id: string; name: string; grams: number; con: number | null; notes: string[] }> }>('GET', '/stock/suggest'),
  });
  if (q.isLoading) return <EmptyState>Đang tải…</EmptyState>;
  if (!q.data) return <EmptyState>Không tải được gợi ý</EmptyState>;
  const d = (s: string) => `${s.slice(8, 10)}/${s.slice(5, 7)}`;
  return (
    <div className="flex flex-col gap-2">
      <div className="text-sm text-muted">
        Ngày {d(q.data.day)} · dựa trên cùng thứ tuần trước ({d(q.data.based_on)}) + đơn đặt trước
      </div>
      <div className="flex flex-col divide-y divide-line rounded border border-line bg-surface">
        {q.data.items.map((i) => (
          <div key={i.product_id} className="flex flex-col gap-0.5 px-3 py-2">
            <div>
              <b>{i.name}:</b> {i.con != null ? `${i.con} con ≈ ${formatWeight(i.grams)}` : formatWeight(i.grams)}
            </div>
            {i.notes.length ? <div className="text-xs text-muted">{i.notes.join(' · ')}</div> : null}
          </div>
        ))}
      </div>
    </div>
  );
}

// ---------------------------------------------------------------- Lịch sử kho

function History() {
  const qc = useQueryClient();
  const me = useManage((s) => s.session);
  const [from, setFrom] = useState(today);
  const [to, setTo] = useState(today);
  const [type, setType] = useState<'all' | 'in' | 'out' | 'count' | 'ingredient'>('all');
  const q = useQuery({
    queryKey: ['stock-history', from, to, type],
    queryFn: () => api<{ items: HistoryItem[] }>('GET', `/stock/history?from=${from}&to=${to}${type === 'all' ? '' : `&type=${type}`}`),
  });
  const [action, setAction] = useState<{ kind: 'edit' | 'void'; log: HistoryItem } | null>(null);
  const owner = me?.staff.base === 'owner';
  const canEdit = can('stock.edit') !== 'no';
  const canVoid = can('stock.void') !== 'no';
  const modifiable = (l: HistoryItem) =>
    !l.void && l.type !== 'count' && !isIng(l.type) && !l.pending && (owner || (l.staff_id === me?.staff.id && Date.now() - Date.parse(l.created_at) <= LIMITS.STOCK_EDIT_MINUTES * 60_000));
  const multiDay = from !== to;
  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-end gap-2">
        <Field label="Từ ngày">
          <Input type="date" value={from} max={to} onChange={(e) => e.target.value && setFrom(e.target.value)} />
        </Field>
        <Field label="Đến ngày">
          <Input type="date" value={to} min={from} onChange={(e) => e.target.value && setTo(e.target.value)} />
        </Field>
      </div>
      <Seg
        value={type}
        onChange={setType}
        options={[
          { value: 'all', label: 'Tất cả' },
          { value: 'in', label: 'Nhập lò' },
          { value: 'out', label: 'Bỏ·NV ăn' },
          { value: 'count', label: 'Chốt kho' },
          { value: 'ingredient', label: 'Nguyên liệu' },
        ]}
      />
      {q.isLoading ? <EmptyState>Đang tải…</EmptyState> : null}
      {q.data && !q.data.items.length ? <EmptyState>Không có phiếu kho</EmptyState> : null}
      {q.data?.items.length ? (
        <div className="flex flex-col divide-y divide-line rounded border border-line bg-surface">
          {q.data.items.map((l) => {
            const edited = !!l.edit_of;
            const superseded = l.void && (l.void_reason ?? '').startsWith('Đã sửa');
            const t = Date.parse(l.created_at);
            return (
              <div key={l.id} className={clsx('flex flex-col gap-1 px-3 py-2', l.void && 'text-muted')}>
                <div className="flex items-start gap-3">
                  <span className={clsx('shrink-0 text-muted', multiDay ? 'w-24' : 'w-12')}>{multiDay ? formatDateTime(t).slice(0, 5) + ' ' : ''}{formatClock(t)}</span>
                  <span className={clsx('flex-1', l.void && 'line-through', edited && 'text-warn')}>
                    <b>{LOG_LABEL[l.type] ?? l.type}</b> · {l.product_name}
                    {l.reason ? <span className={edited ? '' : 'text-muted'}> · {l.reason}</span> : null}
                  </span>
                  <span className={clsx('shrink-0 font-semibold', l.void ? 'line-through' : edited ? 'text-warn' : l.type === 'in' || l.type === 'ing_in' ? 'text-accent' : l.type === 'count' || l.type === 'ing_count' ? '' : 'text-danger')}>
                    {edited && l.old_qty != null ? `${formatWeight(l.old_qty)} → ` : ''}
                    {l.type === 'in' || l.type === 'ing_in' ? '+' : l.type === 'count' || l.type === 'ing_count' ? '' : '−'}
                    {isIng(l.type) ? ingQty(l.qty, l.unit) : formatWeight(l.qty)}
                    {l.con ? ` (${l.con} con)` : ''}
                  </span>
                </div>
                <div className="flex flex-wrap items-center gap-2 pl-[60px] text-xs text-muted">
                  {l.staff_name ? <span>{edited ? 'Sửa' : 'Làm'}: {l.staff_name}</span> : null}
                  {l.approved_name ? <span>· Duyệt: {l.approved_name}</span> : null}
                  {edited ? <Pill tone="low">Đã sửa</Pill> : null}
                  {l.void ? (
                    <span>
                      {superseded ? 'Bản cũ (đã sửa)' : 'Đã hủy'}
                      {l.voided_name ? ` bởi ${l.voided_name}` : ''}
                      {l.void_reason && !superseded ? `: ${l.void_reason}` : ''}
                    </span>
                  ) : null}
                  {l.pending ? <Pill tone="low">{l.pending === 'stock_edit' ? 'Chờ duyệt sửa' : 'Chờ duyệt hủy'}</Pill> : null}
                  {modifiable(l) && canEdit ? (
                    <Button size="sm" variant="ghost" onClick={() => setAction({ kind: 'edit', log: l })}>
                      Sửa
                    </Button>
                  ) : null}
                  {modifiable(l) && canVoid ? (
                    <Button size="sm" variant="ghost" className="text-danger" onClick={() => setAction({ kind: 'void', log: l })}>
                      Hủy
                    </Button>
                  ) : null}
                </div>
              </div>
            );
          })}
        </div>
      ) : null}
      {action ? (
        <LogActionModal
          {...action}
          onClose={() => setAction(null)}
          onDone={() => {
            setAction(null);
            void qc.invalidateQueries({ queryKey: ['stock-history'] });
            void qc.invalidateQueries({ queryKey: ['stock'] });
            void qc.invalidateQueries({ queryKey: ['approvals'] });
          }}
        />
      ) : null}
    </div>
  );
}

/** Sửa / Hủy phiếu kho: QL → gửi duyệt (202 pending); Chủ → làm ngay. */
function LogActionModal({ kind, log, onClose, onDone }: { kind: 'edit' | 'void'; log: HistoryItem; onClose: () => void; onDone: () => void }) {
  const [kg, setKg] = useState(gramsToKg(log.qty));
  const [reason, setReason] = useState('');
  const grams = kgToGrams(kg);
  const m = useMutation({
    mutationFn: () =>
      api<{ ok: true; status: 'pending' | 'done' }>('POST', `/stock/logs/${log.id}/${kind}`, kind === 'edit' ? { qty: grams, reason: reason.trim() } : { reason: reason.trim() }),
    onSuccess: (r) => {
      toast(r.status === 'pending' ? 'Đã gửi yêu cầu duyệt' : kind === 'edit' ? 'Đã sửa phiếu' : 'Đã hủy phiếu');
      onDone();
    },
    onError: (e) => toast(errorMessage(e), 'danger'),
  });
  const valid = reason.trim().length > 0 && (kind === 'void' || (grams > 0 && grams !== log.qty));
  return (
    <Modal
      title={`${kind === 'edit' ? 'Sửa' : 'Hủy'} phiếu ${LOG_LABEL[log.type] ?? log.type} · ${log.product_name}`}
      onClose={onClose}
      footer={
        <Button variant={kind === 'void' ? 'danger' : 'primary'} size="lg" block disabled={!valid || m.isPending} onClick={() => m.mutate()}>
          {kind === 'edit' ? 'Sửa phiếu' : 'Hủy phiếu'}
        </Button>
      }
    >
      <div className="flex flex-col gap-3">
        <div className="text-sm text-muted">
          Số hiện tại: {formatWeight(log.qty)} · {formatDateTime(Date.parse(log.created_at))}
        </div>
        {kind === 'edit' ? (
          <Field label="Số kg mới">
            <Input num inputMode="decimal" autoFocus value={kg} onChange={(e) => setKg(e.target.value.replace(/[^\d.,]/g, ''))} />
          </Field>
        ) : null}
        <Field label="Lý do (bắt buộc)">
          <Input autoFocus={kind === 'void'} value={reason} maxLength={200} onChange={(e) => setReason(e.target.value)} />
        </Field>
        {useManage.getState().session?.staff.base !== 'owner' ? <InfoBox tone="info">Quản lý sửa/hủy phiếu → gửi duyệt. Số cũ vẫn được lưu.</InfoBox> : null}
      </div>
    </Modal>
  );
}
