/** Hộp thoại nhập liệu Sổ sách (giữ nguyên nghiệp vụ, API EP-54). */
import { useState } from 'react';
import { formatVnd, uuidv7 } from '@pos/shared';
import { Button, Field, InfoBox, Input, Modal, Seg } from '../../../design-system/components';
import { api } from '../../../shared/api';
import { APP_SOURCES, GROUP_LABEL, IN_GROUPS, OUT_GROUPS, PERIOD_GROUPS, moneyInput, parseMoney, sel, today, useMut, vnDate, type AppDebt, type Asset, type Debt, type Line } from './shared';

export function EntryForm({ mode, line, onClose }: { mode: 'create' | 'edit' | 'adjust'; line?: Line; onClose: () => void }) {
  const adj = mode === 'adjust' || line?.group === 'dieuchinh';
  const [dir, setDir] = useState<'in' | 'out'>(line?.direction ?? 'out');
  const [group, setGroup] = useState(adj ? 'dieuchinh' : line?.group ?? 'khac');
  const [fund, setFund] = useState<string>(mode === 'adjust' ? line?.fund === 'app' ? 'none' : line?.fund ?? 'cash' : line?.fund ?? 'cash');
  const [amount, setAmount] = useState(mode === 'edit' && line ? String(line.amount) : '');
  const [day, setDay] = useState(mode === 'edit' && line ? line.day : today());
  const [desc, setDesc] = useState(mode === 'edit' && line ? line.description : mode === 'adjust' && line ? `Điều chỉnh: ${line.description} (${vnDate(line.day)})` : '');
  const [doc, setDoc] = useState(mode === 'edit' ? line?.doc ?? '' : '');
  const [period, setPeriod] = useState(line?.period ?? today().slice(0, 7));
  const [appSource, setAppSource] = useState(APP_SOURCES[0]!);
  const [reason, setReason] = useState('');
  const groups = dir === 'in' ? IN_GROUPS : OUT_GROUPS;
  const payload = () => ({
    day,
    group,
    direction: group === 'dieuchinh' ? dir : undefined,
    fund,
    amount: parseMoney(amount),
    description: desc.trim(),
    doc: doc.trim() || null,
    period: PERIOD_GROUPS.includes(group) ? period : null,
    app_source: group === 'appve' ? appSource : null,
  });
  const m = useMut(
    () => {
      if (mode === 'edit' && line) return api('POST', `/books/entries/${line.id}/edit`, { ...payload(), reason: reason.trim() });
      const id = uuidv7();
      return api('POST', '/books/entries', { id, ...payload() }, { idempotencyKey: id });
    },
    mode === 'edit' ? 'Đã sửa dòng sổ' : 'Đã ghi sổ',
    [['books']],
    onClose,
  );
  const valid = parseMoney(amount) > 0 && desc.trim() && (mode !== 'edit' || reason.trim());
  return (
    <Modal
      title={mode === 'edit' ? 'Sửa khoản' : mode === 'adjust' ? 'Tạo dòng điều chỉnh' : 'Thêm khoản'}
      onClose={onClose}
      footer={<Button variant="primary" block disabled={!valid || m.isPending} onClick={() => m.mutate()}>Lưu</Button>}
    >
      <div className="flex flex-col gap-3">
        {mode === 'adjust' ? <InfoBox tone="info">Ngày {line ? vnDate(line.day) : ''} đã khóa — không sửa được dòng cũ, máy tạo dòng "Điều chỉnh" mới vào ngày chưa khóa.</InfoBox> : null}
        <Seg value={dir} onChange={(v) => { setDir(v); if (!adj) setGroup(v === 'in' ? 'thukhac' : 'khac'); }} options={[{ value: 'in', label: 'Thu' }, { value: 'out', label: 'Chi' }]} />
        {!adj ? (
          <Field label="Nhóm">
            <select className={sel} value={group} onChange={(e) => setGroup(e.target.value)}>
              {groups.map((g) => <option key={g} value={g}>{GROUP_LABEL[g]}</option>)}
            </select>
          </Field>
        ) : null}
        <Field label="Số tiền">
          <Input num inputMode="numeric" value={moneyInput(amount)} onChange={(e) => setAmount(e.target.value)} autoFocus />
        </Field>
        <Field label="Quỹ">
          <Seg
            value={fund}
            onChange={setFund}
            options={[{ value: 'cash', label: 'Tiền mặt' }, { value: 'bank', label: 'Ngân hàng' }, ...(adj ? [{ value: 'none', label: 'Không qua quỹ' }] : [])]}
          />
        </Field>
        {group === 'appve' ? (
          <Field label="App đã trả">
            <Seg value={appSource} onChange={setAppSource} options={APP_SOURCES.map((x) => ({ value: x, label: x }))} />
          </Field>
        ) : null}
        <Field label="Ngày">
          <Input type="date" value={day} max={today()} onChange={(e) => setDay(e.target.value)} />
        </Field>
        {PERIOD_GROUPS.includes(group) ? (
          <Field label="Tháng của chi phí" hint="Ghi chi phí của tháng trước / sau nếu cần">
            <Input type="month" value={period} onChange={(e) => setPeriod(e.target.value)} />
          </Field>
        ) : null}
        <Field label="Diễn giải">
          <Input value={desc} maxLength={200} onChange={(e) => setDesc(e.target.value)} />
        </Field>
        <Field label="Chứng từ (không bắt buộc)">
          <Input value={doc} maxLength={200} onChange={(e) => setDoc(e.target.value)} placeholder="Số phiếu, mã đối soát…" />
        </Field>
        {mode === 'edit' ? (
          <Field label="Lý do sửa (ghi nhật ký)">
            <Input value={reason} maxLength={200} onChange={(e) => setReason(e.target.value)} />
          </Field>
        ) : null}
      </div>
    </Modal>
  );
}

