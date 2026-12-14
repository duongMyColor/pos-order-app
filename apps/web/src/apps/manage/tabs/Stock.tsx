/**
 * Kho thành phẩm (features/inventory.md, ui/management-panel.md "Kho"), bố cục theo prototype:
 * Dòng thịt hôm nay (mua sống → vào lò → bán → bỏ → còn lại) · Thành phẩm đang bán · Gợi ý quay ngày mai ·
 * Bật/tắt món (pos.soldOut) · Chốt kho cuối ngày + Hao hụt theo ngày · Lịch sử kho (sửa / hủy phiếu → duyệt) · Danh mục & ngưỡng.
 */
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import clsx from 'clsx';
import { useState, type ReactNode } from 'react';
import { businessDate, formatClock, formatDateTime, formatPermille, formatVnd, formatWeight, LIMITS, uuidv7 } from '@pos/shared';
import { Button, Chip, EmptyState, Field, InfoBox, Input, Modal, Pill, Seg, Switch, toast } from '../../../design-system/components';
import { api, errorMessage } from '../../../shared/api';
import { withApproval } from '../../pos/Approve';
import { useHubEvent } from '../hub';
import { PhotoInput } from '../photoInline';
import { Panel } from '../sections/Panel';
import { addDays, DayTh, daysBetween, Foot, Table, Td, Th } from '../sections/stock/table';
import { can, useManage } from '../session';
import { RawModal, useRawOverview, type RawOverview } from './RawMeat';
import type { ProductRow } from './ui';

