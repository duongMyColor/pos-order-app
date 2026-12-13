/**
 * Tab "Ca của tôi" — features/shift-cashier.md, expense.md.
 * QL/Chủ: mở ca (EP-40). NV order: gửi số đếm (KHÔNG thấy số máy tính), ghi khoản chi. Người có cash.close = yes thấy bảng đối soát.
 */
import { useEffect, useRef, useState } from 'react';
import { formatClock, formatMoney, formatVnd, LIMITS, uuidv7 } from '@pos/shared';
import { Button, Field, InfoBox, Input, Pill, Seg, toast } from '../../design-system/components';
import { uploadPhoto } from '../../shared/photo';
import { api, errorMessage, getAuth } from '../../shared/api';
import { withApproval } from './Approve';
import { hasPerm, usePos } from './store';
import { refreshShift } from './sync';

const money = (v: string) => (v ? Number(v.replace(/\D/g, '')) : 0);

interface CashSummary {
  opening: number;
  cash_in: number;
  deposits: number;
  expenses: number;
  refunds: number;
  expected: number;
}

export function ShiftScreen() {
  const shift = usePos((s) => s.shift);
  const session = usePos((s) => s.session)!;
  const catalog = usePos((s) => s.catalog);
  const outboxCount = usePos((s) => s.outboxCount);
  const [cash, setCash] = useState<CashSummary | null>(null);
  const [name, setName] = useState('Ca sáng');
  // Mặc định chọn NV order đầu tiên (người mở ca là QL, NV order là người khác).
  const [cashier, setCashier] = useState(() => catalog?.staff.find((s) => s.login && s.base === 'staff')?.id ?? session.staff.id);
  const [opening, setOpening] = useState('');
  const [counted, setCounted] = useState('');
  const [note, setNote] = useState('');
  const [keep, setKeep] = useState('');
  const [busy, setBusy] = useState(false);
  const canClose = hasPerm('cash.close') === 'yes';
  // Mức lệch két chấp nhận: Cài đặt › Hạn mức (stores.cash_diff_limit trong /bootstrap).
  const cashLimit = (catalog?.store as { cash_diff_limit?: number } | undefined)?.cash_diff_limit ?? LIMITS.CASH_DIFF_ALERT;

  useEffect(() => {
    void refreshShift().catch(() => undefined);
  }, []);
  useEffect(() => {
    if (shift && canClose) api<{ cash: CashSummary | null }>('GET', '/shifts/current').then((r) => setCash(r.cash), () => undefined);
  }, [shift, canClose]);

  const run = async (fn: () => Promise<unknown>, ok: string) => {
    setBusy(true);
    try {
      const r = await fn();
      if (r !== null) {
        toast(ok);
        await refreshShift();
      }
    } catch (e) {
      toast(errorMessage(e), 'danger');
    } finally {
      setBusy(false);
    }
  };

  if (!shift && !canClose) {
    // EP-40: chỉ QL/Chủ mở ca (shift-cashier.md "Ai: Quản lý").
    return (
      <div className="mx-auto flex max-w-[480px] flex-col gap-3 rounded border border-line bg-surface p-4">
        <h2 className="m-0 text-lg">Chưa mở ca</h2>
        <InfoBox tone="warn">Chưa mở ca → POS không thu tiền được. Quản lý mở ca: đăng nhập Quản lý trên máy này (Đổi người), hoặc mở ở ứng dụng Quản lý → Ca / Két.</InfoBox>
      </div>
    );
  }

  if (!shift) {
    const cashiers = catalog?.staff.filter((s) => s.login && s.base !== 'none') ?? [];
    return (
      <div className="mx-auto flex max-w-[480px] flex-col gap-3 rounded border border-line bg-surface p-4">
        <h2 className="m-0 text-lg">Mở ca</h2>
        <InfoBox tone="info">Chưa mở ca → POS không thu tiền được.</InfoBox>
        <Field label="Tên ca">
          <Seg value={name} onChange={setName} options={[{ value: 'Ca sáng', label: 'Ca sáng' }, { value: 'Ca chiều', label: 'Ca chiều' }, { value: 'Ca tối', label: 'Ca tối' }]} />
        </Field>
        <Field label="NV order đứng quầy">
          <select value={cashier} onChange={(e) => setCashier(e.target.value)} className="min-h-[42px] rounded-btn border border-line bg-surface px-3">
            {cashiers.map((s) => (
              <option key={s.id} value={s.id}>{s.name}</option>
            ))}
          </select>
        </Field>
        <Field label="Tiền đầu ca">
          <Input num inputMode="numeric" value={opening ? formatMoney(money(opening)) : ''} onChange={(e) => setOpening(e.target.value)} />
        </Field>
        <Button
          variant="primary"
          size="lg"
          disabled={busy || !opening}
          onClick={() => {
            const id = uuidv7();
            void run(() => api('POST', '/shifts/open', { id, name, cashier_id: cashier, opening_cash: money(opening) }, { idempotencyKey: id }), 'Đã mở ca');
          }}
        >
          Mở ca
        </Button>
      </div>
    );
  }

  const countedV = money(counted);
  const diff = cash && counted ? countedV - cash.expected : null;
  return (
    <div className="grid gap-4 md:grid-cols-2">
      <div className="flex flex-col gap-3 rounded border border-line bg-surface p-4">
        <h2 className="m-0 text-lg">
          {shift.name} · mở lúc {formatClock(Date.parse(shift.opened_at))}
        </h2>
        {outboxCount ? <InfoBox tone="warn">Còn {outboxCount} mục chưa gửi lên server — chưa chốt ca được (OFF-07).</InfoBox> : null}
        {!canClose ? (
          <>
            <div className="text-muted">Đếm toàn bộ tiền trong két rồi gõ số đếm được. Quản lý sẽ đối soát và xác nhận chốt ca.</div>
            {shift.staff_counted ? <InfoBox tone="info">Đã gửi số đếm. Quản lý sẽ đối soát và xác nhận chốt ca.</InfoBox> : null}
            <Field label="Tiền đếm được">
              <Input num inputMode="numeric" value={counted ? formatMoney(countedV) : ''} onChange={(e) => setCounted(e.target.value)} />
            </Field>
            <Field label="Ghi chú (nếu có)">
              <Input value={note} maxLength={200} onChange={(e) => setNote(e.target.value)} placeholder="VD: Thối nhầm 1 khách 10.000₫" />
            </Field>
            <Button variant="primary" size="lg" disabled={busy || !counted} onClick={() => run(() => api('POST', `/shifts/${shift.id}/count`, { counted_cash: countedV, note: note || undefined }), 'Đã gửi số đếm')}>
              Gửi kết quả đếm
            </Button>
          </>
        ) : (
          <>
            {cash ? (
              <div className="flex flex-col gap-1 rounded-btn bg-surface-2 p-3">
                <Row k="Tiền đầu ca" v={cash.opening} />
                <Row k="+ Thu tiền mặt" v={cash.cash_in} />
                <Row k="+ Cọc nhận (tiền mặt)" v={cash.deposits} />
                <Row k="− Chi từ két" v={cash.expenses} />
                <Row k="− Hoàn tiền mặt" v={cash.refunds} />
                <div className="mt-1 flex justify-between border-t border-line pt-1 font-bold">
                  <span>= Két phải có</span>
                  <span>{formatVnd(cash.expected)}</span>
                </div>
              </div>
            ) : null}
            <Field label="Tiền đếm thực tế">
              <Input num inputMode="numeric" value={counted ? formatMoney(countedV) : ''} onChange={(e) => setCounted(e.target.value)} />
            </Field>
            {diff != null ? (
              <InfoBox tone={diff === 0 ? 'info' : Math.abs(diff) <= cashLimit ? 'warn' : 'danger'}>
                {diff === 0 ? 'Khớp' : diff > 0 ? `Thừa ${formatVnd(diff)}` : `Thiếu ${formatVnd(-diff)}`}
                {Math.abs(diff) > cashLimit ? ` — lệch quá ${formatVnd(cashLimit)}, máy sẽ báo chủ` : ''}
              </InfoBox>
            ) : null}
            <Field label={diff ? 'Lý do lệch (bắt buộc)' : 'Ghi chú'}>
              <Input value={note} maxLength={200} onChange={(e) => setNote(e.target.value)} />
            </Field>
            <Field label="Để lại trong két (tiền đầu ca sau)">
              <Input num inputMode="numeric" value={keep ? formatMoney(money(keep)) : ''} onChange={(e) => setKeep(e.target.value)} />
            </Field>
            {counted && keep ? <div className="text-muted">Nộp chủ: <b>{formatVnd(countedV - money(keep))}</b></div> : null}
            <Button
              variant="primary"
              size="lg"
              disabled={busy || !counted || !keep || outboxCount > 0 || (!!diff && !note.trim())}
              onClick={() =>
                run(
                  () => withApproval(`Chốt ca ${shift.name}`, (token) => api('POST', `/shifts/${shift.id}/close`, { counted_cash: countedV, keep_cash: money(keep), note: note || undefined }, { idempotencyKey: uuidv7(), approverToken: token })),
                  'Đã chốt ca',
                )
              }
            >
              Xác nhận chốt ca
            </Button>
          </>
        )}
      </div>
      <ExpenseForm />
    </div>
  );
}