export function DeleteEntry({ line, onClose }: { line: Line; onClose: () => void }) {
  const [reason, setReason] = useState('');
  const [confirm, setConfirm] = useState(false);
  const m = useMut(() => api('POST', `/books/entries/${line.id}/delete`, { reason: reason.trim() }), 'Đã xóa dòng sổ', [['books']], onClose);
  return (
    <Modal
      title="Xóa dòng sổ"
      onClose={onClose}
      footer={
        <Button variant="danger" block disabled={!reason.trim() || m.isPending} onClick={() => (confirm ? m.mutate() : setConfirm(true))}>
          {confirm ? 'Bấm lần nữa để xóa' : 'Xóa'}
        </Button>
      }
    >
      <div className="flex flex-col gap-3">
        <div>
          <b>{line.group_label}</b> · {formatVnd(line.amount)} · {vnDate(line.day)}
          <div className="text-sm text-muted">{line.description}</div>
        </div>
        {line.pair_id ? <InfoBox tone="warn">Dòng chuyển quỹ: xóa cả cặp (1 chi + 1 thu). Muốn sửa thì xóa rồi tạo lại.</InfoBox> : null}
        <Field label="Lý do xóa (ghi nhật ký)">
          <Input value={reason} maxLength={200} onChange={(e) => setReason(e.target.value)} autoFocus />
        </Field>
      </div>
    </Modal>
  );
}

