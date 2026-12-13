/**
 * Thịt sống (features/raw-meat.md, ui/management-panel.md "Kho › Dòng thịt hôm nay › Thịt sống"):
 * các thẻ xếp dọc như prototype: Đối chiếu với nhập lò (đếm tủ ngay trong bảng) · Phiếu mua hôm nay ·
 * Đối chiếu với trại, trả tiền (Chủ) · Đối chiếu các ngày.
 * API: EP-34 /raw-meat/* (quyền stock.raw; đối chiếu trại chỉ Chủ).
 */
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import clsx from 'clsx';
import { useMemo, useState } from 'react';
import { formatClock, formatVnd, uuidv7 } from '@pos/shared';
import { Button, EmptyState, Field, InfoBox, Input, Modal, Pill, Seg, toast } from '../../../design-system/components';
import { api, errorMessage } from '../../../shared/api';
import { Panel } from '../sections/Panel';
import { dm, Foot, Table, Td, Th } from '../sections/stock/table';
import { useManage } from '../session';
import { PhotoButton, PhotoField } from './PhotoField';

interface RawType {
  id: string;
  name: string;
  per_con: number;
}
export interface RawOverview {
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
  opening: number;
  expected: number;
  counted: number | null;
  diff: number | null;
  counted_by: string | null;
  same_hands: boolean;
}

const PAY_LABEL: Record<Buy['payment'], string> = { debt: 'Ghi nợ', cash: 'Tiền két', bank: 'Chuyển khoản' };
const digits = (v: string) => v.replace(/\D/g, '');

/** Tổng quan thịt sống hôm nay (dùng chung với "Dòng thịt hôm nay"). */
export const useRawOverview = (enabled = true) =>
  useQuery({ queryKey: ['raw'], queryFn: () => api<RawOverview>('GET', '/raw-meat'), refetchInterval: 60_000, enabled });

/** Modal nhập thịt sống / ghi chết-hỏng, mở từ bất kỳ thẻ nào. */
export function RawModal({ kind, d, onClose }: { kind: 'buy' | 'loss'; d: RawOverview; onClose: () => void }) {
  const qc = useQueryClient();
  const done = () => (onClose(), void qc.invalidateQueries({ queryKey: ['raw'] }));
  return kind === 'buy' ? <BuyForm types={d.types} suppliers={d.suppliers} onClose={onClose} onDone={done} /> : <LossForm types={d.types} onClose={onClose} onDone={done} />;
}

export default function RawMeat() {
  const owner = useManage((s) => s.session?.staff.base === 'owner');
  const q = useRawOverview();
  const [modal, setModal] = useState<'buy' | 'loss' | null>(null);
  if (q.isLoading) return <EmptyState>Đang tải…</EmptyState>;
  if (!q.data) return <EmptyState>{q.error ? errorMessage(q.error) : 'Không tải được thịt sống'}</EmptyState>;
  const d = q.data;
  return (
    <>
      <Panel
        title="Thịt sống — đối chiếu với nhập lò"
        why={[
          'Đối chiếu vịt, gà sống mua vào với số đã đưa vào lò, để biết con nào “biến mất”.',
          'Sáng mua 10 con vịt, cả ngày nhập lò 9 con → tủ phải còn 1 con. Tối đếm tủ không còn con nào → mất 1 con.',
        ]}
        note="Mua vào − đưa vào lò − chết/hỏng = số con sống phải còn trong tủ. Cuối ngày đếm tủ: thiếu con là có con bị bán ngoài máy hoặc khai nhập lò thiếu."
        action={
          <div className="flex flex-wrap gap-2">
            <Button variant="primary" onClick={() => setModal('buy')}>+ Nhập thịt sống</Button>
            <Button onClick={() => setModal('loss')}>Ghi chết / hỏng</Button>
          </div>
        }
      >
        <Reconcile d={d} />
      </Panel>
      <Buys debtTotal={d.debt_total} />
      {owner ? <Farm /> : null}
      <History />
      {modal ? <RawModal kind={modal} d={d} onClose={() => setModal(null)} /> : null}
    </>
  );
}