type Product = ProductRow & { per_con: number | null; sold: number; discard: number; meal: number; keep: boolean; cost?: number; sold_out_at?: string | null };
interface StockLog {
  id: string;
  product_id: string;
  type: string;
  qty: number;
  con: number | null;
  reason: string;
  staff_id: string;
  void: boolean;
  created_at: string;
}
interface StockResp {
  products: Product[];
  logs: StockLog[];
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

const LOG_LABEL: Record<string, string> = { in: 'Nhập lò', out: 'Bỏ / hỏng', meal: 'NV ăn', count: 'Chốt kho', ing_in: 'Nhập nguyên liệu', ing_count: 'Kiểm kê NL' };
const isIng = (t: string) => t === 'ing_in' || t === 'ing_count';
const ingQty = (q: number, unit?: string) => `${(q / 1000).toLocaleString('vi-VN', { maximumFractionDigits: 3 })} ${unit ?? ''}`.trim();
const kgToGrams = (v: string) => Math.round(Number(v.replace(',', '.')) * 1000) || 0;
const gramsToKg = (g: number) => String(g / 1000).replace('.', ',');
const today = () => businessDate(Date.now());
const nf1 = new Intl.NumberFormat('vi-VN', { minimumFractionDigits: 1, maximumFractionDigits: 1 });
/** Gram → số con (1 chữ số lẻ) theo kg mỗi con. */
const toCon = (g: number, perCon: number) => `${nf1.format(Math.max(0, g) / perCon)} con`;
const WEEKDAY = ['Chủ nhật', 'Thứ 2', 'Thứ 3', 'Thứ 4', 'Thứ 5', 'Thứ 6', 'Thứ 7'];
const nfKg = new Intl.NumberFormat('vi-VN', { maximumFractionDigits: 2 });
/** Gram → số kg không kèm đơn vị (cột "Bỏ · NV ăn": "0 · 0 kg"). */
const kgNum = (g: number) => nfKg.format(g / 1000);
/** Cột "Hết hàng lúc": giờ món hết hôm nay, hoặc "Hôm qua HH:MM"; cũ hơn → —. */
function soldOutLabel(at: string | null | undefined) {
  if (!at) return '—';
  const ms = Date.parse(at);
  const day = businessDate(ms);
  if (day === businessDate(Date.now())) return formatClock(ms);
  if (day === businessDate(Date.now() - 86_400_000)) return `Hôm qua ${formatClock(ms)}`;
  return '—';
}

export type StockView = 'today' | 'count' | 'history' | 'catalog';
type Go = (v: StockView, productId?: string) => void;

const useStock = () => useQuery({ queryKey: ['stock'], queryFn: () => api<StockResp>('GET', '/stock'), refetchInterval: 30_000 });

/**
 * Kho chia tab con theo management-panel.md v0.2 › Kho.
 * `after`: phần chèn sau Gợi ý quay ở tab "Dòng thịt hôm nay" (các thẻ Thịt sống).
 */
export default function Stock({ view = 'today', onGo, product, onProduct, after }: { view?: StockView; onGo?: Go; product?: string | null; onProduct?: (id: string | null) => void; after?: ReactNode }) {
  const qc = useQueryClient();
  const q = useStock();
  useHubEvent(['stock.changed'], () => {
    void qc.invalidateQueries({ queryKey: ['stock'] });
    void qc.invalidateQueries({ queryKey: ['stock-history'] });
  });
  const [form, setForm] = useState<{ kind: 'in' | 'discard'; product: Product; pick?: boolean } | null>(null);
  const canCount = can('stock.close') !== 'no';
  const go: Go = onGo ?? (() => undefined);
  if (q.isLoading) return <EmptyState>Đang tải…</EmptyState>;
  if (!q.data) return <EmptyState>Không tải được kho</EmptyState>;
  const d = q.data;
  const openIn = (p?: Product) => {
    const first = p ?? d.products.find((x) => !x.off) ?? d.products[0];
    if (first) setForm({ kind: 'in', product: first, pick: !p });
  };
  return (
    <>
      {view === 'today' ? (
        <>
          <FlowPanel data={d} onIn={() => openIn()} />
          <ProductsPanel data={d} onIn={openIn} onDiscard={(p) => setForm({ kind: 'discard', product: p })} onHistory={(id) => go('history', id)} onCount={canCount ? () => go('count') : undefined} />
          <div className="grid grid-cols-12 gap-3.5">
            <SuggestCard />
          </div>
          {after}
        </>
      ) : null}
      {view === 'count' ? (
        <>
          {canCount ? <StockCheck data={d} /> : <InfoBox>Bạn không có quyền chốt kho.</InfoBox>}
          <ShrinkTable products={d.products} />
        </>
      ) : null}
      {view === 'history' ? <History products={d.products} product={product ?? null} onProduct={onProduct ?? (() => undefined)} /> : null}
      {view === 'catalog' ? (
        <>
          <Catalog products={d.products} />
        </>
      ) : null}
      {form ? (
        <StockForm
          {...form}
          products={d.products.filter((p) => !p.off)}
          onClose={() => setForm(null)}
          onDone={() => {
            setForm(null);
            void qc.invalidateQueries({ queryKey: ['stock'] });
            void qc.invalidateQueries({ queryKey: ['stock-history'] });
          }}
        />
      ) : null}
    </>
  );
}

// ---------------------------------------------------------------- Dòng thịt hôm nay

const inToday = (logs: StockLog[], pid: string) => {
  const l = logs.filter((x) => x.product_id === pid && x.type === 'in' && !x.void);
  return { qty: l.reduce((s, x) => s + x.qty, 0), con: l.reduce((s, x) => s + (x.con ?? 0), 0) };
};

function FlowPanel({ data, onIn }: { data: StockResp; onIn: () => void }) {
  const canRaw = can('stock.raw') !== 'no';
  const raw = useRawOverview(canRaw);
  const [rawModal, setRawModal] = useState<'buy' | null>(null);
  return (
    <Panel
      title="Dòng thịt hôm nay"
      why={[
        'Theo dõi mỗi loại thịt từ lúc mua sống, vào lò, bán ra đến lúc còn lại.',
        'Sáng quay 6 con vịt (13,2 kg), bán được 4 con → còn khoảng 2 con. Còn ít thì máy báo Sắp hết để quay thêm.',
      ]}
      note="Mua sống → vào lò → bán → còn lại. Gà, vịt tính theo con; heo, sườn theo kg."
      action={
        <div className="flex flex-wrap gap-2">
          {can('stock.in') !== 'no' ? <Button variant="primary" onClick={onIn}>+ Nhập lò</Button> : null}
          {canRaw && raw.data ? <Button onClick={() => setRawModal('buy')}>+ Nhập thịt sống</Button> : null}
        </div>
      }
    >
      <div className="flex flex-col">
        {data.products.map((p) => (
          <FlowRow key={p.id} p={p} logs={data.logs} raw={raw.data} />
        ))}
      </div>
      {rawModal && raw.data ? <RawModal kind={rawModal} d={raw.data} onClose={() => setRawModal(null)} /> : null}
    </Panel>
  );
}

function FlowRow({ p, logs, raw }: { p: Product; logs: StockLog[]; raw?: RawOverview }) {
  const r = raw?.today.find((x) => x.raw_id === p.id);
  const ins = inToday(logs, p.id);
  const waste = p.discard + p.meal;
  const pc = p.per_con;
  const boxes: Array<{ k: string; main: string; sub?: string }> = [];
  if (pc && r) boxes.push({ k: 'Mua sống', main: `${r.bought} con`, sub: 'mua hôm nay' });
  boxes.push(pc ? { k: 'Vào lò', main: `${ins.con} con`, sub: formatWeight(ins.qty) } : { k: 'Vào lò', main: formatWeight(ins.qty) });
  boxes.push(pc ? { k: 'Đã bán', main: toCon(p.sold, pc), sub: formatWeight(p.sold) } : { k: 'Đã bán', main: formatWeight(p.sold) });
  boxes.push(pc ? { k: 'Bỏ · NV ăn', main: toCon(waste, pc), sub: formatWeight(waste) } : { k: 'Bỏ · NV ăn', main: formatWeight(waste) });
  boxes.push(pc ? { k: 'Còn lại', main: toCon(p.qty, pc), sub: formatWeight(p.qty) } : { k: 'Còn lại', main: formatWeight(p.qty) });
  const sub = pc ? (r ? `Tủ còn ${r.counted ?? r.expected} con sống` : `1 con ≈ ${formatWeight(pc)}`) : 'Mua theo kg';
  return (
    <div className="grid grid-cols-[140px_1fr] items-center gap-3 border-t border-line py-3 max-[760px]:grid-cols-1">
      <div className="flex flex-col">
        <b>{p.name}</b>
        <span className="text-xs text-muted">{sub}</span>
      </div>
      <div className="flex min-w-0 items-stretch gap-1.5 max-[760px]:flex-wrap">
        {boxes.map((b, i) => (
          <div key={b.k} className="flex min-w-0 flex-1 items-center gap-1.5 max-[760px]:basis-[40%]">
            {i > 0 ? <span className="text-muted" aria-hidden>→</span> : null}
            <div className="flex min-w-0 flex-1 flex-col rounded-btn border border-line bg-surface-2 px-2.5 py-1.5">
              <span className="text-[10px] font-semibold uppercase tracking-wide text-muted">{b.k}</span>
              <b className="leading-tight">{b.main}</b>
              {b.sub ? <span className="text-xs text-muted">{b.sub}</span> : null}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

function stateOf(p: Product) {
  if (p.off) return { tone: 'stock' as const, label: 'Ngưng' };
  if (p.qty <= 0) return { tone: 'danger' as const, label: 'Hết' };
  if (p.qty <= p.low) return { tone: 'low' as const, label: 'Sắp hết' };
  return { tone: 'ready' as const, label: 'Đủ bán' };
}

function ProductsPanel({ data, onIn, onDiscard, onHistory, onCount }: { data: StockResp; onIn: (p?: Product) => void; onDiscard: (p: Product) => void; onHistory: (id: string) => void; onCount?: () => void }) {
  const canIn = can('stock.in') !== 'no';
  const canDiscard = can('stock.discard') !== 'no';
  return (
    <Panel
      title="Thành phẩm đang bán"
      note="Bán hàng tự trừ kho. Mỗi mẻ ra lò bấm Nhập lò. Cuối ngày làm Chốt kho."
      action={
        <div className="flex flex-wrap gap-2">
          {canIn ? <Button variant="primary" onClick={() => onIn()}>+ Nhập lò</Button> : null}
          {onCount ? <Button onClick={onCount}>Chốt kho cuối ngày</Button> : null}
        </div>
      }
    >
      <Table min={960}>
        <thead>
          <tr>
            <Th>Mặt hàng</Th>
            <Th r>Còn lại</Th>
            <Th>Trạng thái</Th>
            <Th r>Nhập hôm nay</Th>
            <Th r>Đã bán</Th>
            <Th r>Bỏ · NV ăn</Th>
            <Th>Hết hàng lúc</Th>
            <Th r>Thao tác</Th>
          </tr>
        </thead>
        <tbody>
          {data.products.map((p) => {
            const st = stateOf(p);
            const ins = inToday(data.logs, p.id);
            return (
              <tr key={p.id} className={clsx(p.off && 'text-muted')}>
                <Td>
                  <b>{p.name}</b>
                  <div className="text-xs text-muted">Báo sắp hết khi còn {formatWeight(p.low)}</div>
                </Td>
                <Td r className="whitespace-nowrap">
                  {p.per_con ? (
                    <>
                      <b>≈ {toCon(p.qty, p.per_con)}</b>
                      <div className="text-xs text-muted">{formatWeight(p.qty)}</div>
                    </>
                  ) : (
                    <b>{formatWeight(p.qty)}</b>
                  )}
                </Td>
                <Td><Pill tone={st.tone}>{st.label}</Pill></Td>
                <Td r className="whitespace-nowrap">{formatWeight(ins.qty)}</Td>
                <Td r className="whitespace-nowrap">{formatWeight(p.sold)}</Td>
                <Td r className="whitespace-nowrap">{kgNum(p.discard)} · {kgNum(p.meal)} kg</Td>
                <Td className="whitespace-nowrap text-sm text-muted">{soldOutLabel(p.sold_out_at)}</Td>
                <Td r>
                  <div className="flex justify-end gap-1.5">
                    {canIn ? <Button size="sm" onClick={() => onIn(p)}>+ Nhập lò</Button> : null}
                    {canDiscard ? <Button size="sm" onClick={() => onDiscard(p)}>Ghi bỏ / hỏng</Button> : null}
                    <Button size="sm" onClick={() => onHistory(p.id)}>Lịch sử</Button>
                  </div>
                </Td>
              </tr>
            );
          })}
        </tbody>
      </Table>
      <Foot>“Đã bán” gồm cả thịt dùng cho cơm, bún theo định lượng.</Foot>
    </Panel>
  );
}

function StockForm({ kind, product, pick, products, onClose, onDone }: { kind: 'in' | 'discard'; product: Product; pick?: boolean; products: Product[]; onClose: () => void; onDone: () => void }) {
  const [pid, setPid] = useState(product.id);
  const p = products.find((x) => x.id === pid) ?? product;
  const [con, setCon] = useState('');
  const [kg, setKg] = useState('');
  const [unitCost, setUnitCost] = useState('');
  const [type, setType] = useState<'out' | 'meal'>('out');
  const [reason, setReason] = useState('');
  const grams = kgToGrams(kg);
  const m = useMutation({
    mutationFn: async () => {
      const id = uuidv7();
      if (kind === 'in') {
        const cost = unitCost.trim() ? Number(unitCost.replace(/\D/g, '')) : null;
        return api('POST', '/stock/in', { id, product_id: p.id, con: p.per_con ? Number(con) : null, grams: p.per_con ? null : grams, unit_cost: cost && cost > 0 ? cost : null }, { idempotencyKey: id });
      }
      return withApproval(`${type === 'meal' ? 'NV ăn' : 'Bỏ/hỏng'} ${p.name} ${formatWeight(grams)}: ${reason}`, (token) =>
        api('POST', '/stock/discard', { id, product_id: p.id, grams, kind: type, reason }, { idempotencyKey: id, approverToken: token }),
      );
    },
    onSuccess: (r) => {
      if (r === null) return;
      toast(kind === 'in' ? 'Đã nhập lò' : 'Đã ghi phiếu');
      onDone();
    },
    onError: (e) => toast(errorMessage(e), 'danger'),
  });
  const valid = kind === 'in' ? (p.per_con ? Number(con) > 0 : grams > 0) : grams > 0 && reason.trim().length > 0;
  return (
    <Modal
      title={`${kind === 'in' ? 'Nhập lò' : 'Ghi bỏ / hỏng · NV ăn'}${pick ? '' : ` · ${p.name}`}`}
      onClose={onClose}
      footer={
        <Button variant="primary" size="lg" block disabled={!valid || m.isPending} onClick={() => m.mutate()}>
          Xác nhận
        </Button>
      }
    >
      <div className="flex flex-col gap-3">
        {pick ? (
          <Field label="Mặt hàng">
            <Seg value={pid} onChange={(v) => (setPid(v), setCon(''), setKg(''))} options={products.map((x) => ({ value: x.id, label: x.name }))} />
          </Field>
        ) : null}
        {kind === 'in' && p.per_con ? (
          <Field label="Số con" hint={Number(con) > 0 ? `= ${formatWeight(Number(con) * p.per_con)}` : `1 con ≈ ${formatWeight(p.per_con)}`}>
            <Input num inputMode="numeric" autoFocus value={con} onChange={(e) => setCon(e.target.value.replace(/\D/g, ''))} />
          </Field>
        ) : (
          <Field label="Số kg trên cân">
            <Input num inputMode="decimal" autoFocus value={kg} onChange={(e) => setKg(e.target.value.replace(/[^\d.,]/g, ''))} placeholder="VD: 3,5" />
          </Field>
        )}
        {kind === 'in' ? (
          <Field label="Giá nhập/kg (₫)" hint="Bỏ trống = giữ giá vốn hiện tại">
            <Input num inputMode="numeric" value={unitCost} onChange={(e) => setUnitCost(e.target.value.replace(/\D/g, ''))} placeholder={p.cost ? `Hiện tại: ${formatVnd(p.cost)}/kg` : 'VD: 120000'} />
          </Field>
        ) : null}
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

// ---------------------------------------------------------------- Chốt kho cuối ngày (inventory.md)

interface CountRow {
  actual: string;
  /** Số kg "Bỏ đi" (inventory.md v-design): null = máy tự điền (không giữ qua đêm → bỏ hết; giữ qua đêm → 0). Giữ sang mai = Cân thực − Bỏ đi. */
  discard: string | null;
  note: string;
}

const useShrink = () => useQuery({ queryKey: ['stock-shrink'], queryFn: () => api<{ items: ShrinkItem[] }>('GET', '/stock/shrink?days=7') });

const CHOTKHO_WHY: [string, string] = [
  'Cuối ngày quản lý cân thịt còn lại, so với số máy tính phải còn.',
  'Máy tính vịt còn 4,6 kg, cân được 4,5 kg → hụt 0,1 kg (0,5%), bình thường. Cân ra 3,4 kg → thiếu 1,2 kg (khoảng nửa con), phải tìm lý do.',
];

function StockCheck({ data }: { data: StockResp }) {
  const qc = useQueryClient();
  const shrink = useShrink();
  const [rows, setRows] = useState<Record<string, CountRow>>({});
  const [photo, setPhoto] = useState<string | null>(null);
  const [note, setNote] = useState('');
  const day = today();
  const doneToday = shrink.data?.items.filter((x) => x.day === day) ?? [];

  const calc = data.products.map((p) => {
    const r = rows[p.id] ?? { actual: '', discard: null, note: '' };
    const filled = /\d/.test(r.actual);
    const actual = kgToGrams(r.actual);
    const discardIn = r.discard == null ? (p.keep ? 0 : actual) : kgToGrams(r.discard);
    const keep = Math.max(0, actual - discardIn);
    const pos = Math.max(0, p.qty);
    const ins = inToday(data.logs, p.id).qty;
    const pct = filled && ins > 0 ? Math.round(((pos - actual) * 1000) / ins) : 0;
    const needNote = filled && (Math.abs(pct) > 50 || (!p.keep && keep > 0));
    const err = !filled ? null : discardIn > actual ? 'Bỏ đi lớn hơn cân thực' : needNote && !(r.note.trim() || note.trim()) ? (Math.abs(pct) > 50 ? 'Lệch > 5%: cân lại lần 2 và ghi lý do' : 'Món không giữ qua đêm: ghi lý do khi giữ lại') : null;
    return { p, r, filled, actual, keep, discard: Math.min(discardIn, actual), pos, ins, pct, err, needNote };
  });
  const anyDiscard = calc.some((c) => c.filled && c.discard > 0);
  const filledN = calc.filter((c) => c.filled).length;
  const valid = filledN === calc.length && calc.every((c) => !c.err) && (!anyDiscard || !!photo);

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
  const set = (pid: string, patch: Partial<CountRow>) => setRows((s) => ({ ...s, [pid]: { ...(s[pid] ?? { actual: '', discard: null, note: '' }), ...patch } }));

  if (shrink.isLoading) return <EmptyState>Đang tải…</EmptyState>;
  if (doneToday.length) {
    const names = Object.fromEntries(data.products.map((p) => [p.id, p.name]));
    return (
      <Panel title="Đã chốt kho hôm nay" why={CHOTKHO_WHY} note="Số cân thực đã lưu. Phiếu chốt kho không sửa được.">
        <div className="flex flex-col divide-y divide-line">
          {doneToday.map((x) => (
            <ShrinkRow key={x.product_id} name={names[x.product_id] ?? x.product_id} pos={x.pos} actual={x.actual} pct={x.variance_pct} />
          ))}
        </div>
      </Panel>
    );
  }
  const kgInput = 'ml-auto !min-h-[36px] !w-[92px] text-base';
  return (
    <Panel title="Chốt kho cuối ngày" why={CHOTKHO_WHY} note="Làm khi đóng cửa, khoảng 2 phút. Quản lý tự cân (có NV chặt chứng kiến). Món không giữ qua đêm: máy tự điền số Bỏ đi.">
      <ol className="m-0 flex list-inside list-decimal flex-wrap gap-x-5 gap-y-1 p-0 text-sm text-muted">
        <li>Cân phần còn lại của từng loại, nhập số kg</li>
        <li>Xem lại cột Bỏ đi; giữ lại một phần thì sửa số Bỏ đi (Giữ sang mai = Cân thực − Bỏ đi)</li>
        <li>Bấm Xác nhận chốt kho</li>
      </ol>
      <Table min={820}>
        <thead>
          <tr>
            <Th>Mặt hàng</Th>
            <Th r>Máy tính còn</Th>
            <Th r>Cân thực (kg)</Th>
            <Th r>Chênh lệch</Th>
            <Th r>Bỏ đi (kg)</Th>
            <Th r>Giữ sang mai</Th>
          </tr>
        </thead>
        <tbody>
          {calc.map((c) => {
            const diff = c.pos - c.actual;
            return (
              <tr key={c.p.id}>
                <Td>
                  <b>{c.p.name}</b>
                  <div className="text-xs text-muted">{c.p.keep ? 'Giữ qua đêm' : 'Không giữ qua đêm'}</div>
                  {c.needNote || c.r.note ? (
                    <Input className="mt-1 !min-h-[34px] text-sm" placeholder="Lý do (bắt buộc)" value={c.r.note} maxLength={200} onChange={(e) => set(c.p.id, { note: e.target.value })} />
                  ) : null}
                  {c.err ? <div className="mt-1 text-xs font-semibold text-danger">{c.err}</div> : null}
                </Td>
                <Td r className="whitespace-nowrap">{formatWeight(c.pos)}</Td>
                <Td r>
                  <Input num inputMode="decimal" className={kgInput} aria-label={`Cân thực ${c.p.name}`} value={c.r.actual} placeholder="kg" onChange={(e) => set(c.p.id, { actual: e.target.value.replace(/[^\d.,]/g, '') })} />
                </Td>
                <Td r className={clsx('whitespace-nowrap', c.filled && shrinkTone(c.pct))}>
                  {!c.filled ? (
                    <span className="text-muted">Chưa cân</span>
                  ) : (
                    <>
                      {diff > 0 ? 'Hụt ' : diff < 0 ? 'Thừa ' : ''}
                      {formatWeight(Math.abs(diff))}
                      {c.ins > 0 ? ` (${formatPermille(c.pct)})` : ''}
                    </>
                  )}
                </Td>
                <Td r>
                  <Input
                    num
                    inputMode="decimal"
                    className={kgInput}
                    aria-label={`Bỏ đi ${c.p.name}`}
                    value={c.r.discard ?? (c.filled ? gramsToKg(c.discard) : '')}
                    placeholder="0"
                    onChange={(e) => set(c.p.id, { discard: e.target.value.replace(/[^\d.,]/g, '') })}
                  />
                </Td>
                <Td r className="whitespace-nowrap font-semibold">{c.filled ? formatWeight(c.keep) : '—'}</Td>
              </tr>
            );
          })}
        </tbody>
      </Table>
      <Field label="Ghi chú">
        <Input value={note} maxLength={300} placeholder="Bắt buộc nếu chênh lệch trên 5%" onChange={(e) => setNote(e.target.value)} />
      </Field>
      <Field label="Ảnh phần thịt bỏ cuối ngày (bắt buộc nếu có bỏ)">
        <PhotoInput value={photo} onChange={setPhoto} label="Chụp ảnh phần bỏ" />
      </Field>
      {anyDiscard && !photo ? <InfoBox tone="warn">Có phần bỏ đi → phải chụp ảnh trước khi chốt.</InfoBox> : null}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span>
          Đã cân <b>{filledN}/{calc.length}</b> mặt hàng
        </span>
        <Button variant="primary" disabled={!valid || m.isPending} onClick={() => m.mutate()}>
          Xác nhận chốt kho
        </Button>
      </div>
    </Panel>
  );
}

/** Màu theo mức hao hụt (inventory.md): < 5% bình thường, 5–10% vàng, > 10% đỏ. Lệch âm (thừa) xét theo trị tuyệt đối. */
function shrinkTone(permille: number) {
  const a = Math.abs(permille);
  return a > 100 ? 'text-danger font-semibold' : a >= 50 ? 'text-warn font-semibold' : '';
}

/** CMP-M-07 ShrinkageRow: tên · thanh có nhãn % · tồn POS · tồn thực. */
function ShrinkRow({ name, pos, actual, pct }: { name: string; pos: number; actual: number; pct: number }) {
  const a = Math.abs(pct);
  const w = Math.min(100, a / 1.5);
  return (
    <div className="flex items-center gap-3 py-2">
      <span className="w-24 shrink-0 font-semibold">{name}</span>
      <div className="relative h-5 flex-1 overflow-hidden rounded bg-surface-2">
        <div className={clsx('h-full', a > 100 ? 'bg-danger' : a >= 50 ? 'bg-warn' : 'bg-accent')} style={{ width: `${w}%` }} />
        <span className="absolute inset-0 flex items-center px-2 text-xs font-semibold">{formatPermille(pct)}</span>
      </div>
      <span className="w-24 text-right text-sm text-muted">Máy {formatWeight(pos)}</span>
      <span className="w-24 text-right text-sm">Thực {formatWeight(actual)}</span>
    </div>
  );
}

// ---------------------------------------------------------------- Hao hụt theo ngày

/**
 * Hao hụt theo ngày (inventory.md "Bảng hao hụt theo ngày"): ma trận mặt hàng × ngày như Bảng lương,
 * kỳ 7 / 30 ngày, cột TB, ô tô nền theo mức; 0% từ 3 ngày liền → viền "đáng ngờ".
 */
function ShrinkTable({ products }: { products: Product[] }) {
  const [n, setN] = useState<7 | 30>(7);
  const q = useQuery({ queryKey: ['stock-shrink', n], queryFn: () => api<{ items: ShrinkItem[] }>('GET', `/stock/shrink?days=${n}`) });
  const day = today();
  const days = daysBetween(addDays(day, -(n - 1)), day);
  const cell = (pid: string, d: string) => q.data?.items.find((x) => x.product_id === pid && x.day === d);
  return (
    <Panel
      title="Hao hụt theo ngày"
      why={[
        'Xem hao hụt nhiều ngày để thấy xu hướng, không kết luận từ một ngày lẻ.',
        'Heo quay 3–4% mỗi ngày là bình thường. Có ngày 7,8% (ô vàng) → xem ai trực. Ngày nào cũng đúng 0% → có thể không cân thật.',
      ]}
      note="Hao hụt = số máy tính còn − số cân thực, chia cho lượng nhập trong ngày. Số âm là cân thừa. Rê chuột vào ô để xem số cân."
      action={<Seg className="flex-none" value={String(n)} onChange={(v) => setN(v === '30' ? 30 : 7)} options={[{ value: '7', label: '7 ngày' }, { value: '30', label: '30 ngày' }]} />}
    >
      {q.isLoading ? (
        <EmptyState>Đang tải…</EmptyState>
      ) : !q.data?.items.length ? (
        <EmptyState>Chưa có dữ liệu chốt kho {n} ngày qua</EmptyState>
      ) : (
        <Table min={170 + days.length * 60 + 80}>
          <thead>
            <tr>
              <Th sticky className="min-w-[140px]">Mặt hàng</Th>
              {days.map((d) => (
                <DayTh key={d} day={d} today={day} />
              ))}
              <Th r>TB</Th>
            </tr>
          </thead>
          <tbody>
            {products.map((p) => {
              const list = days.map((d) => cell(p.id, d));
              const valid = list.filter((c): c is ShrinkItem => !!c && c.in_qty > 0);
              const avg = valid.length ? Math.round(valid.reduce((a, c) => a + c.variance_pct, 0) / valid.length) : null;
              // 0% từ 3 ngày chốt liền trở lên → đáng ngờ.
              const zeroStreak = new Set<string>();
              let run: string[] = [];
              for (const c of list) {
                if (c && c.in_qty > 0 && c.variance_pct === 0) run.push(c.day);
                else if (c) run = [];
                if (run.length >= 3) run.forEach((d) => zeroStreak.add(d));
              }
              return (
                <tr key={p.id}>
                  <Td sticky className="font-semibold">{p.name}</Td>
                  {list.map((c, i) => {
                    const d = days[i]!;
                    const a = c ? Math.abs(c.variance_pct) : 0;
                    const has = !!c && c.in_qty > 0;
                    return (
                      <Td
                        key={d}
                        r
                        className={clsx(
                          '!px-1 text-center tabular-nums whitespace-nowrap',
                          has && a > 100 && '!bg-danger-soft font-bold text-danger',
                          has && a >= 50 && a <= 100 && '!bg-warn-soft font-semibold text-warn',
                          has && a < 50 && 'text-accent',
                          zeroStreak.has(d) && '!text-muted outline-dashed outline-1 -outline-offset-4 outline-[var(--muted)]',
                        )}
                        title={c ? `Máy ${formatWeight(c.pos)} · Cân ${formatWeight(c.actual)} · Nhập ${formatWeight(c.in_qty)}${c.note ? ` · ${c.note}` : ''}${zeroStreak.has(d) ? ' · 0% nhiều ngày liền: đáng ngờ' : ''}` : undefined}
                      >
                        {c ? (has ? formatPermille(c.variance_pct) : '—') : ''}
                      </Td>
                    );
                  })}
                  <Td r className={clsx('whitespace-nowrap font-bold', avg !== null && shrinkTone(avg))}>{avg === null ? '—' : formatPermille(avg)}</Td>
                </tr>
              );
            })}
          </tbody>
        </Table>
      )}
      <div className="flex flex-wrap gap-x-5 gap-y-1 border-t border-line pt-2 text-xs">
        <span className="text-accent">Dưới 5%: bình thường</span>
        <span className="rounded bg-warn-soft px-1 text-warn">5–10%: kiểm tra định lượng chặt</span>
        <span className="rounded bg-danger-soft px-1 text-danger">Trên 10%: có vấn đề (thất thoát)</span>
        <span className="text-muted outline-dashed outline-1 outline-[var(--muted)] px-1">0% nhiều ngày liền: đáng ngờ (có thể cân khống)</span>
      </div>
    </Panel>
  );
}

// ---------------------------------------------------------------- Danh mục & ngưỡng · Gợi ý quay

/**
 * Danh mục & ngưỡng (theo prototype stkDM): kg mỗi con, ngưỡng sắp hết, giữ qua đêm, giá vốn/kg (chỉ Chủ).
 * Chủ: [+ Thêm mặt hàng], [Sửa], [Ngưng]/[Bán lại]. QL: [Sửa] tên, ngưỡng, giữ qua đêm. Mọi thay đổi ghi nhật ký (EP-33d).
 */
function Catalog({ products }: { products: Product[] }) {
  const qc = useQueryClient();
  const owner = useManage((s) => s.session?.staff.base === 'owner');
  const canEdit = useManage((s) => s.session?.staff.base === 'owner' || s.session?.staff.base === 'manager');
  const [edit, setEdit] = useState<Product | 'new' | null>(null);
  const off = useMutation({
    mutationFn: (p: Product) => api('PATCH', `/stock/products/${p.id}`, { off: !p.off }),
    onSuccess: () => void qc.invalidateQueries({ queryKey: ['stock'] }),
    onError: (e) => toast(errorMessage(e), 'danger'),
  });
  return (
    <Panel
      title="Danh mục thành phẩm"
      note={`Quy đổi kg mỗi con, ngưỡng báo sắp hết, có giữ qua đêm không.${owner ? '' : ' Giá vốn, thêm và ngưng mặt hàng do chủ cửa hàng làm.'}`}
      action={owner ? <Button variant="primary" onClick={() => setEdit('new')}>+ Thêm mặt hàng</Button> : null}
    >
      <Table min={640}>
        <thead>
          <tr>
            <Th>Mặt hàng</Th>
            <Th r>Kg mỗi con</Th>
            <Th r>Báo sắp hết khi còn</Th>
            <Th>Giữ qua đêm</Th>
            {owner ? <Th r>Giá vốn / kg</Th> : null}
            <Th>Trạng thái</Th>
            {canEdit ? <Th r>Thao tác</Th> : null}
          </tr>
        </thead>
        <tbody>
          {products.map((p) => (
            <tr key={p.id}>
              <Td className="font-semibold">{p.name}</Td>
              <Td r className={p.per_con ? '' : 'text-muted'}>{p.per_con ? formatWeight(p.per_con) : 'Bán theo kg'}</Td>
              <Td r>{formatWeight(p.low)}</Td>
              <Td>{p.keep ? 'Có' : 'Không'}</Td>
              {owner ? <Td r>{p.cost != null ? formatVnd(p.cost) : '—'}</Td> : null}
              <Td>{p.off ? <Pill tone="served">Ngưng</Pill> : <Pill tone="ready">Đang bán</Pill>}</Td>
              {canEdit ? (
                <Td r>
                  <div className="flex justify-end gap-1.5">
                    <Button size="sm" onClick={() => setEdit(p)}>Sửa</Button>
                    {owner ? (
                      <Button size="sm" variant={p.off ? 'default' : 'danger'} disabled={off.isPending} onClick={() => off.mutate(p)}>
                        {p.off ? 'Bán lại' : 'Ngưng'}
                      </Button>
                    ) : null}
                  </div>
                </Td>
              ) : null}
            </tr>
          ))}
        </tbody>
      </Table>
      <Foot>Mọi thay đổi được ghi vào nhật ký kiểm soát. Thêm mặt hàng mới thì nhớ tạo món bán trong Menu.</Foot>
      {edit ? <ProductForm p={edit === 'new' ? null : edit} owner={owner} onClose={() => setEdit(null)} /> : null}
    </Panel>
  );
}

function ProductForm({ p, owner, onClose }: { p: Product | null; owner: boolean; onClose: () => void }) {
  const qc = useQueryClient();
  const [name, setName] = useState(p?.name ?? '');
  const [perCon, setPerCon] = useState(p?.per_con ? gramsToKg(p.per_con) : '');
  const [low, setLow] = useState(p ? gramsToKg(p.low) : '');
  const [keep, setKeep] = useState(p?.keep ?? false);
  const [cost, setCost] = useState(p?.cost != null ? String(p.cost) : '');
  const m = useMutation({
    mutationFn: () => {
      const b: Record<string, unknown> = { name: name.trim(), low: kgToGrams(low), keep };
      if (owner || !p) b.per_con = /\d/.test(perCon) ? kgToGrams(perCon) : null;
      if (owner) b.cost = Number(cost.replace(/\D/g, '')) || 0;
      return p ? api('PATCH', `/stock/products/${p.id}`, b) : api('POST', '/stock/products', b);
    },
    onSuccess: () => {
      toast(p ? 'Đã lưu' : 'Đã thêm mặt hàng');
      void qc.invalidateQueries({ queryKey: ['stock'] });
      onClose();
    },
    onError: (e) => toast(errorMessage(e), 'danger'),
  });
  return (
    <Modal
      title={p ? `Sửa ${p.name}` : 'Thêm mặt hàng thành phẩm'}
      onClose={onClose}
      footer={
        <Button variant="primary" block disabled={!name.trim() || m.isPending} onClick={() => m.mutate()}>
          {p ? 'Lưu' : 'Thêm mặt hàng'}
        </Button>
      }
    >
      <div className="flex flex-col gap-3">
        <Field label="Tên"><Input value={name} placeholder="VD: Xá xíu" maxLength={60} onChange={(e) => setName(e.target.value)} /></Field>
        <div className="grid grid-cols-2 gap-2 max-[520px]:grid-cols-1">
          <Field label={`Kg mỗi con (bỏ trống nếu bán theo kg)${!owner && p ? ' · chỉ chủ sửa' : ''}`}>
            <Input inputMode="decimal" value={perCon} disabled={!owner && !!p} onChange={(e) => setPerCon(e.target.value)} />
          </Field>
          <Field label="Báo sắp hết khi còn (kg)"><Input inputMode="decimal" value={low} onChange={(e) => setLow(e.target.value)} /></Field>
        </div>
        <label className="flex items-center gap-2">
          <input type="checkbox" checked={keep} onChange={(e) => setKeep(e.target.checked)} />
          <span>Được giữ bán sang hôm sau</span>
        </label>
        {owner ? <Field label="Giá vốn mỗi kg (₫)"><Input inputMode="numeric" value={cost} onChange={(e) => setCost(e.target.value)} /></Field> : null}
      </div>
    </Modal>
  );
}

interface SuggestResp {
  day: string;
  based_on: string;
  items: Array<{ product_id: string; name: string; grams: number; con: number | null; sold_last_week?: number; notes: string[] }>;
}
const useSuggest = () => useQuery({ queryKey: ['stock-suggest'], queryFn: () => api<SuggestResp>('GET', '/stock/suggest') });
const weekdayOf = (day: string) => WEEKDAY[new Date(`${day}T00:00:00`).getDay()];

/** Tiêu đề "Gợi ý quay ngày mai (Thứ X)" — dùng cả ở Tổng quan của QL. */
export function useSuggestTitle() {
  const q = useSuggest();
  return `Gợi ý quay ngày mai${q.data ? ` (${weekdayOf(q.data.day)})` : ''}`;
}

/** Thẻ "Gợi ý quay ngày mai (Thứ X)" nửa chiều rộng như prototype. */
function SuggestCard() {
  const title = useSuggestTitle();
  return (
    <div className="col-span-12 flex min-[901px]:col-span-6 [&>section]:flex-1">
      <Panel title={title}>
        <Suggest />
      </Panel>
    </div>
  );
}

/** Gợi ý quay ngày mai (inventory.md). Dùng cả ở Tổng quan. */
export function Suggest() {
  const q = useSuggest();
  if (q.isLoading) return <EmptyState>Đang tải…</EmptyState>;
  if (!q.data) return <EmptyState>Không tải được gợi ý</EmptyState>;
  // Dòng phụ như prototype: "≈ 23,6 kg · Thứ 2 tuần trước bán 20,5 kg · hết sớm → +15%".
  const wd = weekdayOf(q.data.based_on);
  return (
    <div className="flex flex-col">
      {q.data.items.map((i) => {
        const sub = [i.con != null ? `≈ ${formatWeight(i.grams)}` : null, i.sold_last_week ? `${wd} tuần trước bán ${formatWeight(i.sold_last_week)}` : null, ...i.notes].filter(Boolean);
        return (
          <div key={i.product_id} className="flex items-start justify-between gap-3 border-b border-line py-2.5 last:border-b-0">
            <div className="flex min-w-0 flex-col gap-0.5">
              <b>{i.name}</b>
              {sub.length ? <span className="text-xs text-muted">{sub.join(' · ')}</span> : null}
            </div>
            <b className="whitespace-nowrap font-display text-lg text-accent">{i.con != null ? `${i.con} con` : formatWeight(i.grams)}</b>
          </div>
        );
      })}
    </div>
  );
}

// ---------------------------------------------------------------- Lịch sử kho

const HIST_TYPES = [
  { value: 'all', label: 'Tất cả' },
  { value: 'in', label: 'Nhập lò' },
  { value: 'out', label: 'Bỏ · NV ăn' },
  { value: 'count', label: 'Chốt kho' },
  { value: 'ingredient', label: 'Nguyên liệu' },
] as const;
type HistType = (typeof HIST_TYPES)[number]['value'];

function History({ products, product, onProduct }: { products: Product[]; product: string | null; onProduct: (id: string | null) => void }) {
  const qc = useQueryClient();
  const me = useManage((s) => s.session);
  const [from, setFrom] = useState(today);
  const [to, setTo] = useState(today);
  const [type, setType] = useState<HistType>('all');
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
  const items = (q.data?.items ?? []).filter((l) => !product || l.product_id === product);
  const pname = product ? products.find((p) => p.id === product)?.name ?? product : null;
  const dd = (s: string) => `${s.slice(8, 10)}/${s.slice(5, 7)}`;
  const title = from === to && to === today() ? 'Lịch sử kho hôm nay' : multiDay ? `Lịch sử kho ${dd(from)} – ${dd(to)}` : `Lịch sử kho ngày ${dd(to)}`;
  return (
    <Panel
      title={title}
      note="Mọi lần nhập, bỏ, chốt kho. Phiếu không bị xóa: sửa hoặc hủy đều ghi người làm và lý do."
      action={
        <div className="flex flex-wrap gap-1.5">
          {HIST_TYPES.map((t) => (
            <Chip key={t.value} active={type === t.value} onClick={() => setType(t.value)}>
              {t.label}
            </Chip>
          ))}
        </div>
      }
    >
      <div className="flex flex-wrap items-center gap-2 text-sm">
        <span className="text-muted">Từ</span>
        <Input type="date" className="!min-h-[36px] !w-auto text-base" aria-label="Từ ngày" value={from} max={to} onChange={(e) => e.target.value && setFrom(e.target.value)} />
        <span className="text-muted">đến</span>
        <Input type="date" className="!min-h-[36px] !w-auto text-base" aria-label="Đến ngày" value={to} min={from} onChange={(e) => e.target.value && setTo(e.target.value)} />
        {pname ? (
          <Button size="sm" onClick={() => onProduct(null)}>
            Mặt hàng: {pname} ×
          </Button>
        ) : null}
      </div>
      {q.isLoading ? <EmptyState>Đang tải…</EmptyState> : null}
      {q.data && !items.length ? <EmptyState>Không có phiếu kho</EmptyState> : null}
      {items.length ? (
        <Table min={820}>
          <thead>
            <tr>
              <Th>Giờ</Th>
              <Th>Mặt hàng</Th>
              <Th>Loại</Th>
              <Th r>Số lượng</Th>
              <Th>Người làm</Th>
              <Th>Ghi chú</Th>
              <Th r>Thao tác</Th>
            </tr>
          </thead>
          <tbody>
            {items.map((l) => {
              const edited = !!l.edit_of;
              const superseded = l.void && (l.void_reason ?? '').startsWith('Đã sửa');
              const t = Date.parse(l.created_at);
              const plus = l.type === 'in' || l.type === 'ing_in';
              const neutral = l.type === 'count' || l.type === 'ing_count';
              return (
                <tr key={l.id} className={clsx(l.void && 'text-muted')}>
                  <Td className="whitespace-nowrap">
                    {multiDay ? `${formatDateTime(t).slice(0, 5)} ` : ''}
                    {formatClock(t)}
                  </Td>
                  <Td className={clsx('font-semibold', l.void && 'line-through')}>
                    {isIng(l.type) ? (
                      l.product_name
                    ) : (
                      <button type="button" className="font-semibold hover:underline" title="Chỉ xem mặt hàng này" onClick={() => onProduct(l.product_id)}>
                        {l.product_name}
                      </button>
                    )}
                  </Td>
                  <Td className={clsx(l.void && 'line-through')}>{LOG_LABEL[l.type] ?? l.type}</Td>
                  <Td r className={clsx('whitespace-nowrap', l.void ? 'line-through' : edited ? 'text-warn' : plus ? 'text-accent' : neutral ? '' : 'text-danger')}>
                    {edited && l.old_qty != null ? `${formatWeight(l.old_qty)} → ` : ''}
                    {plus ? '+' : neutral ? '' : '−'}
                    {isIng(l.type) ? ingQty(l.qty, l.unit) : formatWeight(l.qty)}
                    {l.con ? <span className="text-xs text-muted"> ({l.con} con)</span> : null}
                  </Td>
                  <Td>{l.staff_name}</Td>
                  <Td className="text-muted">
                    {l.reason ? <div className={clsx(edited && 'text-warn')}>{l.reason}</div> : null}
                    <div className="flex flex-wrap items-center gap-1 text-xs">
                      {l.approved_name ? <span>duyệt: {l.approved_name}</span> : null}
                      {edited ? <Pill tone="low">Đã sửa</Pill> : null}
                      {l.void ? (
                        <span>
                          {superseded ? 'Bản cũ (đã sửa)' : 'Đã hủy'}
                          {l.voided_name ? ` bởi ${l.voided_name}` : ''}
                          {l.void_reason && !superseded ? `: ${l.void_reason}` : ''}
                        </span>
                      ) : null}
                      {l.pending ? <Pill tone="low">{l.pending === 'stock_edit' ? 'Chờ duyệt sửa' : 'Chờ duyệt hủy'}</Pill> : null}
                    </div>
                  </Td>
                  <Td r>
                    <div className="flex justify-end gap-1.5">
                      {modifiable(l) && canEdit ? (
                        <Button size="sm" onClick={() => setAction({ kind: 'edit', log: l })}>
                          Sửa
                        </Button>
                      ) : null}
                      {modifiable(l) && canVoid ? (
                        <Button size="sm" variant="danger" onClick={() => setAction({ kind: 'void', log: l })}>
                          Hủy phiếu
                        </Button>
                      ) : null}
                    </div>
                  </Td>
                </tr>
              );
            })}
          </tbody>
        </Table>
      ) : null}
      <Foot>Quản lý sửa, hủy được phiếu của mình trong {LIMITS.STOCK_EDIT_MINUTES} phút; chủ sửa, hủy mọi phiếu. Phiếu chốt kho không sửa được. Bán hàng tự trừ theo từng đơn.</Foot>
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
    </Panel>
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
