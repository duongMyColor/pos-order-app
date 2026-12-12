/**
 * Khuyến mãi — chỉ Chủ (ui/management-panel.md "Khuyến mãi", features/promotions.md, EP-61, quyền promo.edit).
 * Danh sách KM, tạo / sửa / bật-tắt, báo cáo hiệu quả KM. Không có giảm giá thủ công.
 */
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import clsx from 'clsx';
import { useState } from 'react';
import { businessDate, formatPermille, formatVnd, type MenuItem, type MenuUnit, type OrderChannel, type Promotion, type PromoUnitQty } from '@pos/shared';
import { Button, EmptyState, Field, InfoBox, Input, Modal, Pill, Seg, Switch, Tabs, toast } from '../../../design-system/components';
import { api, errorMessage } from '../../../shared/api';
import { can } from '../session';
import { Card, IntInput, MoneyInput, PermilleInput, Section, Select, ToggleChips } from './form';
import { KpiCard } from './ui';

type PromoRow = Promotion & { created_at: string };
type PType = Promotion['type'];
const TYPE_LABEL: Record<PType, string> = { pct: 'Giảm %', amt: 'Giảm tiền', gift: 'Tặng món', combo: 'Combo' };
const CHANNELS: Array<{ value: OrderChannel; label: string }> = [
  { value: 'counter', label: 'Mang về' },
  { value: 'dine_in', label: 'Ăn tại chỗ' },
  { value: 'table', label: 'Bàn' },
  { value: 'preorder', label: 'Hẹn lấy' },
  { value: 'delivery', label: 'Grab/Shopee' },
];
const WEEKDAYS = [1, 2, 3, 4, 5, 6, 7].map((d) => ({ value: d, label: d === 7 ? 'CN' : `T${d + 1}` }));
const onErr = (e: unknown) => toast(errorMessage(e), 'danger');

interface Catalog {
  items: MenuItem[];
  units: MenuUnit[];
}
const useCatalog = () => useQuery({ queryKey: ['catalog'], queryFn: () => api<Catalog>('GET', '/bootstrap') });

function unitName(cat: Catalog | undefined, unitId: string) {
  const u = cat?.units.find((x) => x.id === unitId);
  const i = u && cat?.items.find((x) => x.id === u.item_id);
  return u && i ? `${i.name} ${u.name}` : unitId;
}

function describe(p: Promotion, cat: Catalog | undefined): string {
  const list = (a: PromoUnitQty[] | null) => (a ?? []).map((x) => `${x.qty}× ${unitName(cat, x.unit_id)}`).join(' + ');
  const parts: string[] = [];
  if (p.type === 'pct') parts.push(`Giảm ${formatPermille(p.value)}${p.max_discount != null ? `, tối đa ${formatVnd(p.max_discount)}` : ''}`);
  if (p.type === 'amt') parts.push(`Giảm ${formatVnd(p.value)}`);
  if (p.type === 'gift') parts.push(`Mua ${list(p.buy)} tặng ${list(p.gift)}`);
  if (p.type === 'combo') parts.push(`${list(p.combo)} = ${formatVnd(p.value)}`);
  if (p.min_order) parts.push(`đơn từ ${formatVnd(p.min_order)}`);
  if (p.hours) parts.push(`${p.hours[0]}h–${p.hours[1]}h`);
  if (p.weekdays?.length) parts.push(p.weekdays.map((d) => WEEKDAYS[d - 1]?.label).join(','));
  if (p.channels?.length) parts.push(p.channels.map((c) => CHANNELS.find((x) => x.value === c)?.label ?? c).join(', '));
  if (p.start_date || p.end_date) parts.push(`${p.start_date ?? '…'} → ${p.end_date ?? '…'}`);
  return parts.join(' · ');
}

export default function Promotions() {
  const [tab, setTab] = useState<'list' | 'report'>('list');
  if (can('promo.edit') !== 'yes') return <InfoBox tone="warn">Chỉ chủ quán quản lý khuyến mãi.</InfoBox>;
  return (
    <div className="flex flex-col gap-4">
      <Tabs value={tab} onChange={setTab} tabs={[{ value: 'list', label: 'Khuyến mãi' }, { value: 'report', label: 'Báo cáo KM' }]} />
      {tab === 'list' ? <PromoList /> : <PromoReport />}
    </div>
  );
}

