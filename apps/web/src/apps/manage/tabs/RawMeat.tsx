/**
 * Thịt sống (features/raw-meat.md, ui/management-panel.md "Thịt sống"):
 * Mua thịt sống (phiếu mua, ảnh phiếu giao bắt buộc) · Ghi chết/hỏng · Đếm tủ lạnh · Đối chiếu farm (Chủ) · Lịch sử.
 * API: EP-34 /raw-meat/* (quyền stock.raw; đối chiếu trại chỉ Chủ).
 */
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import clsx from 'clsx';
import { useMemo, useState } from 'react';
import { formatClock, formatVnd, uuidv7 } from '@pos/shared';
import { Button, EmptyState, Field, InfoBox, Input, Modal, Pill, Seg, toast } from '../../../design-system/components';
import { api, errorMessage } from '../../../shared/api';
import { useManage } from '../session';
import { PhotoButton, PhotoField } from './PhotoField';
import { KpiCard } from './ui';

interface RawType {
  id: string;
  name: string;
  per_con: number;
}
interface Overview {
  day: string;
  types: RawType[];
  today: Array<{ raw_id: string; name: string; bought: number; used: number; loss: number; opening: number; expected: number; counted: number | null; diff: number | null }>;
  suppliers: string[];
  debts: Array<{ supplier: string; amount: number; count: number }>;
  debt_total: number;
}
interface Buy {
  id: string;
  day: string;
  raw_id: string;
  raw_name: string;
  con: number;
  amount: number;
  supplier: string;
  payment: 'debt' | 'cash' | 'bank';
  paid: boolean;
  photo: string;
  staff_name: string | null;
  flag: { invoice_con: number; invoice_amount: number; pos_con: number; pos_amount: number } | null;
  farm_checked: boolean;
  void: boolean;
  void_reason: string | null;
  voided_name: string | null;
  created_at: string;
}
interface HistoryRow {
  day: string;
  raw_id: string;
  name: string;
  bought: number;
  used: number;
  loss: number;
  expected: number;
  counted: number | null;
  diff: number | null;
  counted_by: string | null;
  same_hands: boolean;
}

const PAY_LABEL: Record<Buy['payment'], string> = { debt: 'Ghi nợ', cash: 'Tiền két', bank: 'Chuyển khoản' };
const digits = (v: string) => v.replace(/\D/g, '');
const dm = (day: string) => `${day.slice(8, 10)}/${day.slice(5, 7)}`;

type View = 'today' | 'history' | 'buys' | 'farm';

export default function RawMeat() {
  const qc = useQueryClient();
  const owner = useManage((s) => s.session?.staff.base === 'owner');
  const q = useQuery({ queryKey: ['raw'], queryFn: () => api<Overview>('GET', '/raw-meat'), refetchInterval: 60_000 });
  const [view, setView] = useState<View>('today');
  const [modal, setModal] = useState<'buy' | 'loss' | 'count' | null>(null);
  const refresh = () => void qc.invalidateQueries({ queryKey: ['raw'] });
  if (q.isLoading) return <EmptyState>Đang tải…</EmptyState>;
  if (!q.data) return <EmptyState>{q.error ? errorMessage(q.error) : 'Không tải được thịt sống'}</EmptyState>;
  const d = q.data;
  const views: Array<{ value: View; label: string }> = [
    { value: 'today', label: 'Hôm nay' },
    { value: 'history', label: 'Đối chiếu ngày' },
    { value: 'buys', label: 'Phiếu mua' },
    ...(owner ? [{ value: 'farm' as View, label: 'Đối chiếu trại' }] : []),
  ];
  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap gap-2">
        <Button variant="primary" onClick={() => setModal('buy')}>+ Nhập thịt sống</Button>
        <Button onClick={() => setModal('loss')}>Ghi chết/hỏng</Button>
        <Button onClick={() => setModal('count')}>Đếm tủ</Button>
      </div>
      <Seg value={view} onChange={setView} options={views} />
      {view === 'today' ? <Today d={d} /> : null}
      {view === 'history' ? <History /> : null}
      {view === 'buys' ? <Buys onChanged={refresh} /> : null}
      {view === 'farm' && owner ? <Farm suppliers={d.debts.map((x) => x.supplier).concat(d.suppliers).filter((v, i, a) => a.indexOf(v) === i)} onDone={refresh} /> : null}
      {modal === 'buy' ? <BuyForm types={d.types} suppliers={d.suppliers} onClose={() => setModal(null)} onDone={() => (setModal(null), refresh())} /> : null}
      {modal === 'loss' ? <LossForm types={d.types} onClose={() => setModal(null)} onDone={() => (setModal(null), refresh())} /> : null}
      {modal === 'count' ? <CountForm d={d} onClose={() => setModal(null)} onDone={refresh} /> : null}
    </div>
  );
}

