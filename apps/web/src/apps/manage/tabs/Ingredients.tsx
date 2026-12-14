/**
 * Nguyên liệu (features/ingredients.md, ui/management-panel.md "Nguyên liệu"):
 * Bố cục theo prototype: kỳ Ngày/Tuần/Tháng · [Kiểm kê] [+ Nhập hàng] · bảng tồn (Đầu kỳ | + Nhập vào | ± Kiểm kê | = Cuối kỳ | Đủ dùng)
 * · Phiếu nhập trong kỳ · Nợ NCC.
 * Không có định mức/tự trừ khi bán (mở rộng sau). API: EP-35 /ingredients/* (QL + Chủ).
 * Số lượng: phần nghìn của đơn vị (1,5 kg = 1500).
 */
import { useMutation, useQuery, useQueryClient, type UseQueryResult } from '@tanstack/react-query';
import clsx from 'clsx';
import { useState, type ReactNode } from 'react';
import { businessDate, formatClock, formatVnd, LIMITS, uuidv7 } from '@pos/shared';
import { Button, EmptyState, Field, InfoBox, Input, Modal, Pill, Seg, Switch, toast } from '../../../design-system/components';
import { api, errorMessage } from '../../../shared/api';
import { Panel } from '../sections/Panel';
import { DayTh, daysBetween, Table, Td, Th } from '../sections/stock/table';
import { useManage } from '../session';
import { PhotoButton, PhotoField } from './PhotoField';
import { VoidModal } from './RawMeat';

interface Ing {
  id: string;
  name: string;
  unit: string;
  stock: number;
  low: number;
  cost?: number;
  off: boolean;
  open: number;
  added: number;
  adjusted: number;
  close: number;
  avg_daily: number | null;
  days_left: number | null;
  need_buy: boolean;
  urgent: boolean;
}
interface Batch {
  batch_id: string;
  day: string;
  created_at: string;
  supplier: string;
  payment: 'cash' | 'bank' | 'debt';
  paid: boolean;
  photo: string | null;
  staff_name: string | null;
  total: number;
  void: boolean;
  void_reason: string | null;
  voided_name: string | null;
  approval: { status: string; decided_name: string | null } | null;
  lines: Array<{ id: string; ingredient_id: string; name: string; unit: string; qty: number; unit_price: number; total: number }>;
}

const nf = new Intl.NumberFormat('vi-VN', { maximumFractionDigits: 3 });
/** Phần nghìn → số hiển thị: 1500 → "1,5". */
const fq = (n: number) => nf.format(n / 1000);
/** "1,5" → 1500. */
const pq = (s: string) => Math.round(Number(s.replace(',', '.')) * 1000) || 0;
const decimal = (v: string) => v.replace(/[^\d.,]/g, '');
const digits = (v: string) => v.replace(/\D/g, '');
const dm = (day: string) => `${day.slice(8, 10)}/${day.slice(5, 7)}`;
const PAY_LABEL: Record<Batch['payment'], string> = { cash: 'Tiền két', bank: 'Chuyển khoản', debt: 'Ghi nợ' };
const APPROVAL_LABEL: Record<string, string> = { pending: 'Chờ chủ duyệt', approved: 'Chủ đã duyệt', rejected: 'Chủ từ chối', expired: 'Hết hạn duyệt' };

type Period = 'day' | 'week' | 'month';