function PromoList() {
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ['promotions'], queryFn: () => api<{ items: PromoRow[] }>('GET', '/promotions') });
  const cat = useCatalog();
  const [edit, setEdit] = useState<PromoRow | 'new' | null>(null);
  const toggle = useMutation({
    mutationFn: (x: { id: string; active: boolean }) => api('PATCH', `/promotions/${x.id}`, { active: x.active }),
    onSuccess: (_r, x) => (toast(x.active ? 'Đã bật KM' : 'Đã tắt KM'), void qc.invalidateQueries({ queryKey: ['promotions'] })),
    onError: onErr,
  });
  if (q.isLoading) return <EmptyState>Đang tải…</EmptyState>;
  if (!q.data) return <EmptyState>Không tải được khuyến mãi</EmptyState>;
  return (
    <Section title={`Khuyến mãi (${q.data.items.length})`} action={<Button size="sm" variant="primary" onClick={() => setEdit('new')}>+ Tạo KM</Button>}>
      <InfoBox>Máy tự áp KM có lợi nhất cho khách, không cộng dồn. NV không nhập giảm giá tay.</InfoBox>
      {!q.data.items.length ? <EmptyState>Chưa có khuyến mãi</EmptyState> : null}
      <div className="flex flex-col gap-2">
        {q.data.items.map((p) => {
          const expired = !!p.end_date && p.end_date < businessDate(Date.now());
          const full = p.usage_limit != null && p.used >= p.usage_limit;
          return (
            <Card key={p.id} className={clsx(!p.active && 'opacity-70')}>
              <div className="flex items-start gap-3">
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2 font-semibold">
                    {p.name}
                    <Pill tone="stock">{TYPE_LABEL[p.type]}</Pill>
                    {expired ? <Pill tone="danger">Hết hạn</Pill> : null}
                    {full ? <Pill tone="low">Hết lượt</Pill> : null}
                  </div>
                  <div className="text-sm text-muted">{describe(p, cat.data)}</div>
                  <div className="text-sm text-muted">
                    Đã dùng {p.used}
                    {p.usage_limit != null ? `/${p.usage_limit}` : ''} lượt{p.per_customer != null ? ` · ${p.per_customer} lượt/khách` : ''}
                  </div>
                </div>
                <div className="flex flex-col items-end gap-2">
                  <Switch checked={p.active} label={`Bật ${p.name}`} onChange={(v) => toggle.mutate({ id: p.id, active: v })} />
                  <Button size="sm" onClick={() => setEdit(p)}>Sửa</Button>
                </div>
              </div>
            </Card>
          );
        })}
      </div>
      {edit ? <PromoForm row={edit === 'new' ? null : edit} cat={cat.data} onClose={() => setEdit(null)} /> : null}
    </Section>
  );
}

function UnitQtyList({ label, value, onChange, cat }: { label: string; value: PromoUnitQty[]; onChange: (v: PromoUnitQty[]) => void; cat: Catalog | undefined }) {
  const [unit, setUnit] = useState('');
  const units = (cat?.units ?? []).map((u) => ({ id: u.id, label: unitName(cat, u.id) })).sort((a, b) => a.label.localeCompare(b.label, 'vi'));
  return (
    <Field label={label}>
      <div className="flex flex-col gap-2">
        {value.map((x, i) => (
          <div key={x.unit_id} className="flex items-center gap-2">
            <span className="flex-1">{unitName(cat, x.unit_id)}</span>
            <div className="w-20">
              <IntInput value={x.qty} max={99} onChange={(v) => onChange(value.map((y, j) => (j === i ? { ...y, qty: Math.max(1, v ?? 1) } : y)))} />
            </div>
            <Button size="sm" variant="ghost" aria-label="Bỏ" onClick={() => onChange(value.filter((_, j) => j !== i))}>×</Button>
          </div>
        ))}
        <div className="flex gap-2">
          <Select value={unit} onChange={(e) => setUnit(e.target.value)}>
            <option value="">— Chọn món —</option>
            {units.filter((u) => !value.some((x) => x.unit_id === u.id)).map((u) => <option key={u.id} value={u.id}>{u.label}</option>)}
          </Select>
          <Button size="sm" disabled={!unit} onClick={() => (onChange([...value, { unit_id: unit, qty: 1 }]), setUnit(''))}>Thêm</Button>
        </div>
      </div>
    </Field>
  );
}