function Today({ d }: { d: Overview }) {
  return (
    <div className="flex flex-col gap-3">
      <div className="grid grid-cols-12 gap-3.5">
        {d.today.map((r) => (
          <div key={r.raw_id} className="col-span-6 rounded border border-line bg-surface p-3 max-[900px]:col-span-12">
            <div className="mb-2 flex items-baseline justify-between">
              <span className="font-semibold">{r.name}</span>
              {r.diff === null ? <Pill tone="stock">Chưa đếm tủ</Pill> : r.diff < 0 ? <Pill tone="danger">Thiếu {-r.diff} con</Pill> : r.diff > 0 ? <Pill tone="low">Dư {r.diff} con</Pill> : <Pill tone="ready">Khớp</Pill>}
            </div>
            <div className="grid grid-cols-5 gap-1 text-center text-sm">
              {[
                ['Đầu ngày', r.opening],
                ['Mua vào', r.bought],
                ['Vào lò', r.used],
                ['Chết/hỏng', r.loss],
                ['Phải còn', r.expected],
              ].map(([l, v]) => (
                <div key={l as string} className="rounded bg-surface-2 px-1 py-2">
                  <div className="text-xs text-muted">{l}</div>
                  <div className="font-display text-lg font-bold">{v}</div>
                </div>
              ))}
            </div>
            {r.counted !== null ? <div className="mt-2 text-sm text-muted">Đếm được: <b className="text-fg">{r.counted} con</b></div> : null}
          </div>
        ))}
      </div>
      <div className="grid grid-cols-12 gap-3.5">
        <KpiCard label="Nợ trại (ghi nợ chủ trả)" value={formatVnd(d.debt_total)} tone={d.debt_total > 0 ? 'warn' : undefined} sub={d.debts.map((x) => `${x.supplier}: ${formatVnd(x.amount)} (${x.count} phiếu)`).join(' · ') || 'Không có nợ'} />
      </div>
      <InfoBox tone="info">Phải còn = Mua vào − Vào lò − Chết/hỏng (cộng dồn từ số đếm tủ hôm trước). Thiếu con → máy báo chủ, kiểm tra số nhập lò.</InfoBox>
    </div>
  );
}