export function TransferForm({ onClose }: { onClose: () => void }) {
  const [from, setFrom] = useState<'cash' | 'bank'>('cash');
  const [amount, setAmount] = useState('');
  const [day, setDay] = useState(today());
  const [desc, setDesc] = useState('');
  const m = useMut(
    () => {
      const id = uuidv7();
      return api('POST', '/books/transfers', { id, from, amount: parseMoney(amount), day, description: desc.trim() || undefined }, { idempotencyKey: id });
    },
    'Đã ghi chuyển quỹ',
    [['books']],
    onClose,
  );
  return (
    <Modal title="⇄ Chuyển quỹ" onClose={onClose} footer={<Button variant="primary" block disabled={parseMoney(amount) <= 0 || m.isPending} onClick={() => m.mutate()}>Ghi</Button>}>
      <div className="flex flex-col gap-3">
        <Seg value={from} onChange={setFrom} options={[{ value: 'cash', label: 'Tiền mặt → Ngân hàng' }, { value: 'bank', label: 'Ngân hàng → Tiền mặt' }]} />
        <Field label="Số tiền"><Input num inputMode="numeric" value={moneyInput(amount)} onChange={(e) => setAmount(e.target.value)} autoFocus /></Field>
        <Field label="Ngày" hint="Không ghi ngày tương lai, không ghi ngày đã khóa"><Input type="date" value={day} max={today()} onChange={(e) => setDay(e.target.value)} /></Field>
        <Field label="Diễn giải"><Input value={desc} maxLength={200} onChange={(e) => setDesc(e.target.value)} placeholder="VD: Nộp tiền két vào tài khoản" /></Field>
      </div>
    </Modal>
  );
}

export function PayDebt({ debt, onClose }: { debt: Debt; onClose: () => void }) {
  const [method, setMethod] = useState<'bank' | 'cash'>('bank');
  const m = useMut(
    () => {
      const id = uuidv7();
      return api('POST', '/books/debts/pay', { kind: debt.kind, id: debt.id, method }, { idempotencyKey: id });
    },
    'Đã trả nợ — máy đã ghi Sổ chi',
    [['books']],
    onClose,
  );
  return (
    <Modal title={`Trả nợ ${debt.supplier}`} onClose={onClose} footer={<Button variant="primary" block disabled={m.isPending} onClick={() => m.mutate()}>Xác nhận trả {formatVnd(debt.amount)}</Button>}>
      <div className="flex flex-col gap-3">
        <div className="text-sm text-muted">{vnDate(debt.day)} · {debt.item}</div>
        <Seg value={method} onChange={setMethod} options={[{ value: 'bank', label: 'Chuyển khoản' }, { value: 'cash', label: 'Tiền két' }]} />
        {method === 'cash' ? <InfoBox tone="warn">Trả bằng tiền két sẽ trừ vào két ca đang mở.</InfoBox> : null}
      </div>
    </Modal>
  );
}

export function AppSettle({ app, onClose }: { app: AppDebt; onClose: () => void }) {
  const [amount, setAmount] = useState('');
  const [doc, setDoc] = useState('');
  const [extra, setExtra] = useState('');
  const m = useMut(
    () => {
      const id = uuidv7();
      return api('POST', '/books/app-settle', { id, source: app.source, amount: parseMoney(amount), doc: doc.trim() || undefined, extra_fee: parseMoney(extra) || undefined }, { idempotencyKey: id });
    },
    'Đã ghi "App trả tiền về" vào quỹ Ngân hàng',
    [['books']],
    onClose,
  );
  return (
    <Modal title={`Ghi ${app.source} đã trả`} onClose={onClose} footer={<Button variant="primary" block disabled={(!parseMoney(amount) && !parseMoney(extra)) || m.isPending} onClick={() => m.mutate()}>Ghi</Button>}>
      <div className="flex flex-col gap-3">
        <Field label="Số tiền app trả về"><Input num inputMode="numeric" value={moneyInput(amount)} onChange={(e) => setAmount(e.target.value)} autoFocus /></Field>
        <Field label="Mã đối soát"><Input value={doc} maxLength={100} onChange={(e) => setDoc(e.target.value)} /></Field>
        <Field label="App trừ thêm (nếu có)"><Input num inputMode="numeric" value={moneyInput(extra)} onChange={(e) => setExtra(e.target.value)} /></Field>
      </div>
    </Modal>
  );
}