/** Bảng đối chiếu hôm nay + cột "Đếm tủ thực tế" gõ thẳng trong bảng (raw-meat.md "Đếm tủ cuối ngày"). */
function Reconcile({ d }: { d: RawOverview }) {
  const qc = useQueryClient();
  const [vals, setVals] = useState<Record<string, string>>({});
  const m = useMutation({
    mutationFn: () => {
      const key = uuidv7();
      const rows = d.today.filter((r) => (vals[r.raw_id] ?? '') !== '').map((r) => ({ raw_id: r.raw_id, counted: Number(vals[r.raw_id]) }));
      return api<{ rows: Array<{ raw_id: string; diff: number }>; short: boolean }>('POST', '/raw-meat/counts', { rows }, { idempotencyKey: key });
    },
    onSuccess: (r) => {
      toast(r.short ? 'Thiếu con — máy đã báo chủ, kiểm tra lại số nhập lò' : 'Đã lưu số đếm tủ', r.short ? 'danger' : 'default');
      setVals({});
      void qc.invalidateQueries({ queryKey: ['raw'] });
    },
    onError: (e) => toast(errorMessage(e), 'danger'),
  });
  const filled = d.today.some((r) => (vals[r.raw_id] ?? '') !== '');
  if (!d.today.length) return <EmptyState>Chưa có loại thịt sống (cần thành phẩm gia cầm có số gram/con).</EmptyState>;
  return (
    <>
      <Table min={760}>
        <thead>
          <tr>
            <Th>Loại</Th>
            <Th r>Đầu ngày</Th>
            <Th r>+ Mua vào</Th>
            <Th r>− Vào lò</Th>
            <Th r>− Chết/hỏng</Th>
            <Th r>= Phải còn</Th>
            <Th r>Đếm tủ thực tế</Th>
            <Th r>Chênh lệch</Th>
          </tr>
        </thead>
        <tbody>
          {d.today.map((r) => {
            const v = vals[r.raw_id] ?? '';
            const diff = v !== '' ? Number(v) - r.expected : r.diff;
            return (
              <tr key={r.raw_id}>
                <Td className="font-semibold">{r.name}</Td>
                <Td r>{r.opening}</Td>
                <Td r>{r.bought ? `+${r.bought}` : '—'}</Td>
                <Td r>{r.used ? `−${r.used}` : '—'}</Td>
                <Td r>{r.loss ? `−${r.loss}` : '—'}</Td>
                <Td r className="font-bold">{r.expected} con</Td>
                <Td r>
                  <Input
                    num
                    inputMode="numeric"
                    className="ml-auto !min-h-[36px] !w-[76px] text-base"
                    aria-label={`Đếm tủ thực tế ${r.name}`}
                    placeholder={r.counted !== null ? String(r.counted) : 'con'}
                    value={v}
                    onChange={(e) => setVals({ ...vals, [r.raw_id]: digits(e.target.value) })}
                  />
                </Td>
                <Td r className={clsx('font-semibold', diff !== null && diff < 0 && 'text-danger', diff === 0 && 'text-accent', diff !== null && diff > 0 && 'text-warn')}>
                  {diff === null ? <span className="font-normal text-muted">Chưa đếm</span> : diff < 0 ? `Thiếu ${-diff} con` : diff > 0 ? `Dư ${diff} con` : 'Khớp'}
                </Td>
              </tr>
            );
          })}
        </tbody>
      </Table>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Foot>Cột “Vào lò” tự cộng mỗi lần bấm Nhập lò (theo số con). Không ai sửa tay được.</Foot>
        <Button variant="primary" disabled={!filled || m.isPending} onClick={() => m.mutate()}>
          Lưu số đếm tủ
        </Button>
      </div>
    </>
  );
}