function History() {
  const q = useQuery({ queryKey: ['raw', 'history'], queryFn: () => api<{ items: HistoryRow[]; alerts: Array<{ day: string; raw_id: string; staff_name: string | null }> }>('GET', '/raw-meat/history') });
  if (!q.data) return <EmptyState>{q.error ? errorMessage(q.error) : 'Đang tải…'}</EmptyState>;
  if (!q.data.items.length) return <EmptyState>Chưa có số liệu</EmptyState>;
  return (
    <div className="flex flex-col gap-3">
      {q.data.alerts.length ? (
        <InfoBox tone="danger">
          1 người làm cả 2 đầu (mua + nhập lò): {q.data.alerts.map((a) => `${dm(a.day)} ${a.raw_id} — ${a.staff_name ?? ''}`).join(' · ')}
        </InfoBox>
      ) : null}
      <div className="overflow-x-auto rounded border border-line bg-surface">
        <table className="w-full min-w-[720px] border-collapse text-left">
          <thead>
            <tr className="text-label uppercase text-muted">
              {['Ngày', 'Loại', 'Mua', 'Vào lò', 'Chết', 'Phải còn', 'Đếm được', 'Chênh lệch', 'Người đếm'].map((h) => (
                <th key={h} className="border-b border-line px-3 py-2 font-semibold">{h}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {q.data.items.map((r) => (
              <tr key={`${r.day}-${r.raw_id}`} className={clsx('border-b border-line', r.diff !== null && r.diff < 0 && 'bg-danger-soft')}>
                <td className="px-3 py-2">{dm(r.day)}</td>
                <td className="px-3 py-2">
                  {r.name}
                  {r.same_hands ? <Pill tone="danger" className="ml-1">1 người 2 đầu</Pill> : null}
                </td>
                <td className="px-3 py-2 text-right">{r.bought}</td>
                <td className="px-3 py-2 text-right">{r.used}</td>
                <td className="px-3 py-2 text-right">{r.loss}</td>
                <td className="px-3 py-2 text-right font-semibold">{r.expected}</td>
                <td className="px-3 py-2 text-right">{r.counted ?? '—'}</td>
                <td className={clsx('px-3 py-2 text-right font-semibold', r.diff !== null && r.diff < 0 && 'text-danger', r.diff === 0 && 'text-accent')}>
                  {r.diff === null ? '—' : r.diff > 0 ? `+${r.diff}` : r.diff}
                </td>
                <td className="px-3 py-2">{r.counted_by ?? ''}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

function Buys({ onChanged }: { onChanged: () => void }) {
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ['raw', 'buys'], queryFn: () => api<{ items: Buy[] }>('GET', '/raw-meat/purchases') });
  const [voiding, setVoiding] = useState<Buy | null>(null);
  if (!q.data) return <EmptyState>{q.error ? errorMessage(q.error) : 'Đang tải…'}</EmptyState>;
  if (!q.data.items.length) return <EmptyState>Chưa có phiếu mua 7 ngày qua</EmptyState>;
  return (
    <>
      <div className="flex flex-col divide-y divide-line rounded border border-line bg-surface">
        {q.data.items.map((b) => (
          <div key={b.id} className={clsx('flex flex-wrap items-center gap-x-3 gap-y-1 px-3 py-2', b.void && 'text-muted')}>
            <span className="w-20 text-muted">{dm(b.day)} {formatClock(Date.parse(b.created_at))}</span>
            <span className={clsx('min-w-[180px] flex-1', b.void && 'line-through')}>
              <b>{b.raw_name}</b> {b.con} con · {b.supplier}
              <span className="text-muted"> · {b.staff_name}</span>
            </span>
            <span className={clsx('font-semibold', b.void && 'line-through')}>{formatVnd(b.amount)}</span>
            {b.void ? (
              <Pill tone="stock">Đã hủy{b.voided_name ? ` · ${b.voided_name}` : ''}</Pill>
            ) : b.payment === 'debt' && !b.paid ? (
              <Pill tone="danger">Còn nợ</Pill>
            ) : (
              <Pill tone="ready">{PAY_LABEL[b.payment]}{b.payment === 'debt' ? ' · đã trả' : ''}</Pill>
            )}
            {b.farm_checked ? <Pill tone="new">Đã đối chiếu</Pill> : null}
            {b.flag ? <Pill tone="danger">Lệch HĐ trại</Pill> : null}
            <PhotoButton photoKey={b.photo} title="Ảnh phiếu giao" />
            {!b.void && !b.farm_checked && !(b.payment === 'debt' && b.paid) ? (
              <Button size="sm" variant="danger" onClick={() => setVoiding(b)}>Hủy</Button>
            ) : null}
            {b.void && b.void_reason ? <span className="w-full text-sm">Lý do hủy: {b.void_reason}</span> : null}
          </div>
        ))}
      </div>
      {voiding ? (
        <VoidModal
          title={`Hủy phiếu ${voiding.raw_name} ${voiding.con} con`}
          note={voiding.payment !== 'debt' ? 'Khoản chi máy đã ghi Sổ chi sẽ tự gỡ.' : undefined}
          onClose={() => setVoiding(null)}
          submit={(reason) => api('POST', `/raw-meat/purchases/${voiding.id}/void`, { reason })}
          onDone={() => {
            setVoiding(null);
            void qc.invalidateQueries({ queryKey: ['raw'] });
            onChanged();
          }}
        />
      ) : null}
    </>
  );
}

export function VoidModal({ title, note, onClose, submit, onDone }: { title: string; note?: string; onClose: () => void; submit: (reason: string) => Promise<unknown>; onDone: () => void }) {
  const [reason, setReason] = useState('');
  const m = useMutation({
    mutationFn: () => submit(reason.trim()),
    onSuccess: () => {
      toast('Đã hủy phiếu');
      onDone();
    },
    onError: (e) => toast(errorMessage(e), 'danger'),
  });
  return (
    <Modal
      title={title}
      onClose={onClose}
      footer={
        <Button variant="danger" size="lg" block disabled={!reason.trim() || m.isPending} onClick={() => m.mutate()}>
          Xác nhận hủy
        </Button>
      }
    >
      <div className="flex flex-col gap-3">
        <Field label="Lý do hủy (bắt buộc)">
          <Input autoFocus value={reason} maxLength={200} onChange={(e) => setReason(e.target.value)} placeholder="VD: Gõ sai số con" />
        </Field>
        {note ? <InfoBox tone="warn">{note}</InfoBox> : null}
        <div className="text-sm text-muted">Không sửa trực tiếp: hủy phiếu rồi tạo phiếu mới.</div>
      </div>
    </Modal>
  );
}

function BuyForm({ types, suppliers, onClose, onDone }: { types: RawType[]; suppliers: string[]; onClose: () => void; onDone: () => void }) {
  const [rawId, setRawId] = useState(types[0]?.id ?? '');
  const [con, setCon] = useState('');
  const [amount, setAmount] = useState('');
  const [supplier, setSupplier] = useState(suppliers[0] ?? '');
  const [payment, setPayment] = useState<Buy['payment']>('debt');
  const [photo, setPhoto] = useState<string | null>(null);
  const m = useMutation({
    mutationFn: () => {
      const id = uuidv7();
      return api<{ same_hands: boolean; message: string }>('POST', '/raw-meat/purchases', { id, raw_id: rawId, con: Number(con), amount: Number(amount), supplier: supplier.trim(), payment, photo }, { idempotencyKey: id });
    },
    onSuccess: (r) => {
      toast(r.message, r.same_hands ? 'danger' : 'default');
      onDone();
    },
    onError: (e) => toast(errorMessage(e), 'danger'),
  });
  const valid = !!rawId && Number(con) > 0 && Number(amount) > 0 && supplier.trim().length > 0 && !!photo;
  return (
    <Modal
      title="Nhập thịt sống"
      onClose={onClose}
      footer={
        <Button variant="primary" size="lg" block disabled={!valid || m.isPending} onClick={() => m.mutate()}>
          Lưu phiếu mua
        </Button>
      }
    >
      <div className="flex flex-col gap-3">
        {!types.length ? <InfoBox tone="warn">Chưa có loại thịt sống (cần thành phẩm gia cầm có số gram/con).</InfoBox> : null}
        <Field label="Loại">
          <Seg value={rawId} onChange={setRawId} options={types.map((t) => ({ value: t.id, label: t.name }))} />
        </Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Số con">
            <Input num inputMode="numeric" value={con} onChange={(e) => setCon(digits(e.target.value))} />
          </Field>
          <Field label="Tiền (₫)" hint={Number(amount) > 0 ? formatVnd(Number(amount)) : undefined}>
            <Input num inputMode="numeric" value={amount} onChange={(e) => setAmount(digits(e.target.value))} />
          </Field>
        </div>
        <Field label="Nơi mua (nhà cung cấp)">
          <Input list="raw-suppliers" value={supplier} maxLength={100} onChange={(e) => setSupplier(e.target.value)} />
        </Field>
        <datalist id="raw-suppliers">
          {suppliers.map((x) => (
            <option key={x} value={x} />
          ))}
        </datalist>
        <Field label="Trả bằng">
          <Seg value={payment} onChange={setPayment} options={[{ value: 'debt', label: 'Ghi nợ, chủ trả' }, { value: 'bank', label: 'Chuyển khoản' }, { value: 'cash', label: 'Tiền két' }]} />
        </Field>
        {payment === 'cash' ? <InfoBox tone="warn">Trả tiền két → máy tự ghi Sổ chi. Không ghi thêm ở Sổ chi (bị trừ 2 lần).</InfoBox> : null}
        <Field label="Ảnh phiếu giao (bắt buộc, có chữ ký người giao)">
          <PhotoField value={photo} onChange={setPhoto} label="Chụp phiếu giao" />
        </Field>
      </div>
    </Modal>
  );
}

function LossForm({ types, onClose, onDone }: { types: RawType[]; onClose: () => void; onDone: () => void }) {
  const [rawId, setRawId] = useState(types[0]?.id ?? '');
  const [con, setCon] = useState('');
  const [reason, setReason] = useState('');
  const [photo, setPhoto] = useState<string | null>(null);
  const m = useMutation({
    mutationFn: () => {
      const id = uuidv7();
      return api('POST', '/raw-meat/losses', { id, raw_id: rawId, con: Number(con), reason: reason.trim(), photo }, { idempotencyKey: id });
    },
    onSuccess: () => {
      toast('Đã ghi chết/hỏng, ảnh đã gửi chủ');
      onDone();
    },
    onError: (e) => toast(errorMessage(e), 'danger'),
  });
  const valid = !!rawId && Number(con) > 0 && reason.trim().length > 0 && !!photo;
  return (
    <Modal
      title="Ghi chết / hỏng"
      onClose={onClose}
      footer={
        <Button variant="primary" size="lg" block disabled={!valid || m.isPending} onClick={() => m.mutate()}>
          Lưu
        </Button>
      }
    >
      <div className="flex flex-col gap-3">
        <Field label="Loại">
          <Seg value={rawId} onChange={setRawId} options={types.map((t) => ({ value: t.id, label: t.name }))} />
        </Field>
        <Field label="Số con">
          <Input num inputMode="numeric" value={con} onChange={(e) => setCon(digits(e.target.value))} />
        </Field>
        <Field label="Lý do (bắt buộc)">
          <Input value={reason} maxLength={200} onChange={(e) => setReason(e.target.value)} placeholder="VD: Chết khi vận chuyển" />
        </Field>
        <Field label="Ảnh gửi chủ (bắt buộc)">
          <PhotoField value={photo} onChange={setPhoto} />
        </Field>
      </div>
    </Modal>
  );
}

function CountForm({ d, onClose, onDone }: { d: Overview; onClose: () => void; onDone: () => void }) {
  const [vals, setVals] = useState<Record<string, string>>({});
  const [result, setResult] = useState<Array<{ raw_id: string; name: string; expected: number; counted: number; diff: number }> | null>(null);
  const m = useMutation({
    mutationFn: () => {
      const key = uuidv7();
      const rows = d.today.filter((r) => vals[r.raw_id] !== undefined && vals[r.raw_id] !== '').map((r) => ({ raw_id: r.raw_id, counted: Number(vals[r.raw_id]) }));
      return api<{ rows: Array<{ raw_id: string; name: string; expected: number; counted: number; diff: number }>; short: boolean }>('POST', '/raw-meat/counts', { rows }, { idempotencyKey: key });
    },
    onSuccess: (r) => {
      setResult(r.rows);
      toast(r.short ? 'Thiếu con — máy đã báo chủ' : 'Đã lưu số đếm tủ', r.short ? 'danger' : 'default');
      onDone();
    },
    onError: (e) => toast(errorMessage(e), 'danger'),
  });
  const filled = d.today.some((r) => (vals[r.raw_id] ?? '') !== '');
  return (
    <Modal
      title="Đếm tủ cuối ngày"
      onClose={onClose}
      footer={
        result ? (
          <Button size="lg" block onClick={onClose}>Đóng</Button>
        ) : (
          <Button variant="primary" size="lg" block disabled={!filled || m.isPending} onClick={() => m.mutate()}>
            Lưu số đếm tủ
          </Button>
        )
      }
    >
      {result ? (
        <div className="flex flex-col gap-2">
          {result.map((r) => (
            <div key={r.raw_id} className="flex items-center justify-between rounded bg-surface-2 px-3 py-2">
              <span>
                <b>{r.name}</b> · phải còn {r.expected}, đếm {r.counted}
              </span>
              {r.diff < 0 ? <Pill tone="danger">Thiếu {-r.diff} con</Pill> : r.diff > 0 ? <Pill tone="low">Dư {r.diff}</Pill> : <Pill tone="ready">Khớp</Pill>}
            </div>
          ))}
          {result.some((r) => r.diff < 0) ? <InfoBox tone="danger">Thiếu con: máy đã báo chủ — kiểm tra lại số nhập lò.</InfoBox> : null}
        </div>
      ) : (
        <div className="flex flex-col gap-3">
          <div className="text-sm text-muted">Đếm số con sống còn trong tủ lạnh, gõ vào cột "Đếm tủ thực tế".</div>
          {d.today.map((r) => (
            <div key={r.raw_id} className="grid grid-cols-[1fr_110px_120px] items-center gap-2">
              <span className="font-semibold">{r.name}</span>
              <span className="text-right text-sm text-muted">Phải còn {r.expected}</span>
              <Input num inputMode="numeric" aria-label={`Đếm tủ thực tế ${r.name}`} value={vals[r.raw_id] ?? ''} onChange={(e) => setVals({ ...vals, [r.raw_id]: digits(e.target.value) })} />
            </div>
          ))}
        </div>
      )}
    </Modal>
  );
}

/** Đối chiếu với trại & Trả tiền (Chủ) — raw-meat.md. */
function Farm({ suppliers, onDone }: { suppliers: string[]; onDone: () => void }) {
  const qc = useQueryClient();
  const [supplier, setSupplier] = useState(suppliers[0] ?? '');
  const q = useQuery({
    queryKey: ['raw', 'farm', supplier],
    enabled: !!supplier,
    queryFn: () => api<{ items: Buy[] }>('GET', `/raw-meat/purchases?unchecked=1&supplier=${encodeURIComponent(supplier)}`),
  });
  const [unselected, setUnselected] = useState<Set<string>>(new Set());
  const [invCon, setInvCon] = useState('');
  const [invAmount, setInvAmount] = useState('');
  const [method, setMethod] = useState<'bank' | 'cash'>('bank');
  const [res, setRes] = useState<{ matched: boolean; message: string; diff_con?: number; diff_amount?: number } | null>(null);
  const items = useMemo(() => (q.data?.items ?? []).slice().sort((a, b) => a.created_at.localeCompare(b.created_at)), [q.data]);
  const picked = items.filter((b) => !unselected.has(b.id));
  const sumCon = picked.reduce((n, b) => n + b.con, 0);
  const sumAmount = picked.reduce((n, b) => n + b.amount, 0);
  const debt = picked.filter((b) => b.payment === 'debt' && !b.paid).reduce((n, b) => n + b.amount, 0);
  const m = useMutation({
    mutationFn: () => {
      const key = uuidv7();
      return api<{ matched: boolean; message: string; diff_con?: number; diff_amount?: number }>(
        'POST',
        '/raw-meat/farm-reconcile',
        { supplier, buy_ids: picked.map((b) => b.id), invoice_con: Number(invCon), invoice_amount: Number(invAmount), method },
        { idempotencyKey: key },
      );
    },
    onSuccess: (r) => {
      setRes(r);
      toast(r.message, r.matched ? 'default' : 'danger');
      if (r.matched) {
        setInvCon('');
        setInvAmount('');
        setUnselected(new Set());
      }
      void qc.invalidateQueries({ queryKey: ['raw'] });
      onDone();
    },
    onError: (e) => toast(errorMessage(e), 'danger'),
  });
  if (!suppliers.length) return <EmptyState>Chưa có nhà cung cấp</EmptyState>;
  return (
    <div className="flex flex-col gap-3">
      <Field label="Nhà cung cấp">
        <select className="min-h-[42px] rounded-btn border border-line bg-surface px-3" value={supplier} onChange={(e) => (setSupplier(e.target.value), setRes(null), setUnselected(new Set()))}>
          {suppliers.map((x) => (
            <option key={x} value={x}>{x}</option>
          ))}
        </select>
      </Field>
      {!q.data ? <EmptyState>Đang tải…</EmptyState> : !items.length ? <EmptyState>Không còn phiếu chưa đối chiếu</EmptyState> : (
        <div className="overflow-x-auto rounded border border-line bg-surface">
          <table className="w-full min-w-[600px] border-collapse text-left">
            <thead>
              <tr className="text-label uppercase text-muted">
                {['', 'Ngày', 'Loại', 'Số con', 'Tiền', 'Trả bằng', 'Người ghi', 'Ảnh phiếu giao'].map((h, i) => (
                  <th key={i} className="border-b border-line px-3 py-2 font-semibold">{h}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {items.map((b) => (
                <tr key={b.id} className={clsx('border-b border-line', b.flag && 'bg-danger-soft')}>
                  <td className="px-3 py-2">
                    <input
                      type="checkbox"
                      aria-label="Chọn phiếu"
                      className="h-5 w-5"
                      checked={!unselected.has(b.id)}
                      onChange={(e) => {
                        const n = new Set(unselected);
                        if (e.target.checked) n.delete(b.id);
                        else n.add(b.id);
                        setUnselected(n);
                      }}
                    />
                  </td>
                  <td className="px-3 py-2">{dm(b.day)}</td>
                  <td className="px-3 py-2">{b.raw_name}</td>
                  <td className="px-3 py-2 text-right">{b.con}</td>
                  <td className="px-3 py-2 text-right">{formatVnd(b.amount)}</td>
                  <td className="px-3 py-2">{PAY_LABEL[b.payment]}</td>
                  <td className="px-3 py-2">{b.staff_name}</td>
                  <td className="px-3 py-2"><PhotoButton photoKey={b.photo} title="Ảnh phiếu giao" /></td>
                </tr>
              ))}
              <tr className="font-semibold">
                <td className="px-3 py-2" colSpan={3}>Tổng {picked.length} phiếu</td>
                <td className="px-3 py-2 text-right">{sumCon}</td>
                <td className="px-3 py-2 text-right">{formatVnd(sumAmount)}</td>
                <td className="px-3 py-2" colSpan={3}>Còn nợ: <span className="text-danger">{formatVnd(debt)}</span></td>
              </tr>
            </tbody>
          </table>
        </div>
      )}
      {items.length ? (
        <div className="flex flex-col gap-3 rounded border border-line bg-surface p-3">
          <div className="grid grid-cols-2 gap-3">
            <Field label="Số con trên hóa đơn trại">
              <Input num inputMode="numeric" value={invCon} onChange={(e) => (setInvCon(digits(e.target.value)), setRes(null))} />
            </Field>
            <Field label="Số tiền trên hóa đơn trại" hint={Number(invAmount) > 0 ? formatVnd(Number(invAmount)) : undefined}>
              <Input num inputMode="numeric" value={invAmount} onChange={(e) => (setInvAmount(digits(e.target.value)), setRes(null))} />
            </Field>
          </div>
          <Field label="Trả bằng">
            <Seg value={method} onChange={setMethod} options={[{ value: 'bank', label: 'Chuyển khoản' }, { value: 'cash', label: 'Tiền két' }]} />
          </Field>
          {res && !res.matched ? (
            <InfoBox tone="danger">
              Lệch với hóa đơn trại{res.diff_con ? ` · số con ${res.diff_con > 0 ? '+' : ''}${res.diff_con}` : ''}
              {res.diff_amount ? ` · tiền ${res.diff_amount > 0 ? '+' : ''}${formatVnd(res.diff_amount)}` : ''} — chưa cho trả. Xem ảnh phiếu giao, hỏi quản lý.
            </InfoBox>
          ) : null}
          {res?.matched ? <InfoBox tone="info">{res.message}</InfoBox> : null}
          <Button variant="primary" size="lg" disabled={!picked.length || invCon === '' || invAmount === '' || m.isPending} onClick={() => m.mutate()}>
            Đối chiếu & trả
          </Button>
        </div>
      ) : res?.matched ? (
        <InfoBox tone="info">{res.message}</InfoBox>
      ) : null}
    </div>
  );
}
