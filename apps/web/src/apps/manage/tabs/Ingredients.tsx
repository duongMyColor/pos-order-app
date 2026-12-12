/**
 * Nguyên liệu (features/ingredients.md, ui/management-panel.md "Nguyên liệu"):
 * Bảng tồn (Đầu kỳ | + Nhập vào | ± Kiểm kê | = Cuối kỳ | Đủ dùng) · Mua nguyên liệu (phiếu nhập) · Kiểm kê tuần · Nợ NCC.
 * Không có định mức/tự trừ khi bán (mở rộng sau). API: EP-35 /ingredients/* (QL + Chủ).
 * Số lượng: phần nghìn của đơn vị (1,5 kg = 1500).
 */
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import clsx from 'clsx';
import { useState, type ReactNode } from 'react';
import { businessDate, formatClock, formatVnd, LIMITS, uuidv7 } from '@pos/shared';
import { Button, EmptyState, Field, InfoBox, Input, Modal, Pill, Seg, Switch, toast } from '../../../design-system/components';
import { api, errorMessage } from '../../../shared/api';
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
  lines: Array<{ id: string; name: string; unit: string; qty: number; unit_price: number; total: number }>;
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

type View = 'stock' | 'buys' | 'check' | 'debt';

export default function Ingredients() {
  const qc = useQueryClient();
  const [view, setView] = useState<View>('stock');
  const [to, setTo] = useState(() => businessDate(Date.now()));
  const [from, setFrom] = useState(() => businessDate(Date.now() - 6 * 86_400_000));
  const q = useQuery({ queryKey: ['ing', from, to], queryFn: () => api<{ items: Ing[]; debt_total: number }>('GET', `/ingredients?from=${from}&to=${to}`) });
  const [modal, setModal] = useState<'buy' | 'new' | null>(null);
  const [edit, setEdit] = useState<Ing | null>(null);
  const refresh = () => void qc.invalidateQueries({ queryKey: ['ing'] });
  if (q.isLoading) return <EmptyState>Đang tải…</EmptyState>;
  if (!q.data) return <EmptyState>{q.error ? errorMessage(q.error) : 'Không tải được nguyên liệu'}</EmptyState>;
  const items = q.data.items;
  const active = items.filter((i) => !i.off);
  const needBuy = active.filter((i) => i.need_buy || i.urgent).length;
  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-2 rounded border border-line bg-surface px-3 py-2">
        <span>
          Đang nợ nhà cung cấp: <b className={q.data.debt_total > 0 ? 'text-danger' : ''}>{formatVnd(q.data.debt_total)}</b>
        </span>
        {needBuy ? <Pill tone="danger">{needBuy} loại cần mua</Pill> : null}
      </div>
      <div className="flex flex-wrap gap-2">
        <Button variant="primary" disabled={!active.length} onClick={() => setModal('buy')}>+ Nhập hàng</Button>
        <Button onClick={() => setModal('new')}>Thêm nguyên liệu</Button>
      </div>
      <Seg
        value={view}
        onChange={setView}
        options={[
          { value: 'stock', label: 'Tồn kho' },
          { value: 'buys', label: 'Phiếu nhập' },
          { value: 'check', label: 'Kiểm kê' },
          { value: 'debt', label: 'Nợ NCC' },
        ]}
      />
      {view === 'stock' ? (
        <StockTable items={items} from={from} to={to} setFrom={setFrom} setTo={setTo} onEdit={setEdit} onSeeded={refresh} />
      ) : null}
      {view === 'buys' ? <Buys onChanged={refresh} /> : null}
      {view === 'check' ? <Check items={active} onDone={refresh} /> : null}
      {view === 'debt' ? <Debts onChanged={refresh} /> : null}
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

function StockTable({ items, from, to, setFrom, setTo, onEdit, onSeeded }: { items: Ing[]; from: string; to: string; setFrom: (v: string) => void; setTo: (v: string) => void; onEdit: (i: Ing) => void; onSeeded: () => void }) {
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
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-end gap-2">
        <Field label="Từ ngày">
          <Input type="date" value={from} max={to} onChange={(e) => e.target.value && setFrom(e.target.value)} />
        </Field>
        <Field label="Đến ngày">
          <Input type="date" value={to} min={from} onChange={(e) => e.target.value && setTo(e.target.value)} />
        </Field>
      </div>
      <div className="overflow-x-auto rounded border border-line bg-surface">
        <table className="w-full min-w-[760px] border-collapse text-left">
          <thead>
            <tr className="text-label uppercase text-muted">
              {['Nguyên liệu', 'Đầu kỳ', '+ Nhập vào', '± Kiểm kê', '= Cuối kỳ', 'Đủ dùng (ngày)', 'Tối thiểu', ''].map((h, i) => (
                <th key={i} className={clsx('border-b border-line px-3 py-2 font-semibold', i > 0 && i < 7 && 'text-right')}>{h}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {items.map((i) => (
              <tr key={i.id} className={clsx('border-b border-line', i.off && 'text-muted')}>
                <td className="px-3 py-2">
                  <span className={clsx('font-semibold', i.off && 'line-through')}>{i.name}</span> <span className="text-muted">({i.unit})</span>
                  {i.urgent ? <Pill tone="danger" className="ml-1">Mua ngay</Pill> : i.need_buy ? <Pill tone="danger" className="ml-1">Cần mua</Pill> : null}
                  {i.off ? <Pill tone="stock" className="ml-1">Đã tắt</Pill> : null}
                </td>
                <td className="px-3 py-2 text-right">{fq(i.open)}</td>
                <td className="px-3 py-2 text-right text-accent">{i.added ? `+${fq(i.added)}` : '0'}</td>
                <td className={clsx('px-3 py-2 text-right', i.adjusted < 0 && 'text-danger')}>{i.adjusted > 0 ? `+${fq(i.adjusted)}` : fq(i.adjusted)}</td>
                <td className="px-3 py-2 text-right font-semibold">{fq(i.close)}</td>
                <td className={clsx('px-3 py-2 text-right', i.urgent && 'font-semibold text-danger')}>{i.days_left === null ? '—' : nf.format(i.days_left)}</td>
                <td className="px-3 py-2 text-right text-muted">{fq(i.low)}</td>
                <td className="px-3 py-2 text-right">
                  <Button size="sm" variant="ghost" onClick={() => onEdit(i)}>Sửa</Button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="text-sm text-muted">
        Tồn hiện tại = Cuối kỳ khi kỳ kết thúc hôm nay. "Đủ dùng" = Cuối kỳ ÷ lượng dùng TB/ngày (tính từ chênh lệch giữa các lần kiểm kê) — cần ít nhất 1 lần kiểm kê.
      </div>
    </div>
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
        <span className="w-20 text-muted">{dm(b.day)} {formatClock(Date.parse(b.created_at))}</span>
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

function Buys({ onChanged }: { onChanged: () => void }) {
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ['ing-buys'], queryFn: () => api<{ items: Batch[] }>('GET', '/ingredients/purchases') });
  const [voiding, setVoiding] = useState<Batch | null>(null);
  if (!q.data) return <EmptyState>{q.error ? errorMessage(q.error) : 'Đang tải…'}</EmptyState>;
  if (!q.data.items.length) return <EmptyState>Chưa có phiếu nhập 7 ngày qua</EmptyState>;
  return (
    <>
      <div className="flex flex-col divide-y divide-line rounded border border-line bg-surface">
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
      <div className="flex flex-col divide-y divide-line rounded border border-line bg-surface">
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
      <div className="flex flex-col gap-2 rounded border border-line bg-surface p-3">
        <div className="text-sm text-muted">Đếm/cân từng loại, gõ số thực tế. Chênh lệch = máy tính còn − thực tế.</div>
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