function Buys({ debtTotal }: { debtTotal: number }) {
  const qc = useQueryClient();
  const [range, setRange] = useState<'today' | 'week'>('today');
  const q = useQuery({ queryKey: ['raw', 'buys'], queryFn: () => api<{ items: Buy[] }>('GET', '/raw-meat/purchases') });
  const [voiding, setVoiding] = useState<Buy | null>(null);
  const today = useRawOverview().data?.day;
  const items = (q.data?.items ?? []).filter((b) => range === 'week' || b.day === today);
  return (
    <Panel
      title={range === 'today' ? 'Phiếu mua thịt sống hôm nay' : 'Phiếu mua thịt sống 7 ngày'}
      action={<Seg className="flex-none" value={range} onChange={setRange} options={[{ value: 'today', label: 'Hôm nay' }, { value: 'week', label: '7 ngày' }]} />}
    >
      {!q.data ? (
        <EmptyState>{q.error ? errorMessage(q.error) : 'Đang tải…'}</EmptyState>
      ) : !items.length ? (
        <EmptyState>{range === 'today' ? 'Hôm nay chưa có phiếu mua' : 'Chưa có phiếu mua 7 ngày qua'}</EmptyState>
      ) : (
        <Table min={820}>
          <thead>
            <tr>
              <Th>Giờ</Th>
              <Th>Loại</Th>
              <Th r>Số con</Th>
              <Th>Nơi mua</Th>
              <Th r>Tiền</Th>
              <Th>Trả bằng</Th>
              <Th>Người ghi</Th>
              <Th>Phiếu giao</Th>
              <Th />
            </tr>
          </thead>
          <tbody>
            {items.map((b) => (
              <tr key={b.id} className={clsx(b.void && 'text-muted')}>
                <Td className="whitespace-nowrap">{range === 'week' ? `${dm(b.day)} ` : ''}{formatClock(Date.parse(b.created_at))}</Td>
                <Td className={clsx(b.void && 'line-through')}>{b.raw_name}</Td>
                <Td r className={clsx('font-bold', b.void && 'line-through')}>{b.con}</Td>
                <Td>{b.supplier}</Td>
                <Td r className={clsx('whitespace-nowrap', b.void && 'line-through')}>{formatVnd(b.amount)}</Td>
                <Td className="text-muted">
                  {b.void ? (
                    <Pill tone="stock">Đã hủy{b.voided_name ? ` · ${b.voided_name}` : ''}</Pill>
                  ) : b.payment === 'debt' && !b.paid ? (
                    <span className="font-semibold text-danger">Ghi nợ · còn nợ</span>
                  ) : (
                    `${PAY_LABEL[b.payment]}${b.payment === 'debt' ? ' · đã trả' : ''}`
                  )}
                  {b.farm_checked ? <Pill tone="new" className="ml-1">Đã đối chiếu</Pill> : null}
                  {b.flag ? <Pill tone="danger" className="ml-1">Lệch HĐ trại</Pill> : null}
                  {b.void && b.void_reason ? <div className="text-xs">Lý do hủy: {b.void_reason}</div> : null}
                </Td>
                <Td>{b.staff_name}</Td>
                <Td><PhotoButton photoKey={b.photo} title="Ảnh phiếu giao" /></Td>
                <Td r>
                  {!b.void && !b.farm_checked && !(b.payment === 'debt' && b.paid) ? (
                    <Button size="sm" variant="danger" onClick={() => setVoiding(b)}>Hủy phiếu</Button>
                  ) : null}
                </Td>
              </tr>
            ))}
          </tbody>
        </Table>
      )}
      <Foot>
        Quản lý ghi phiếu mua và chụp phiếu giao của trại. NV quay bấm Nhập lò. Hai người khác nhau thì tối đếm tủ mới có ý nghĩa.
        {debtTotal > 0 ? <> · Đang nợ trại: <b className="text-danger">{formatVnd(debtTotal)}</b></> : null}
      </Foot>
      {voiding ? (
        <VoidModal
          title={`Hủy phiếu ${voiding.raw_name} ${voiding.con} con`}
          note={voiding.payment !== 'debt' ? 'Khoản chi máy đã ghi Sổ chi sẽ tự gỡ.' : undefined}
          onClose={() => setVoiding(null)}
          submit={(reason) => api('POST', `/raw-meat/purchases/${voiding.id}/void`, { reason })}
          onDone={() => {
            setVoiding(null);
            void qc.invalidateQueries({ queryKey: ['raw'] });
          }}
        />
      ) : null}
    </Panel>
  );
}