function Row({ k, v }: { k: string; v: number }) {
  return (
    <div className="flex justify-between">
      <span className="text-muted">{k}</span>
      <span>{formatMoney(v)}</span>
    </div>
  );
}

/** expense.md "7 Danh mục chi (EXP_CAT)". */
const CATEGORIES = [
  ['nhapthit', 'Nhập thịt'],
  ['nhapphu', 'Nhập phụ'],
  ['than', 'Than, gas'],
  ['da', 'Đá'],
  ['dien', 'Điện nước'],
  ['luong', 'Lương'],
  ['khac', 'Khác'],
] as const;
const CAT_LABEL: Record<string, string> = Object.fromEntries(CATEGORIES);

const EXP_STATUS: Record<string, string> = { done: 'Đã chi', pending: 'Chờ duyệt', approved: 'Đã duyệt', rejected: 'Từ chối' };

interface MyExpense {
  id: string;
  category: string;
  description: string;
  amount: number;
  status: 'done' | 'pending' | 'approved' | 'rejected';
  staff_id: string;
  voided_at: string | null;
  void_reason: string | null;
  created_at: string;
}

/** Tải ảnh hóa đơn (EP-36) — dùng chung shared/photo.ts. */
const uploadReceipt = (file: File) => uploadPhoto(file);