function PromoForm({ row, cat, onClose }: { row: PromoRow | null; cat: Catalog | undefined; onClose: () => void }) {
  const qc = useQueryClient();
  const [name, setName] = useState(row?.name ?? '');
  const [type, setType] = useState<PType>(row?.type ?? 'pct');
  const [pct, setPct] = useState<number | null>(row?.type === 'pct' ? row.value : 100);
  const [amount, setAmount] = useState<number | null>(row && row.type !== 'pct' ? row.value : null);
  const [maxDiscount, setMaxDiscount] = useState<number | null>(row?.max_discount ?? null);
  const [minOrder, setMinOrder] = useState<number | null>(row?.min_order || null);
  const [buy, setBuy] = useState<PromoUnitQty[]>(row?.buy ?? []);
  const [gift, setGift] = useState<PromoUnitQty[]>(row?.gift ?? []);
  const [combo, setCombo] = useState<PromoUnitQty[]>(row?.combo ?? []);
  const [useHours, setUseHours] = useState(!!row?.hours);
  const [hours, setHours] = useState<[number, number]>(row?.hours ?? [14, 16]);
  const [weekdays, setWeekdays] = useState<number[]>(row?.weekdays ?? []);
  const [channels, setChannels] = useState<OrderChannel[]>(row?.channels ?? []);
  const [start, setStart] = useState(row?.start_date ?? '');
  const [end, setEnd] = useState(row?.end_date ?? '');
  const [limit, setLimit] = useState<number | null>(row?.usage_limit ?? null);
  const [perCustomer, setPerCustomer] = useState<number | null>(row?.per_customer ?? null);
  const [active, setActive] = useState(row?.active ?? true);

  const payload = {
    name: name.trim(),
    type,
    value: type === 'pct' ? pct ?? 0 : type === 'gift' ? 0 : amount ?? 0,
    max_discount: type === 'pct' ? maxDiscount : null,
    min_order: minOrder ?? 0,
    buy: type === 'gift' ? buy : null,
    gift: type === 'gift' ? gift : null,
    combo: type === 'combo' ? combo : null,
    hours: useHours ? hours : null,
    weekdays: weekdays.length ? weekdays : null,
    channels: channels.length ? channels : null,
    start_date: start || null,
    end_date: end || null,
    usage_limit: limit,
    per_customer: perCustomer,
    active,
  };
  const problem =
    !payload.name ? 'Nhập tên KM'
    : type === 'pct' && !(payload.value >= 1 && payload.value <= 1000) ? 'Giảm % phải từ 0,1% đến 100%'
    : (type === 'amt' || type === 'combo') && payload.value < 1 ? (type === 'combo' ? 'Nhập giá combo' : 'Nhập số tiền giảm')
    : type === 'gift' && (!buy.length || !gift.length) ? 'Chọn món mua và món tặng'
    : type === 'combo' && !combo.length ? 'Chọn món trong combo'
    : useHours && hours[0] >= hours[1] ? 'Giờ bắt đầu phải trước giờ kết thúc'
    : start && end && start > end ? 'Ngày bắt đầu phải trước ngày kết thúc'
    : null;
  const comboFull = combo.reduce((a, x) => a + (cat?.units.find((u) => u.id === x.unit_id)?.price ?? 0) * x.qty, 0);
  const m = useMutation({
    mutationFn: () => (row ? api('PATCH', `/promotions/${row.id}`, payload) : api('POST', '/promotions', payload)),
    onSuccess: () => (toast(row ? 'Đã lưu KM' : 'Đã tạo KM'), void qc.invalidateQueries({ queryKey: ['promotions'] }), void qc.invalidateQueries({ queryKey: ['catalog'] }), onClose()),
    onError: onErr,
  });
  const hourOpts = Array.from({ length: 25 }, (_, h) => h);
  return (
    <Modal
      wide
      title={row ? `Sửa KM · ${row.name}` : 'Tạo khuyến mãi'}
      onClose={onClose}
      footer={
        <div className="flex w-full flex-col gap-2">
          {problem ? <div className="text-sm text-danger">{problem}</div> : null}
          <Button variant="primary" size="lg" block disabled={!!problem || m.isPending} onClick={() => m.mutate()}>Lưu</Button>
        </div>
      }
    >
      <div className="flex flex-col gap-3">
        <Field label="Tên">
          <Input autoFocus value={name} maxLength={60} placeholder='VD: "Flash sale chiều"' onChange={(e) => setName(e.target.value)} />
        </Field>
        <Field label="Loại">
          <Seg value={type} onChange={setType} options={(Object.keys(TYPE_LABEL) as PType[]).map((k) => ({ value: k, label: TYPE_LABEL[k] }))} />
        </Field>
        {type === 'pct' ? (
          <div className="grid grid-cols-2 gap-3">
            <Field label="Giảm">
              <PermilleInput value={pct} onChange={setPct} />
            </Field>
            <Field label="Giảm tối đa" hint="Để trống = không giới hạn">
              <MoneyInput value={maxDiscount} onChange={setMaxDiscount} />
            </Field>
          </div>
        ) : null}
        {type === 'amt' ? (
          <Field label="Số tiền giảm">
            <MoneyInput value={amount} onChange={setAmount} />
          </Field>
        ) : null}
        {type === 'gift' ? (
          <>
            <UnitQtyList label="Khi mua" value={buy} onChange={setBuy} cat={cat} />
            <UnitQtyList label="Tặng (0₫, vẫn gửi bếp)" value={gift} onChange={setGift} cat={cat} />
          </>
        ) : null}
        {type === 'combo' ? (
          <>
            <UnitQtyList label="Món trong combo" value={combo} onChange={setCombo} cat={cat} />
            <Field label="Giá combo" hint={comboFull ? `Giá lẻ cộng lại: ${formatVnd(comboFull)}` : undefined}>
              <MoneyInput value={amount} onChange={setAmount} />
            </Field>
          </>
        ) : null}

        <div className="mt-2 text-label font-semibold uppercase text-muted">Điều kiện</div>
        <Field label="Đơn tối thiểu" hint="Để trống = không yêu cầu">
          <MoneyInput value={minOrder} onChange={setMinOrder} />
        </Field>
        <Field label="Kênh" hint="Không chọn = mọi kênh">
          <ToggleChips value={channels} options={CHANNELS} onChange={setChannels} />
        </Field>
        <Field label="Thứ" hint="Không chọn = mọi ngày">
          <ToggleChips value={weekdays} options={WEEKDAYS} onChange={setWeekdays} />
        </Field>
        <div className="flex flex-col gap-2">
          <label className="flex items-center gap-2">
            <Switch checked={useHours} label="Theo khung giờ" onChange={setUseHours} /> Theo khung giờ (flash sale)
          </label>
          {useHours ? (
            <div className="grid grid-cols-2 gap-2">
              <Select value={hours[0]} onChange={(e) => setHours([Number(e.target.value), hours[1]])} aria-label="Từ giờ">
                {hourOpts.slice(0, 24).map((h) => <option key={h} value={h}>Từ {h}h</option>)}
              </Select>
              <Select value={hours[1]} onChange={(e) => setHours([hours[0], Number(e.target.value)])} aria-label="Đến giờ">
                {hourOpts.slice(1).map((h) => <option key={h} value={h}>Đến {h}h</option>)}
              </Select>
            </div>
          ) : null}
        </div>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Từ ngày">
            <Input type="date" value={start} onChange={(e) => setStart(e.target.value)} />
          </Field>
          <Field label="Đến ngày">
            <Input type="date" value={end} onChange={(e) => setEnd(e.target.value)} />
          </Field>
        </div>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Tổng lượt dùng" hint="Trống = không giới hạn">
            <IntInput value={limit} onChange={(v) => setLimit(v ? v : null)} />
          </Field>
          <Field label="Lượt mỗi khách" hint="Cần SĐT khách">
            <IntInput value={perCustomer} max={1000} onChange={(v) => setPerCustomer(v ? v : null)} />
          </Field>
        </div>
        <label className="flex items-center justify-between gap-2">
          <span className="font-semibold">Bật khuyến mãi</span>
          <Switch checked={active} label="Bật khuyến mãi" onChange={setActive} />
        </label>
      </div>
    </Modal>
  );
}