export function UnlockMonth({ month, onClose }: { month: string; onClose: () => void }) {
  const [reason, setReason] = useState('');
  const m = useMut(
    () => {
      const id = uuidv7();
      return api('POST', '/books/unlock', { month, reason: reason.trim() }, { idempotencyKey: id });
    },
    `Đã mở khóa tháng ${month}`,
    [['books']],
    onClose,
  );
  return (
    <Modal title={`Mở khóa sổ tháng ${month}`} onClose={onClose} footer={<Button variant="danger" block disabled={!reason.trim() || m.isPending} onClick={() => m.mutate()}>Mở khóa</Button>}>
      <Field label="Lý do (bắt buộc, ghi nhật ký)"><Input value={reason} maxLength={200} onChange={(e) => setReason(e.target.value)} autoFocus /></Field>
    </Modal>
  );
}

export function AssetForm({ onClose }: { onClose: () => void }) {
  const [name, setName] = useState('');
  const [price, setPrice] = useState('');
  const [months, setMonths] = useState('36');
  const [bought, setBought] = useState(today());
  const [paid, setPaid] = useState<'bank' | 'cash' | 'existing'>('existing');
  const m = useMut(
    () => {
      const id = uuidv7();
      return api('POST', '/books/assets', { id, name: name.trim(), price: parseMoney(price), months: Number(months), bought_on: bought, paid_with: paid }, { idempotencyKey: id });
    },
    'Đã thêm tài sản',
    [['books']],
    onClose,
  );
  const mo = Number(months);
  const valid = name.trim() && parseMoney(price) > 0 && mo >= 1 && mo <= 120;
  return (
    <Modal title="Thêm tài sản" onClose={onClose} footer={<Button variant="primary" block disabled={!valid || m.isPending} onClick={() => m.mutate()}>Lưu</Button>}>
      <div className="flex flex-col gap-3">
        <Field label="Tên"><Input value={name} maxLength={100} onChange={(e) => setName(e.target.value)} placeholder="VD: Lò quay 1" autoFocus /></Field>
        <Field label="Giá mua"><Input num inputMode="numeric" value={moneyInput(price)} onChange={(e) => setPrice(e.target.value)} /></Field>
        <Field label="Số tháng sử dụng (1–120)" hint={valid ? `Khấu hao ${formatVnd(Math.round(parseMoney(price) / mo))}/tháng` : undefined}>
          <Input num inputMode="numeric" value={months} onChange={(e) => setMonths(e.target.value.replace(/\D/g, ''))} />
        </Field>
        <Field label="Ngày mua"><Input type="date" value={bought} max={today()} onChange={(e) => setBought(e.target.value)} /></Field>
        <Field label="Trả bằng" hint={paid === 'existing' ? 'Không ghi Sổ chi, chỉ khấu hao' : 'Máy ghi dòng "Mua tài sản" vào Sổ chi'}>
          <Seg value={paid} onChange={setPaid} options={[{ value: 'bank', label: 'Ngân hàng' }, { value: 'cash', label: 'Tiền mặt' }, { value: 'existing', label: 'Đã có từ trước' }]} />
        </Field>
      </div>
    </Modal>
  );
}

export function AssetOff({ asset, onClose }: { asset: Asset; onClose: () => void }) {
  const [reason, setReason] = useState('');
  const m = useMut(() => api('POST', `/books/assets/${asset.id}/deactivate`, { reason: reason.trim() }), 'Đã ngưng tài sản', [['books']], onClose);
  return (
    <Modal title={`Ngưng dùng ${asset.name}`} onClose={onClose} footer={<Button variant="danger" block disabled={!reason.trim() || m.isPending} onClick={() => m.mutate()}>Ngưng dùng</Button>}>
      <Field label="Lý do (ghi nhật ký)"><Input value={reason} maxLength={200} onChange={(e) => setReason(e.target.value)} autoFocus /></Field>
    </Modal>
  );
}