/** Bảng đối chiếu các ngày (raw-meat.md). */
function History() {
  const q = useQuery({ queryKey: ['raw', 'history'], queryFn: () => api<{ items: HistoryRow[]; alerts: Array<{ day: string; raw_id: string; staff_name: string | null }> }>('GET', '/raw-meat/history') });
  return (
    <Panel title="Đối chiếu các ngày">
      {!q.data ? (
        <EmptyState>{q.error ? errorMessage(q.error) : 'Đang tải…'}</EmptyState>
      ) : !q.data.items.length ? (
        <EmptyState>Chưa có số liệu</EmptyState>
      ) : (
        <>
          {q.data.alerts.length ? (
            <InfoBox tone="danger">
              1 người làm cả 2 đầu (mua + nhập lò): {q.data.alerts.map((a) => `${dm(a.day)} ${q.data.items.find((r) => r.raw_id === a.raw_id)?.name ?? a.raw_id} — ${a.staff_name ?? ''}`).join(' · ')}
            </InfoBox>
          ) : null}
          <Table min={860}>
            <thead>
              <tr>
                <Th>Ngày</Th>
                <Th>Loại</Th>
                <Th r>Đầu ngày</Th>
                <Th r>Mua</Th>
                <Th r>Vào lò</Th>
                <Th r>Chết/hỏng</Th>
                <Th r>Phải còn</Th>
                <Th r>Đếm được</Th>
                <Th r>Chênh lệch</Th>
                <Th>Người đếm</Th>
              </tr>
            </thead>
            <tbody>
              {q.data.items.map((r) => (
                <tr key={`${r.day}-${r.raw_id}`}>
                  <Td>{dm(r.day)}</Td>
                  <Td>
                    {r.name}
                    {r.same_hands ? <Pill tone="danger" className="ml-1">1 người 2 đầu</Pill> : null}
                  </Td>
                  <Td r>{r.opening}</Td>
                  <Td r>{r.bought}</Td>
                  <Td r>{r.used}</Td>
                  <Td r>{r.loss || '—'}</Td>
                  <Td r>{r.expected}</Td>
                  <Td r>{r.counted ?? '—'}</Td>
                  <Td r className={clsx('font-bold', r.diff !== null && r.diff < 0 && 'text-danger', r.diff === 0 && 'text-accent', r.diff !== null && r.diff > 0 && 'text-warn')}>
                    {r.diff === null ? <span className="font-normal text-muted">Chưa đếm</span> : r.diff < 0 ? `Thiếu ${-r.diff} con` : r.diff > 0 ? `Dư ${r.diff} con` : 'Khớp'}
                  </Td>
                  <Td>{r.counted_by ?? ''}</Td>
                </tr>
              ))}
            </tbody>
          </Table>
          <Foot>Chênh lệch âm = thiếu con: mua vào mà không đưa vào lò, cũng không còn trong tủ.</Foot>
        </>
      )}
    </Panel>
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

export function BuyForm({ types, suppliers, onClose, onDone }: { types: RawType[]; suppliers: string[]; onClose: () => void; onDone: () => void }) {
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

export function LossForm({ types, onClose, onDone }: { types: RawType[]; onClose: () => void; onDone: () => void }) {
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


/** Đối chiếu với trại & Trả tiền (Chủ) — raw-meat.md. Mỗi trại có phiếu chưa đối chiếu là 1 khối. */
function Farm() {
  const q = useQuery({ queryKey: ['raw', 'farm'], queryFn: () => api<{ items: Buy[] }>('GET', '/raw-meat/purchases?unchecked=1') });
  const groups = useMemo(() => {
    const m = new Map<string, Buy[]>();
    for (const b of (q.data?.items ?? []).slice().sort((a, b) => a.created_at.localeCompare(b.created_at))) m.set(b.supplier, [...(m.get(b.supplier) ?? []), b]);
    return [...m.entries()];
  }, [q.data]);
  return (
    <Panel
      title="Đối chiếu với trại, trả tiền"
      why={[
        'Khi trả tiền cho trại, so tổng số con và số tiền quản lý đã ghi với hóa đơn của trại. Chủ không cần có mặt lúc nhận hàng mà vẫn biết số mua vào có đúng không.',
        'Tuần này quản lý ghi Trại vịt Hưng 22 con. Hóa đơn trại tính 23 con → có 1 con nhận về mà không ghi vào máy. Xem ảnh phiếu giao, hỏi quản lý trước khi trả.',
      ]}
      note="Quản lý ghi phiếu mua (ghi nợ). Khi trả tiền, so tổng số con, tổng tiền máy ghi với hóa đơn của trại. Khớp thì trả. Lệch là có con được khai thiếu hoặc khai thừa."
    >
      {!q.data ? (
        <EmptyState>{q.error ? errorMessage(q.error) : 'Đang tải…'}</EmptyState>
      ) : !groups.length ? (
        <EmptyState>Không còn phiếu chưa đối chiếu</EmptyState>
      ) : (
        groups.map(([supplier, items]) => <FarmBlock key={supplier} supplier={supplier} items={items} />)
      )}
    </Panel>
  );
}

function FarmBlock({ supplier, items }: { supplier: string; items: Buy[] }) {
  const qc = useQueryClient();
  const [unselected, setUnselected] = useState<Set<string>>(new Set());
  const [invCon, setInvCon] = useState('');
  const [invAmount, setInvAmount] = useState('');
  const [method, setMethod] = useState<'bank' | 'cash'>('bank');
  const [res, setRes] = useState<{ matched: boolean; message: string; diff_con?: number; diff_amount?: number } | null>(null);
  const picked = items.filter((b) => !unselected.has(b.id));
  const sumCon = picked.reduce((n, b) => n + b.con, 0);
  const sumAmount = picked.reduce((n, b) => n + b.amount, 0);
  const byType = Object.entries(picked.reduce<Record<string, number>>((a, b) => ((a[b.raw_name] = (a[b.raw_name] ?? 0) + b.con), a), {}));
  const days = [...new Set(items.map((b) => dm(b.day)))];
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
    },
    onError: (e) => toast(errorMessage(e), 'danger'),
  });
  return (
    <div className="flex flex-col gap-2 rounded border border-line p-3">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <b>{supplier}</b>
        <span className="text-xs text-muted">{items.length} phiếu · {days.join(', ')}</span>
      </div>
      <Table min={640}>
        <thead>
          <tr>
            <Th className="w-8" />
            <Th>Ngày</Th>
            <Th>Loại</Th>
            <Th r>Số con</Th>
            <Th r>Tiền</Th>
            <Th>Người ghi</Th>
            <Th>Phiếu giao</Th>
          </tr>
        </thead>
        <tbody>
          {items.map((b) => (
            <tr key={b.id} className={clsx(b.flag && 'bg-danger-soft', unselected.has(b.id) && 'text-muted')}>
              <Td>
                <input
                  type="checkbox"
                  aria-label="Tính phiếu này"
                  className="h-4 w-4 accent-[var(--accent)]"
                  checked={!unselected.has(b.id)}
                  onChange={(e) => {
                    const n = new Set(unselected);
                    if (e.target.checked) n.delete(b.id);
                    else n.add(b.id);
                    setUnselected(n);
                    setRes(null);
                  }}
                />
              </Td>
              <Td className="whitespace-nowrap">{dm(b.day)} {formatClock(Date.parse(b.created_at))}</Td>
              <Td>{b.raw_name}</Td>
              <Td r>{b.con}</Td>
              <Td r className="whitespace-nowrap">{formatVnd(b.amount)}</Td>
              <Td>
                {b.staff_name}
                {b.payment !== 'debt' ? <span className="text-xs text-muted"> · {PAY_LABEL[b.payment]}</span> : null}
              </Td>
              <Td><PhotoButton photoKey={b.photo} title="Ảnh phiếu giao" /></Td>
            </tr>
          ))}
          <tr className="font-bold">
            <Td colSpan={3}>Máy ghi</Td>
            <Td r className="whitespace-nowrap">{sumCon} con</Td>
            <Td r className="whitespace-nowrap">{formatVnd(sumAmount)}</Td>
            <Td colSpan={2} className="text-xs font-normal text-muted">{byType.map(([n, c]) => `${n} ${c}`).join(' · ')}</Td>
          </tr>
        </tbody>
      </Table>
      <div className="grid grid-cols-[1fr_1fr_auto] items-end gap-2 max-[640px]:grid-cols-1">
        <Field label="Hóa đơn trại: số con">
          <Input inputMode="numeric" placeholder={String(sumCon)} value={invCon} onChange={(e) => (setInvCon(digits(e.target.value)), setRes(null))} />
        </Field>
        <Field label="Hóa đơn trại: số tiền" hint={Number(invAmount) > 0 ? formatVnd(Number(invAmount)) : undefined}>
          <Input inputMode="numeric" placeholder={String(sumAmount)} value={invAmount} onChange={(e) => (setInvAmount(digits(e.target.value)), setRes(null))} />
        </Field>
        <div className="flex flex-wrap items-center gap-2">
          <Seg className="flex-none" value={method} onChange={setMethod} options={[{ value: 'bank', label: 'Chuyển khoản' }, { value: 'cash', label: 'Tiền két' }]} />
          <Button variant="primary" disabled={!picked.length || invCon === '' || invAmount === '' || m.isPending} onClick={() => m.mutate()}>
            Đối chiếu &amp; trả
          </Button>
        </div>
      </div>
      {res && !res.matched ? (
        <InfoBox tone="danger">
          Lệch với hóa đơn trại{res.diff_con ? ` · số con ${res.diff_con > 0 ? '+' : ''}${res.diff_con}` : ''}
          {res.diff_amount ? ` · tiền ${res.diff_amount > 0 ? '+' : ''}${formatVnd(res.diff_amount)}` : ''} — chưa cho trả. Xem ảnh phiếu giao, hỏi quản lý.
        </InfoBox>
      ) : null}
      {res?.matched ? <InfoBox tone="info">{res.message}</InfoBox> : null}
    </div>
  );
}