interface Report {
  from: string;
  to: string;
  days: number;
  items: Array<{ id: string; name: string; type: PType; active: boolean; used_total: number; orders: number; discount: number; revenue: number }>;
  with_promo: { orders: number; revenue: number; discount: number };
  without_promo: { orders: number; revenue: number };
  cost_per_day: number;
}

function PromoReport() {
  const today = businessDate(Date.now());
  const [from, setFrom] = useState(businessDate(Date.now() - 29 * 86_400_000));
  const [to, setTo] = useState(today);
  const q = useQuery({ queryKey: ['promo-report', from, to], queryFn: () => api<Report>('GET', `/promotions/report?from=${from}&to=${to}`), enabled: !!from && !!to && from <= to });
  const r = q.data;
  const avg = (rev: number, n: number) => (n ? formatVnd(Math.round(rev / n)) : '—');
  return (
    <div className="flex flex-col gap-4">
      <div className="grid grid-cols-2 gap-3">
        <Field label="Từ ngày">
          <Input type="date" value={from} max={to} onChange={(e) => setFrom(e.target.value)} />
        </Field>
        <Field label="Đến ngày">
          <Input type="date" value={to} max={today} onChange={(e) => setTo(e.target.value)} />
        </Field>
      </div>
      {q.isLoading ? <EmptyState>Đang tải…</EmptyState> : null}
      {r ? (
        <>
          <div className="grid grid-cols-12 gap-3.5">
            <KpiCard label="Đơn có KM" value={r.with_promo.orders} sub={`Doanh thu ${formatVnd(r.with_promo.revenue)}`} />
            <KpiCard label="Đơn không KM" value={r.without_promo.orders} sub={`Doanh thu ${formatVnd(r.without_promo.revenue)}`} />
            <KpiCard label="Tổng giảm" value={formatVnd(r.with_promo.discount)} sub={`${r.days} ngày`} tone="warn" />
            <KpiCard label="Chi phí KM / ngày" value={formatVnd(r.cost_per_day)} />
          </div>
          <InfoBox>
            TB/đơn có KM: <b>{avg(r.with_promo.revenue, r.with_promo.orders)}</b> · không KM: <b>{avg(r.without_promo.revenue, r.without_promo.orders)}</b>. Tặng món không tính vào "Tổng giảm".
          </InfoBox>
          <div className="overflow-x-auto rounded border border-line bg-surface">
            <table className="w-full min-w-[560px] border-collapse text-left">
              <thead>
                <tr className="text-label uppercase text-muted">
                  <th className="px-3 py-2">Khuyến mãi</th>
                  <th className="px-3 py-2 text-right">Lượt (kỳ)</th>
                  <th className="px-3 py-2 text-right">Tổng giảm</th>
                  <th className="px-3 py-2 text-right">Doanh thu đơn</th>
                  <th className="px-3 py-2 text-right">Tổng lượt</th>
                </tr>
              </thead>
              <tbody>
                {r.items.map((x) => (
                  <tr key={x.id} className="border-t border-line">
                    <td className="px-3 py-2">
                      {x.name} <span className="text-sm text-muted">· {TYPE_LABEL[x.type]}{x.active ? '' : ' · tắt'}</span>
                    </td>
                    <td className="px-3 py-2 text-right">{x.orders}</td>
                    <td className="px-3 py-2 text-right">{formatVnd(x.discount)}</td>
                    <td className="px-3 py-2 text-right">{formatVnd(x.revenue)}</td>
                    <td className="px-3 py-2 text-right">{x.used_total}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      ) : null}
    </div>
  );
}