/**
 * Chi từ két (expense.md): NV order bắt buộc chụp ảnh hóa đơn; QL khuyến khích.
 * Trong hạn mức → chi ngay; vượt → phiếu "Chờ duyệt" gửi QL/Chủ duyệt từ xa (approval-workflow.md).
 */
function ExpenseForm() {
  const session = usePos((s) => s.session)!;
  const isStaff = session.staff.base === 'staff';
  const [category, setCategory] = useState<string>('than');
  const [desc, setDesc] = useState('');
  const [amount, setAmount] = useState('');
  const [photo, setPhoto] = useState<string | null>(null);
  const [uploading, setUploading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [mine, setMine] = useState<MyExpense[]>([]);
  const fileRef = useRef<HTMLInputElement>(null);
  const allowed = hasPerm('cash.expense') !== 'no';
  const load = () =>
    api<{ items: MyExpense[] }>('GET', '/expenses').then(
      (r) => setMine(r.items.filter((x) => x.staff_id === session.staff.id && !x.voided_at)),
      () => undefined,
    );
  useEffect(() => {
    if (allowed) void load();
  }, [allowed]);
  if (!allowed) return null;
  const submit = async () => {
    setBusy(true);
    const id = uuidv7();
    try {
      const v = money(amount);
      const r = await api<{ status: 'done' | 'pending'; message: string }>(
        'POST',
        '/expenses',
        { id, category, description: desc.trim(), amount: v, source: 'cash', photo },
        { idempotencyKey: id },
      );
      toast(r.status === 'pending' ? 'Vượt hạn mức — đã gửi yêu cầu duyệt' : 'Đã ghi khoản chi');
      setDesc('');
      setAmount('');
      setPhoto(null);
      void load();
    } catch (e) {
      toast(errorMessage(e), 'danger');
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="flex flex-col gap-3 rounded border border-line bg-surface p-4">
      <h2 className="m-0 text-lg">Chi từ két</h2>
      <Field label="Danh mục">
        <select value={category} onChange={(e) => setCategory(e.target.value)} className="min-h-[42px] rounded-btn border border-line bg-surface px-3">
          {CATEGORIES.map(([v, l]) => (
            <option key={v} value={v}>{l}</option>
          ))}
        </select>
      </Field>
      <Field label="Ghi chú">
        <Input value={desc} maxLength={200} onChange={(e) => setDesc(e.target.value)} />
      </Field>
      <Field label="Số tiền">
        <Input num inputMode="numeric" value={amount ? formatMoney(money(amount)) : ''} onChange={(e) => setAmount(e.target.value)} />
      </Field>
      <Field label={isStaff ? 'Ảnh hóa đơn (bắt buộc)' : 'Ảnh hóa đơn (khuyến khích)'}>
        <div className="flex items-center gap-2">
          <input
            ref={fileRef}
            type="file"
            accept="image/*"
            capture="environment"
            className="hidden"
            onChange={async (e) => {
              const f = e.target.files?.[0];
              e.target.value = '';
              if (!f) return;
              setUploading(true);
              try {
                setPhoto(await uploadReceipt(f));
              } catch (x) {
                toast(x instanceof Error ? x.message : 'Không tải được ảnh lên', 'danger');
              } finally {
                setUploading(false);
              }
            }}
          />
          <Button disabled={uploading} onClick={() => fileRef.current?.click()}>
            {uploading ? 'Đang tải ảnh…' : photo ? 'Chụp lại' : 'Chụp ảnh hóa đơn'}
          </Button>
          {photo ? <span className="font-semibold text-accent">Đã có ảnh</span> : null}
        </div>
      </Field>
      {isStaff && !photo ? <div className="text-sm text-muted">Không có ảnh hóa đơn thì không chi được.</div> : null}
      <Button variant="primary" disabled={busy || uploading || !desc.trim() || !amount || (isStaff && !photo)} onClick={submit}>
        Ghi khoản chi
      </Button>
      {mine.length ? (
        <div className="flex flex-col gap-1">
          <div className="flex items-center justify-between">
            <span className="text-label font-semibold uppercase text-muted">Phiếu chi của tôi hôm nay</span>
            <Button size="sm" variant="ghost" onClick={() => void load()}>
              Tải lại
            </Button>
          </div>
          {mine.map((x) => (
            <div key={x.id} className="flex items-center gap-2 text-sm">
              <span className="w-12 text-muted">{formatClock(Date.parse(x.created_at))}</span>
              <span className="flex-1 truncate">
                {CAT_LABEL[x.category] ?? x.category} · {x.description}
              </span>
              <span className="font-semibold">{formatMoney(x.amount)}</span>
              <Pill tone={x.status === 'pending' ? 'low' : x.status === 'rejected' ? 'danger' : x.status === 'approved' ? 'new' : 'ready'}>{EXP_STATUS[x.status] ?? x.status}</Pill>
            </div>
          ))}
          {mine.some((x) => x.status === 'rejected' && x.void_reason) ? (
            <div className="text-xs text-muted">
              Lý do từ chối: {mine.filter((x) => x.status === 'rejected' && x.void_reason).map((x) => `${x.description}: ${x.void_reason}`).join(' · ')}
            </div>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