/** Ngày "YYYY-MM-DD" ± n ngày (lịch, không phụ thuộc múi giờ máy). */
const addDays = (day: string, n: number) => {
  const d = new Date(`${day}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};
const minDay = (a: string, b: string) => (a < b ? a : b);

/** Kỳ xem: Ngày = 1 ngày; Tuần = thứ 2 → chủ nhật; Tháng = ngày 1 → cuối tháng (không quá hôm nay). */
function rangeOf(period: Period, anchor: string, today: string) {
  if (period === 'day') return { from: anchor, to: anchor };
  if (period === 'week') {
    const wd = (new Date(`${anchor}T00:00:00Z`).getUTCDay() + 6) % 7;
    const from = addDays(anchor, -wd);
    return { from, to: minDay(addDays(from, 6), today) };
  }
  const from = `${anchor.slice(0, 8)}01`;
  const next = new Date(`${from}T00:00:00Z`);
  next.setUTCMonth(next.getUTCMonth() + 1);
  return { from, to: minDay(addDays(next.toISOString().slice(0, 10), -1), today) };
}
function shiftAnchor(period: Period, anchor: string, dir: 1 | -1) {
  if (period === 'day') return addDays(anchor, dir);
  if (period === 'week') return addDays(anchor, 7 * dir);
  const d = new Date(`${anchor.slice(0, 8)}01T00:00:00Z`);
  d.setUTCMonth(d.getUTCMonth() + dir);
  return d.toISOString().slice(0, 10);
}

export default function Ingredients() {
  const qc = useQueryClient();
  const today = businessDate(Date.now());
  const [period, setPeriod] = useState<Period>('day');
  const [anchor, setAnchor] = useState(today);
  const { from, to } = rangeOf(period, anchor, today);
  const [checking, setChecking] = useState(false);
  const q = useQuery({ queryKey: ['ing', from, to], queryFn: () => api<{ items: Ing[]; debt_total: number }>('GET', `/ingredients?from=${from}&to=${to}`) });
  const buys = useQuery({ queryKey: ['ing-buys', from, to], queryFn: () => api<{ items: Batch[] }>('GET', `/ingredients/purchases?from=${from}&to=${to}`) });
  const [modal, setModal] = useState<'buy' | 'new' | null>(null);
  const [edit, setEdit] = useState<Ing | null>(null);
  const refresh = () => void qc.invalidateQueries({ queryKey: ['ing'] });
  if (q.isLoading) return <EmptyState>Đang tải…</EmptyState>;
  if (!q.data) return <EmptyState>{q.error ? errorMessage(q.error) : 'Không tải được nguyên liệu'}</EmptyState>;
  const items = q.data.items;
  const active = items.filter((i) => !i.off);
  const needBuy = active.filter((i) => i.need_buy || i.urgent).length;
  const okBuys = (buys.data?.items ?? []).filter((b) => !b.void);
  const label =
    period === 'day' ? `${anchor === today ? 'Hôm nay · ' : ''}${dm(anchor)}` : period === 'week' ? `${dm(from)} – ${dm(to)}` : `Tháng ${anchor.slice(5, 7)}/${anchor.slice(0, 4)}`;
  const nextDisabled = to >= today;
  return (
    <div className="flex flex-col gap-3.5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <Seg className="flex-none" value={period} onChange={(v) => (setPeriod(v), setAnchor(today))} options={[{ value: 'day', label: 'Ngày' }, { value: 'week', label: 'Tuần' }, { value: 'month', label: 'Tháng' }]} />
          <Button size="sm" aria-label="Kỳ trước" onClick={() => setAnchor(shiftAnchor(period, anchor, -1))}>‹</Button>
          <b className="min-w-[130px] text-center">{label}</b>
          <Button size="sm" aria-label="Kỳ sau" disabled={nextDisabled} onClick={() => setAnchor(minDay(shiftAnchor(period, anchor, 1), today))}>›</Button>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button onClick={() => setChecking(!checking)}>{checking ? 'Xem bảng tồn' : 'Kiểm kê'}</Button>
          <Button variant="primary" disabled={!active.length} onClick={() => setModal('buy')}>+ Nhập hàng</Button>
        </div>
      </div>
      <div className="flex flex-wrap gap-x-5 gap-y-1 text-sm text-muted">
        <span>
          Tiền nhập <b className="text-fg">{formatVnd(okBuys.reduce((n, b) => n + b.total, 0))}</b> · {okBuys.length} phiếu
        </span>
        {needBuy ? (
          <span className="text-warn">
            <b>{needBuy}</b> nguyên liệu dưới mức tối thiểu
          </span>
        ) : null}
        {q.data.debt_total > 0 ? (
          <span className="text-danger">
            Đang nợ nhà cung cấp <b>{formatVnd(q.data.debt_total)}</b>
          </span>
        ) : null}
      </div>
      {checking ? (
        <Panel title="Kiểm kê nguyên liệu" note="Đếm/cân từng loại, gõ số thực tế. Chênh lệch = máy tính còn − thực tế.">
          <Check items={active} onDone={refresh} />
        </Panel>
      ) : (
        <section className="flex min-w-0 flex-col gap-3 rounded border border-line bg-surface p-4">
          {period === 'day' || !items.length ? (
            <StockTable items={items} onEdit={setEdit} onSeeded={refresh} />
          ) : (
            <IngMatrix items={items} from={from} to={to} today={today} batches={buys.data?.items ?? []} onEdit={setEdit} />
          )}
          <div className="flex flex-wrap items-center gap-x-4 gap-y-2 border-t border-line pt-2.5 text-xs text-muted">
            <b className="text-fg">Cuối kỳ = Đầu kỳ + Nhập ± Kiểm kê</b>
            <span>“Đủ dùng” = Cuối kỳ ÷ lượng dùng TB/ngày (tính từ các lần kiểm kê) — cần ít nhất 1 lần kiểm kê.</span>
            <Button size="sm" onClick={() => setModal('new')}>+ Thêm nguyên liệu</Button>
          </div>
        </section>
      )}
      <Panel title={`Phiếu nhập · ${label}`}>
        <Buys q={buys} onChanged={refresh} />
      </Panel>
      <Panel title="Nợ nhà cung cấp" note="Phiếu ghi nợ chưa trả. Trả nợ: máy tự ghi khoản chi vào Sổ chi hôm nay.">
        <Debts onChanged={refresh} />
      </Panel>
      {modal === 'buy' ? <BuyForm items={active} onClose={() => setModal(null)} onDone={() => (setModal(null), refresh(), void qc.invalidateQueries({ queryKey: ['ing-buys'] }))} /> : null}
      {modal === 'new' || edit ? (
        <IngForm
          ing={edit}
          onClose={() => (setModal(null), setEdit(null))}
          onDone={() => {
            setModal(null);
            setEdit(null);
            refresh();
          }}
        />
      ) : null}
    </div>
  );
}

function StockTable({ items, onEdit, onSeeded }: { items: Ing[]; onEdit: (i: Ing) => void; onSeeded: () => void }) {
  const seed = useMutation({
    mutationFn: () => api('POST', '/ingredients/defaults', {}),
    onSuccess: () => (toast('Đã tạo danh sách mặc định'), onSeeded()),
    onError: (e) => toast(errorMessage(e), 'danger'),
  });
  if (!items.length) {
    return (
      <div className="flex flex-col items-center gap-3 py-6">
        <EmptyState>Chưa có nguyên liệu</EmptyState>
        <Button disabled={seed.isPending} onClick={() => seed.mutate()}>Tạo danh sách mặc định (gạo, rau, nước mắm…)</Button>
      </div>
    );
  }
  return (
    <Table min={760}>
      <thead>
        <tr>
          <Th>Nguyên liệu</Th>
          <Th r>Đầu kỳ</Th>
          <Th r>+ Nhập vào</Th>
          <Th r>± Kiểm kê</Th>
          <Th r>= Cuối kỳ</Th>
          <Th r>Đủ dùng</Th>
          <Th r>Tối thiểu</Th>
          <Th />
        </tr>
      </thead>
      <tbody>
        {items.map((i) => (
          <tr key={i.id} className={clsx(i.off && 'text-muted')}>
            <Td>
              <span className={clsx('font-semibold', i.off && 'line-through')}>{i.name}</span>
              {i.urgent ? <Pill tone="danger" className="ml-1.5">Mua ngay</Pill> : i.need_buy ? <Pill tone="low" className="ml-1.5">Cần mua</Pill> : null}
              {i.off ? <Pill tone="stock" className="ml-1.5">Đã tắt</Pill> : null}
            </Td>
            <Td r className="whitespace-nowrap">{fq(i.open)} {i.unit}</Td>
            <Td r className={clsx('whitespace-nowrap', i.added ? 'font-semibold text-accent' : 'text-muted')}>{i.added ? `+${fq(i.added)} ${i.unit}` : '—'}</Td>
            <Td r className={clsx('whitespace-nowrap', i.adjusted < 0 ? 'font-semibold text-danger' : i.adjusted > 0 ? 'text-accent' : 'text-muted')}>
              {i.adjusted ? `${i.adjusted > 0 ? '+' : ''}${fq(i.adjusted)} ${i.unit}` : '—'}
            </Td>
            <Td r className="whitespace-nowrap font-bold">{fq(i.close)} {i.unit}</Td>
            <Td r className={clsx('whitespace-nowrap', i.urgent ? 'font-semibold text-danger' : i.need_buy ? 'font-semibold text-warn' : '')}>
              {i.days_left === null ? <span className="text-muted">—</span> : `~${nf.format(i.days_left)} ngày`}
            </Td>
            <Td r className="whitespace-nowrap text-muted">{fq(i.low)} {i.unit}</Td>
            <Td r>
              <Button size="sm" onClick={() => onEdit(i)}>Sửa</Button>
            </Td>
          </tr>
        ))}
      </tbody>
    </Table>
  );
}

/**
 * Kỳ Tuần / Tháng (ingredients.md "Cột hiện trên bảng nguyên liệu"): ma trận như Bảng lương —
 * Đầu kỳ | mỗi ngày: + nhập (xanh) / ± kiểm kê (đỏ nếu hụt) | Cuối kỳ | Đủ dùng; hàng cuối Tiền nhập.
 */
function IngMatrix({ items, from, to, today, batches, onEdit }: { items: Ing[]; from: string; to: string; today: string; batches: Batch[]; onEdit: (i: Ing) => void }) {
  const days = daysBetween(from, to);
  const checks = useQuery({
    queryKey: ['ing-checks', from, to],
    queryFn: () => api<{ items: Array<{ day: string; ingredient_id: string; diff: number; system_qty: number; actual_qty: number; staff_name: string | null }> }>('GET', `/ingredients/checks?from=${from}&to=${to}`),
  });
  const ok = batches.filter((b) => !b.void);
  const added = new Map<string, number>();
  const price = new Map<string, string[]>();
  for (const b of ok)
    for (const l of b.lines) {
      const k = `${l.ingredient_id}|${b.day}`;
      added.set(k, (added.get(k) ?? 0) + l.qty);
      price.set(k, [...(price.get(k) ?? []), `${b.supplier}: ${fq(l.qty)} ${l.unit} × ${formatVnd(l.unit_price)}`]);
    }
  const adj = new Map<string, { v: number; tip: string }>();
  for (const c of checks.data?.items ?? []) {
    const k = `${c.ingredient_id}|${c.day}`;
    const cur = adj.get(k);
    adj.set(k, { v: (cur?.v ?? 0) - c.diff, tip: `Kiểm kê: máy ${fq(c.system_qty)}, thực tế ${fq(c.actual_qty)}${c.staff_name ? ` · ${c.staff_name}` : ''}` });
  }
  const money = (day: string) => ok.filter((b) => b.day === day).reduce((n, b) => n + b.total, 0);
  return (
    <Table min={360 + days.length * 58 + 260}>
      <thead>
        <tr>
          <Th sticky className="min-w-[150px]">Nguyên liệu</Th>
          <Th r>Đầu kỳ</Th>
          {days.map((d) => (
            <DayTh key={d} day={d} today={today} />
          ))}
          <Th r>Cuối kỳ</Th>
          <Th r>Đủ dùng</Th>
          <Th r>Tối thiểu</Th>
          <Th />
        </tr>
      </thead>
      <tbody>
        {items.map((i) => (
          <tr key={i.id} className={clsx(i.off && 'text-muted')}>
            <Td sticky>
              <span className={clsx('font-semibold', i.off && 'line-through')}>{i.name}</span>
              <span className="ml-1 text-xs text-muted">({i.unit})</span>
              {i.urgent ? <Pill tone="danger" className="ml-1.5">Mua ngay</Pill> : i.need_buy ? <Pill tone="low" className="ml-1.5">Cần mua</Pill> : null}
            </Td>
            <Td r className="whitespace-nowrap tabular-nums">{fq(i.open)}</Td>
            {days.map((d) => {
              const a = added.get(`${i.id}|${d}`) ?? 0;
              const c = adj.get(`${i.id}|${d}`);
              const tip = [...(price.get(`${i.id}|${d}`) ?? []), c?.tip].filter(Boolean).join('\n');
              return (
                <Td key={d} r className={clsx('!px-1 text-center text-sm tabular-nums leading-tight', d === today && 'bg-surface-2', c && c.v < 0 && '!bg-danger-soft')} title={tip || undefined}>
                  {a ? <div className="font-semibold text-accent">+{fq(a)}</div> : null}
                  {c && c.v !== 0 ? <div className={clsx('font-semibold', c.v < 0 ? 'text-danger' : 'text-info')}>{c.v > 0 ? '+' : ''}{fq(c.v)}</div> : c ? <div className="text-accent">✓</div> : null}
                  {!a && !c ? <span className="text-muted">·</span> : null}
                </Td>
              );
            })}
            <Td r className="whitespace-nowrap font-bold tabular-nums">{fq(i.close)}</Td>
            <Td r className={clsx('whitespace-nowrap', i.urgent ? 'font-semibold text-danger' : i.need_buy ? 'font-semibold text-warn' : '')}>
              {i.days_left === null ? <span className="text-muted">—</span> : `~${nf.format(i.days_left)} ngày`}
            </Td>
            <Td r className="whitespace-nowrap text-muted tabular-nums">{fq(i.low)}</Td>
            <Td r>
              <Button size="sm" onClick={() => onEdit(i)}>Sửa</Button>
            </Td>
          </tr>
        ))}
        <tr className="font-bold">
          <Td sticky>Tiền nhập</Td>
          <Td />
          {days.map((d) => {
            const v = money(d);
            return (
              <Td key={d} r className={clsx('!px-1 text-center text-xs tabular-nums', d === today && 'bg-surface-2')}>
                {v ? `${nf.format(Math.round(v / 1000))}k` : ''}
              </Td>
            );
          })}
          <Td r colSpan={4} className="whitespace-nowrap">{formatVnd(ok.reduce((n, b) => n + b.total, 0))}</Td>
        </tr>
      </tbody>
    </Table>
  );
}

function IngForm({ ing, onClose, onDone }: { ing: Ing | null; onClose: () => void; onDone: () => void }) {
  const owner = useManage((s) => s.session?.staff.base === 'owner');
  const [name, setName] = useState(ing?.name ?? '');
  const [unit, setUnit] = useState(ing?.unit ?? 'kg');
  const [low, setLow] = useState(ing ? fq(ing.low) : '');
  const [stock, setStock] = useState('');
  const [cost, setCost] = useState(ing?.cost != null ? String(ing.cost) : '');
  const [off, setOff] = useState(ing?.off ?? false);
  const m = useMutation({
    mutationFn: () => {
      const base = { name: name.trim(), unit: unit.trim(), low: pq(low), ...(owner ? { cost: Number(cost) || 0 } : {}) };
      if (ing) return api('PATCH', `/ingredients/${encodeURIComponent(ing.id)}`, { ...base, off });
      return api('POST', '/ingredients', { ...base, stock: pq(stock) });
    },
    onSuccess: () => (toast(ing ? 'Đã lưu' : 'Đã thêm nguyên liệu'), onDone()),
    onError: (e) => toast(errorMessage(e), 'danger'),
  });
  const valid = name.trim().length > 0 && unit.trim().length > 0;
  return (
    <Modal
      title={ing ? `Sửa · ${ing.name}` : 'Thêm nguyên liệu mới'}
      onClose={onClose}
      footer={
        <Button variant="primary" size="lg" block disabled={!valid || m.isPending} onClick={() => m.mutate()}>
          Lưu
        </Button>
      }
    >
      <div className="flex flex-col gap-3">
        <Field label="Tên">
          <Input autoFocus value={name} maxLength={60} onChange={(e) => setName(e.target.value)} />
        </Field>
        <Field label="Đơn vị">
          <Seg value={['kg', 'lít', 'lon'].includes(unit) ? unit : 'kg'} onChange={setUnit} options={[{ value: 'kg', label: 'kg' }, { value: 'lít', label: 'lít' }, { value: 'lon', label: 'lon' }]} />
        </Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label={`Mức tối thiểu (${unit})`}>
            <Input num inputMode="decimal" value={low} onChange={(e) => setLow(decimal(e.target.value))} />
          </Field>
          {!ing ? (
            <Field label={`Tồn ban đầu (${unit})`}>
              <Input num inputMode="decimal" value={stock} onChange={(e) => setStock(decimal(e.target.value))} />
            </Field>
          ) : null}
          {owner ? (
            <Field label={`Giá vốn ước (₫/${unit})`}>
              <Input num inputMode="numeric" value={cost} onChange={(e) => setCost(digits(e.target.value))} />
            </Field>
          ) : null}
        </div>
        {ing ? (
          <label className="flex min-h-[44px] items-center justify-between">
            <span>Tắt nguyên liệu (không dùng nữa)</span>
            <Switch checked={off} label="Tắt nguyên liệu" onChange={setOff} />
          </label>
        ) : null}
        {ing ? <div className="text-sm text-muted">Tồn kho không sửa ở đây — đổi qua Nhập hàng hoặc Kiểm kê.</div> : null}
      </div>
    </Modal>
  );
}

interface Line {
  key: string;
  ingredient_id: string;
  qty: string;
  price: string;
}

function BuyForm({ items, onClose, onDone }: { items: Ing[]; onClose: () => void; onDone: () => void }) {
  const owner = useManage((s) => s.session?.staff.base === 'owner');
  const [supplier, setSupplier] = useState('');
  const [payment, setPayment] = useState<Batch['payment']>('cash');
  const [photo, setPhoto] = useState<string | null>(null);
  const newLine = (): Line => ({ key: uuidv7(), ingredient_id: items[0]?.id ?? '', qty: '', price: '' });
  const [lines, setLines] = useState<Line[]>(() => [newLine()]);
  const calc = lines.map((l) => ({ ...l, q: pq(l.qty), p: Number(l.price) || 0 })).map((l) => ({ ...l, total: Math.round((l.q * l.p) / 1000) }));
  const total = calc.reduce((n, l) => n + l.total, 0);
  const m = useMutation({
    mutationFn: () => {
      const batch_id = uuidv7();
      return api<{ message: string; approval_id: string | null }>(
        'POST',
        '/ingredients/purchases',
        { batch_id, supplier: supplier.trim(), payment, photo, lines: calc.map((l) => ({ ingredient_id: l.ingredient_id, qty: l.q, unit_price: l.p })) },
        { idempotencyKey: batch_id },
      );
    },
    onSuccess: (r) => (toast(r.message), onDone()),
    onError: (e) => toast(errorMessage(e), 'danger'),
  });
  const set = (k: string, patch: Partial<Line>) => setLines(lines.map((l) => (l.key === k ? { ...l, ...patch } : l)));
  const valid = supplier.trim().length > 0 && calc.length > 0 && calc.every((l) => l.ingredient_id && l.q > 0);
  return (
    <Modal
      wide
      title="Phiếu nhập nguyên liệu"
      onClose={onClose}
      footer={
        <Button variant="primary" size="lg" block disabled={!valid || m.isPending} onClick={() => m.mutate()}>
          Lưu phiếu · {formatVnd(total)}
        </Button>
      }
    >
      <div className="flex flex-col gap-3">
        <Field label="Nơi mua">
          <Input autoFocus value={supplier} maxLength={100} onChange={(e) => setSupplier(e.target.value)} />
        </Field>
        <div className="flex flex-col gap-2">
          <span className="text-label font-semibold uppercase text-muted">Mặt hàng · số lượng · đơn giá</span>
          {calc.map((l) => {
            const ing = items.find((i) => i.id === l.ingredient_id);
            return (
              <div key={l.key} className="grid grid-cols-[1fr_90px_110px_auto] items-center gap-2 max-[520px]:grid-cols-[1fr_1fr]">
                <select className="min-h-[42px] rounded-btn border border-line bg-surface px-2" aria-label="Nguyên liệu" value={l.ingredient_id} onChange={(e) => set(l.key, { ingredient_id: e.target.value })}>
                  {items.map((i) => (
                    <option key={i.id} value={i.id}>{i.name} ({i.unit})</option>
                  ))}
                </select>
                <Input num inputMode="decimal" aria-label="Số lượng" placeholder={ing?.unit ?? 'SL'} value={l.qty} onChange={(e) => set(l.key, { qty: decimal(e.target.value) })} />
                <Input num inputMode="numeric" aria-label="Đơn giá" placeholder="Đơn giá" value={l.price} onChange={(e) => set(l.key, { price: digits(e.target.value) })} />
                <div className="flex items-center justify-end gap-1">
                  <span className="whitespace-nowrap text-sm font-semibold">{formatVnd(l.total)}</span>
                  {lines.length > 1 ? (
                    <Button size="sm" variant="ghost" aria-label="Xóa dòng" onClick={() => setLines(lines.filter((x) => x.key !== l.key))}>×</Button>
                  ) : null}
                </div>
              </div>
            );
          })}
          <Button size="sm" onClick={() => setLines([...lines, newLine()])}>+ Thêm dòng</Button>
        </div>
        <Field label="Trả bằng">
          <Seg value={payment} onChange={setPayment} options={[{ value: 'cash', label: 'Tiền két' }, { value: 'bank', label: 'Chuyển khoản' }, { value: 'debt', label: 'Ghi nợ' }]} />
        </Field>
        {payment !== 'debt' ? <InfoBox tone="warn">Máy tự ghi 1 dòng Sổ chi. Đừng ghi thêm ở Sổ chi — sẽ bị trừ 2 lần.</InfoBox> : null}
        {total > LIMITS.INGREDIENT_OWNER_APPROVE && !owner ? (
          <InfoBox tone="info">Phiếu &gt; {formatVnd(LIMITS.INGREDIENT_OWNER_APPROVE)}: gửi chủ duyệt, hàng vẫn vào kho ngay.</InfoBox>
        ) : null}
        <Field label="Ảnh hóa đơn (khuyến khích)">
          <PhotoField value={photo} onChange={setPhoto} label="Chụp hóa đơn" />
        </Field>
      </div>
    </Modal>
  );
}

function BatchRow({ b, actions }: { b: Batch; actions?: ReactNode }) {
  return (
    <div className={clsx('flex flex-col gap-1 px-3 py-2', b.void && 'text-muted')}>
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <span className="w-24 text-muted">{dm(b.day)} {formatClock(Date.parse(b.created_at))}</span>
        <span className={clsx('min-w-[160px] flex-1 font-semibold', b.void && 'line-through')}>{b.supplier}</span>
        <span className={clsx('font-semibold', b.void && 'line-through')}>{formatVnd(b.total)}</span>
        {b.void ? (
          <Pill tone="stock">Đã hủy{b.voided_name ? ` · ${b.voided_name}` : ''}</Pill>
        ) : b.payment === 'debt' && !b.paid ? (
          <Pill tone="danger">Còn nợ</Pill>
        ) : (
          <Pill tone="ready">{PAY_LABEL[b.payment]}{b.payment === 'debt' ? ' · đã trả' : ''}</Pill>
        )}
        {b.approval ? <Pill tone={b.approval.status === 'approved' ? 'ready' : b.approval.status === 'pending' ? 'low' : 'danger'}>{APPROVAL_LABEL[b.approval.status] ?? b.approval.status}</Pill> : null}
        <PhotoButton photoKey={b.photo} title="Ảnh hóa đơn" />
        {actions}
      </div>
      <div className={clsx('text-sm text-muted', b.void && 'line-through')}>
        {b.lines.map((l) => `${l.name} ${fq(l.qty)} ${l.unit} × ${formatVnd(l.unit_price)}`).join(' · ')}
        {b.staff_name ? ` — ${b.staff_name}` : ''}
      </div>
      {b.void && b.void_reason ? <div className="text-sm">Lý do hủy: {b.void_reason}</div> : null}
    </div>
  );
}

function Buys({ q, onChanged }: { q: UseQueryResult<{ items: Batch[] }>; onChanged: () => void }) {
  const qc = useQueryClient();
  const [voiding, setVoiding] = useState<Batch | null>(null);
  if (!q.data) return <EmptyState>{q.error ? errorMessage(q.error) : 'Đang tải…'}</EmptyState>;
  if (!q.data.items.length) return <EmptyState>Không có phiếu nhập trong kỳ</EmptyState>;
  return (
    <>
      <div className="flex flex-col divide-y divide-line">
        {q.data.items.map((b) => (
          <BatchRow
            key={b.batch_id}
            b={b}
            actions={!b.void && !(b.payment === 'debt' && b.paid) ? <Button size="sm" variant="danger" onClick={() => setVoiding(b)}>Hủy</Button> : null}
          />
        ))}
      </div>
      {voiding ? (
        <VoidModal
          title={`Hủy phiếu nhập ${voiding.supplier}`}
          note={voiding.payment !== 'debt' ? 'Khoản chi máy đã ghi Sổ chi sẽ tự gỡ; tồn kho trừ lại số đã nhập.' : 'Tồn kho trừ lại số đã nhập.'}
          onClose={() => setVoiding(null)}
          submit={(reason) => api('POST', `/ingredients/purchases/${encodeURIComponent(voiding.batch_id)}/void`, { reason })}
          onDone={() => {
            setVoiding(null);
            void qc.invalidateQueries({ queryKey: ['ing-buys'] });
            onChanged();
          }}
        />
      ) : null}
    </>
  );
}

function Debts({ onChanged }: { onChanged: () => void }) {
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ['ing-buys', 'debt'], queryFn: () => api<{ items: Batch[]; debt_total: number }>('GET', '/ingredients/purchases?unpaid=1') });
  const [paying, setPaying] = useState<Batch | null>(null);
  const [method, setMethod] = useState<'bank' | 'cash'>('bank');
  const m = useMutation({
    mutationFn: (b: Batch) => {
      const key = uuidv7();
      return api('POST', `/ingredients/purchases/${encodeURIComponent(b.batch_id)}/pay`, { method }, { idempotencyKey: key });
    },
    onSuccess: () => {
      toast('Đã trả nợ — máy đã ghi Sổ chi');
      setPaying(null);
      void qc.invalidateQueries({ queryKey: ['ing-buys'] });
      onChanged();
    },
    onError: (e) => toast(errorMessage(e), 'danger'),
  });
  if (!q.data) return <EmptyState>{q.error ? errorMessage(q.error) : 'Đang tải…'}</EmptyState>;
  if (!q.data.items.length) return <EmptyState>Không còn nợ nhà cung cấp</EmptyState>;
  return (
    <>
      <div className="flex flex-col divide-y divide-line">
        {q.data.items.map((b) => (
          <BatchRow key={b.batch_id} b={b} actions={<Button size="sm" variant="primary" onClick={() => setPaying(b)}>Trả nợ</Button>} />
        ))}
      </div>
      {paying ? (
        <Modal
          title={`Trả nợ ${paying.supplier}`}
          onClose={() => setPaying(null)}
          footer={
            <Button variant="primary" size="lg" block disabled={m.isPending} onClick={() => m.mutate(paying)}>
              Xác nhận trả {formatVnd(paying.total)}
            </Button>
          }
        >
          <div className="flex flex-col gap-3">
            <Field label="Trả bằng">
              <Seg value={method} onChange={setMethod} options={[{ value: 'bank', label: 'Chuyển khoản' }, { value: 'cash', label: 'Tiền két' }]} />
            </Field>
            <div className="text-sm text-muted">Máy ghi khoản chi vào Sổ chi hôm nay.</div>
          </div>
        </Modal>
      ) : null}
    </>
  );
}

function Check({ items, onDone }: { items: Ing[]; onDone: () => void }) {
  const qc = useQueryClient();
  const [vals, setVals] = useState<Record<string, string>>({});
  const hist = useQuery({
    queryKey: ['ing-checks'],
    queryFn: () => api<{ items: Array<{ id: string; day: string; name: string; unit: string; system_qty: number; actual_qty: number; diff: number; staff_name: string | null }> }>('GET', '/ingredients/checks'),
  });
  const m = useMutation({
    mutationFn: () => {
      const key = uuidv7();
      const rows = items.filter((i) => (vals[i.id] ?? '') !== '').map((i) => ({ ingredient_id: i.id, actual: pq(vals[i.id]!) }));
      return api('POST', '/ingredients/checks', { rows }, { idempotencyKey: key });
    },
    onSuccess: () => {
      toast('Đã lưu kiểm kê — tồn kho đặt lại bằng số thực tế');
      setVals({});
      void qc.invalidateQueries({ queryKey: ['ing-checks'] });
      onDone();
    },
    onError: (e) => toast(errorMessage(e), 'danger'),
  });
  const filled = items.some((i) => (vals[i.id] ?? '') !== '');
  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-col gap-2">
        {items.map((i) => {
          const v = vals[i.id] ?? '';
          const diff = v !== '' ? i.stock - pq(v) : null;
          return (
            <div key={i.id} className="grid grid-cols-[1fr_100px_120px] items-center gap-2 max-[520px]:grid-cols-[1fr_110px]">
              <span>
                <b>{i.name}</b> <span className="text-muted">({i.unit})</span>
                {diff !== null && diff !== 0 ? <span className={clsx('ml-2 text-sm', diff > 0 ? 'text-danger' : 'text-accent')}>lệch {diff > 0 ? '−' : '+'}{fq(Math.abs(diff))}</span> : null}
              </span>
              <span className="text-right text-sm text-muted max-[520px]:hidden">Máy: {fq(i.stock)}</span>
              <Input num inputMode="decimal" aria-label={`Thực tế ${i.name}`} placeholder={fq(i.stock)} value={v} onChange={(e) => setVals({ ...vals, [i.id]: decimal(e.target.value) })} />
            </div>
          );
        })}
        <Button variant="primary" size="lg" disabled={!filled || m.isPending} onClick={() => m.mutate()}>
          Lưu kiểm kê
        </Button>
      </div>
      <div>
        <div className="mb-2 text-label font-semibold uppercase text-muted">Lịch sử kiểm kê (30 ngày)</div>
        {!hist.data?.items.length ? (
          <EmptyState>Chưa có lần kiểm kê</EmptyState>
        ) : (
          <div className="overflow-x-auto rounded border border-line bg-surface">
            <table className="w-full min-w-[560px] border-collapse text-left">
              <thead>
                <tr className="text-label uppercase text-muted">
                  {['Ngày', 'Nguyên liệu', 'Máy tính', 'Thực tế', 'Chênh lệch', 'Người kiểm'].map((h) => (
                    <th key={h} className="border-b border-line px-3 py-2 font-semibold">{h}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {hist.data.items.map((r) => (
                  <tr key={r.id} className="border-b border-line">
                    <td className="px-3 py-2">{dm(r.day)}</td>
                    <td className="px-3 py-2">{r.name}</td>
                    <td className="px-3 py-2 text-right">{fq(r.system_qty)} {r.unit}</td>
                    <td className="px-3 py-2 text-right">{fq(r.actual_qty)} {r.unit}</td>
                    <td className={clsx('px-3 py-2 text-right font-semibold', r.diff > 0 && 'text-danger')}>{fq(r.diff)}</td>
                    <td className="px-3 py-2">{r.staff_name}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
