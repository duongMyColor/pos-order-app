/**
 * Cài đặt — chỉ Chủ (ui/management-panel.md "Cài đặt"):
 *   Quán & ngân hàng QR (EP-64) · Menu & giá (EP-60, menu-pricing.md) · Phí nền tảng + chi phí cố định ·
 *   Thuế + số dư đầu quỹ (bookkeeping.md) · Giao diện Sáng/Tối/Theo máy (CLR-06, lưu trên từng máy).
 * Phân quyền nằm ở tab "NV" → "Vai trò & phân quyền". Máy in cấu hình trên Print Bridge (printing.md).
 */
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import clsx from 'clsx';
import { useState } from 'react';
import { buildVietQr, formatPermille, formatVnd, formatWeight, type Category, type MenuItem, type MenuUnit, type OptionGroup } from '@pos/shared';
import { Button, EmptyState, Field, InfoBox, Input, Modal, Pill, Seg, Switch, Tabs, toast } from '../../../design-system/components';
import { api, errorMessage } from '../../../shared/api';
import { QrCode } from '../../../shared/qr';
import { getTheme, setTheme, type ThemePref } from '../../../shared/theme';
import { can, useManage } from '../session';
import { Card, IntInput, MoneyInput, PermilleInput, Section, Select, ToggleChips } from './form';

const onErr = (e: unknown) => toast(errorMessage(e), 'danger');

type Sub = 'store' | 'menu' | 'fees' | 'tax' | 'theme';

export default function Settings() {
  const isOwner = useManage((s) => s.session?.staff.base === 'owner');
  const [tab, setTab] = useState<Sub>(isOwner ? 'store' : 'theme');
  const tabs: Array<{ value: Sub; label: string }> = [
    ...(isOwner ? [{ value: 'store' as const, label: 'Quán & ngân hàng' }] : []),
    ...(can('menu.price') === 'yes' ? [{ value: 'menu' as const, label: 'Menu & giá' }] : []),
    ...(isOwner ? [{ value: 'fees' as const, label: 'Phí app & chi phí' }, { value: 'tax' as const, label: 'Thuế & sổ' }] : []),
    { value: 'theme', label: 'Giao diện' },
  ];
  return (
    <div className="flex flex-col gap-4">
      <Tabs value={tab} onChange={setTab} tabs={tabs} />
      {tab === 'store' ? <StoreTab /> : null}
      {tab === 'menu' ? <MenuTab /> : null}
      {tab === 'fees' ? <FeesTab /> : null}
      {tab === 'tax' ? <TaxTab /> : null}
      {tab === 'theme' ? <ThemeTab /> : null}
    </div>
  );
}

// ================================================================= Thông tin quán (EP-64)
interface StoreSettings {
  id: string;
  name: string;
  address: string;
  phone: string;
  wifi_note: string;
  zalo_oa_url: string | null;
  bank_bin: string | null;
  bank_account: string | null;
  bank_account_name: string | null;
  milestone_gift_item_id: string | null;
  tax_rate: number;
  tax_vat: number;
  tax_pit: number;
  tax_threshold: number;
  tax_ex_app: boolean;
  tax_mode: 'all' | 'over';
  app_fee: { GrabFood: number; ShopeeFood: number };
  fixed_cost: { rent: number; salary: number; util: number; other: number };
  opening_cash: number | null;
  opening_bank: number | null;
  books_start: string | null;
  locked_until: string | null;
}

function useStore() {
  return useQuery({ queryKey: ['settings-store'], queryFn: async () => (await api<{ store: StoreSettings }>('GET', '/settings/store')).store });
}
function useSaveStore(msg = 'Đã lưu') {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (patch: Partial<StoreSettings>) => api<{ store: StoreSettings }>('PATCH', '/settings/store', patch),
    onSuccess: (r) => {
      toast(msg);
      qc.setQueryData(['settings-store'], r.store);
      if (r.store.name) useManage.setState({ storeName: r.store.name });
    },
    onError: onErr,
  });
}

function StoreTab() {
  const q = useStore();
  if (q.isLoading) return <EmptyState>Đang tải…</EmptyState>;
  if (!q.data) return <EmptyState>Không tải được cài đặt</EmptyState>;
  return <StoreForm key={q.data.id} st={q.data} />;
}

function StoreForm({ st }: { st: StoreSettings }) {
  const save = useSaveStore();
  const [f, setF] = useState({
    name: st.name,
    address: st.address,
    phone: st.phone,
    wifi_note: st.wifi_note,
    zalo_oa_url: st.zalo_oa_url ?? '',
    bank_bin: st.bank_bin ?? '',
    bank_account: st.bank_account ?? '',
    bank_account_name: st.bank_account_name ?? '',
    milestone_gift_item_id: st.milestone_gift_item_id ?? '',
  });
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF((x) => ({ ...x, [k]: e.target.value }));
  const menu = useQuery({ queryKey: ['catalog'], queryFn: () => api<{ items: MenuItem[] }>('GET', '/bootstrap') });
  const bankChanged = f.bank_bin !== (st.bank_bin ?? '') || f.bank_account !== (st.bank_account ?? '');
  const bankOk = (!f.bank_bin && !f.bank_account) || (/^\d{6}$/.test(f.bank_bin) && /^[0-9A-Za-z]{4,30}$/.test(f.bank_account));
  const submit = () => {
    if (bankChanged && !confirm('Đổi tài khoản nhận tiền QR? Mọi mã QR thanh toán sẽ chuyển tiền về tài khoản mới.')) return;
    save.mutate({
      name: f.name.trim(),
      address: f.address.trim(),
      phone: f.phone.trim(),
      wifi_note: f.wifi_note.trim(),
      zalo_oa_url: f.zalo_oa_url.trim() || null,
      bank_bin: f.bank_bin || null,
      bank_account: f.bank_account || null,
      bank_account_name: f.bank_account_name.trim() || null,
      milestone_gift_item_id: f.milestone_gift_item_id || null,
    });
  };
  const qr = bankOk && f.bank_bin && f.bank_account ? buildVietQr({ bankBin: f.bank_bin, accountNo: f.bank_account, amount: 1000, content: 'QQTEST' }) : null;
  return (
    <div className="flex flex-col gap-4">
      <Section title="Thông tin quán">
        <Card className="flex flex-col gap-3">
          <Field label="Tên quán"><Input value={f.name} maxLength={80} onChange={set('name')} /></Field>
          <Field label="Địa chỉ"><Input value={f.address} maxLength={200} onChange={set('address')} /></Field>
          <Field label="SĐT"><Input inputMode="tel" value={f.phone} maxLength={20} onChange={set('phone')} /></Field>
          <Field label="WiFi cho khách" hint="Hiện trên hóa đơn / màn hình khách"><Input value={f.wifi_note} maxLength={120} onChange={set('wifi_note')} /></Field>
          <Field label="Link Zalo OA" hint="Màn hình khách hiện QR sau khi tạo thành viên"><Input type="url" value={f.zalo_oa_url} maxLength={200} onChange={set('zalo_oa_url')} placeholder="https://zalo.me/..." /></Field>
          <Field label="Món tặng mốc 20 lần mua" hint="Mốc thưởng thành viên (customer-loyalty.md)">
            <Select value={f.milestone_gift_item_id} onChange={set('milestone_gift_item_id')}>
              <option value="">— Chưa chọn —</option>
              {menu.data?.items.map((i) => <option key={i.id} value={i.id}>{i.name}</option>)}
            </Select>
          </Field>
        </Card>
      </Section>
      <Section title="Tài khoản ngân hàng (QR)">
        <Card className="flex flex-col gap-3">
          <Field label="Mã ngân hàng (BIN 6 số)" hint="VD Vietcombank 970436, Techcombank 970407, MB 970422">
            <Input num inputMode="numeric" maxLength={6} value={f.bank_bin} onChange={(e) => setF((x) => ({ ...x, bank_bin: e.target.value.replace(/\D/g, '') }))} />
          </Field>
          <Field label="Số tài khoản"><Input inputMode="numeric" maxLength={30} value={f.bank_account} onChange={(e) => setF((x) => ({ ...x, bank_account: e.target.value.replace(/[^0-9A-Za-z]/g, '') }))} /></Field>
          <Field label="Tên chủ tài khoản"><Input value={f.bank_account_name} maxLength={80} onChange={(e) => setF((x) => ({ ...x, bank_account_name: e.target.value.toUpperCase() }))} /></Field>
          {!bankOk ? <InfoBox tone="danger">Nhập đủ BIN 6 số và số tài khoản (hoặc để trống cả hai).</InfoBox> : null}
          {qr ? (
            <div className="flex items-center gap-3">
              <QrCode text={qr} size={120} />
              <div className="text-sm text-muted">QR thử 1.000₫ — quét bằng app ngân hàng để kiểm tra đúng tên tài khoản trước khi lưu.</div>
            </div>
          ) : null}
          {bankChanged ? <InfoBox tone="warn">Đổi tài khoản nhận tiền sẽ ghi nhật ký kèm số cũ → mới.</InfoBox> : null}
        </Card>
      </Section>
      <Button variant="primary" size="lg" disabled={!f.name.trim() || !bankOk || save.isPending} onClick={submit}>Lưu thông tin quán</Button>
    </div>
  );
}

// ================================================================= Phí nền tảng + chi phí cố định
function FeesTab() {
  const q = useStore();
  if (!q.data) return <EmptyState>{q.isLoading ? 'Đang tải…' : 'Không tải được cài đặt'}</EmptyState>;
  return <FeesForm key={q.data.id} st={q.data} />;
}

function FeesForm({ st }: { st: StoreSettings }) {
  const save = useSaveStore();
  const [fee, setFee] = useState(st.app_fee);
  const [fc, setFc] = useState(st.fixed_cost);
  const total = fc.rent + fc.salary + fc.util + fc.other;
  return (
    <div className="flex flex-col gap-4">
      <Section title="Phí nền tảng (delivery.md)">
        <Card className="grid grid-cols-2 gap-3">
          <Field label="GrabFood"><PermilleInput value={fee.GrabFood} onChange={(v) => setFee((x) => ({ ...x, GrabFood: v ?? 0 }))} /></Field>
          <Field label="ShopeeFood"><PermilleInput value={fee.ShopeeFood} onChange={(v) => setFee((x) => ({ ...x, ShopeeFood: v ?? 0 }))} /></Field>
        </Card>
      </Section>
      <Section title="Chi phí cố định / tháng">
        <Card className="grid grid-cols-2 gap-3">
          <Field label="Mặt bằng"><MoneyInput value={fc.rent} onChange={(v) => setFc((x) => ({ ...x, rent: v ?? 0 }))} /></Field>
          <Field label="Lương"><MoneyInput value={fc.salary} onChange={(v) => setFc((x) => ({ ...x, salary: v ?? 0 }))} /></Field>
          <Field label="Điện nước"><MoneyInput value={fc.util} onChange={(v) => setFc((x) => ({ ...x, util: v ?? 0 }))} /></Field>
          <Field label="Khác"><MoneyInput value={fc.other} onChange={(v) => setFc((x) => ({ ...x, other: v ?? 0 }))} /></Field>
          <div className="col-span-2 text-sm text-muted">
            Tổng {formatVnd(total)}/tháng ≈ {formatVnd(Math.round(total / 30))}/ngày (trừ vào lãi ròng ước tính)
          </div>
        </Card>
      </Section>
      <Button variant="primary" size="lg" disabled={save.isPending} onClick={() => save.mutate({ app_fee: fee, fixed_cost: fc })}>Lưu</Button>
    </div>
  );
}

// ================================================================= Thuế + số dư đầu quỹ
function TaxTab() {
  const q = useStore();
  if (!q.data) return <EmptyState>{q.isLoading ? 'Đang tải…' : 'Không tải được cài đặt'}</EmptyState>;
  return (
    <div className="flex flex-col gap-6">
      <TaxForm key={`tax-${q.data.id}`} st={q.data} />
      <OpeningForm key={`op-${q.data.id}-${q.data.books_start ?? ''}`} st={q.data} />
    </div>
  );
}

function TaxForm({ st }: { st: StoreSettings }) {
  const save = useSaveStore();
  const [f, setF] = useState({ tax_rate: st.tax_rate, tax_vat: st.tax_vat, tax_pit: st.tax_pit, tax_threshold: st.tax_threshold, tax_ex_app: st.tax_ex_app, tax_mode: st.tax_mode });
  return (
    <Section title="Thuế (bookkeeping.md mục 5)">
      <Card className="flex flex-col gap-3">
        <div className="grid grid-cols-2 gap-3">
          <Field label="GTGT"><PermilleInput value={f.tax_vat} onChange={(v) => setF((x) => ({ ...x, tax_vat: v ?? 0 }))} /></Field>
          <Field label="TNCN"><PermilleInput value={f.tax_pit} onChange={(v) => setF((x) => ({ ...x, tax_pit: v ?? 0 }))} /></Field>
        </div>
        <div className="text-sm text-muted">Tổng tỷ lệ: {formatPermille(f.tax_vat + f.tax_pit)}</div>
        <Field label="Ngưỡng doanh thu năm"><MoneyInput value={f.tax_threshold} onChange={(v) => setF((x) => ({ ...x, tax_threshold: v ?? 0 }))} /></Field>
        <Field label="Cách tính">
          <Seg value={f.tax_mode} onChange={(v) => setF((x) => ({ ...x, tax_mode: v }))} options={[{ value: 'all', label: 'Toàn bộ doanh thu' }, { value: 'over', label: 'Chỉ phần vượt ngưỡng' }]} />
        </Field>
        <label className="flex items-center justify-between gap-2">
          <span>Không tính đơn app vào doanh thu chịu thuế</span>
          <Switch checked={f.tax_ex_app} label="Không tính đơn app" onChange={(v) => setF((x) => ({ ...x, tax_ex_app: v }))} />
        </label>
        <Field label="Thuế ước tính (báo cáo nhanh)"><PermilleInput value={f.tax_rate} onChange={(v) => setF((x) => ({ ...x, tax_rate: v ?? 0 }))} /></Field>
        <Button variant="primary" disabled={save.isPending} onClick={() => save.mutate(f)}>Lưu thuế</Button>
      </Card>
    </Section>
  );
}

function OpeningForm({ st }: { st: StoreSettings }) {
  const qc = useQueryClient();
  const first = st.opening_cash == null && st.opening_bank == null && st.books_start == null;
  const [cash, setCash] = useState<number | null>(st.opening_cash);
  const [bank, setBank] = useState<number | null>(st.opening_bank);
  const [start, setStart] = useState(st.books_start ?? '');
  const [reason, setReason] = useState('');
  const m = useMutation({
    mutationFn: () => api<{ store: StoreSettings }>('PATCH', '/settings/opening', { opening_cash: cash ?? 0, opening_bank: bank ?? 0, books_start: start, reason: reason.trim() || undefined }),
    onSuccess: (r) => (toast('Đã lưu số dư đầu quỹ'), qc.setQueryData(['settings-store'], r.store)),
    onError: onErr,
  });
  const ok = !!start && (first || reason.trim().length > 0);
  return (
    <Section title="Số dư đầu quỹ">
      <Card className="flex flex-col gap-3">
        {!first ? <InfoBox tone="warn">Sửa số dư đầu quỹ ảnh hưởng toàn bộ Sổ quỹ — bắt buộc ghi lý do, có ghi nhật ký.</InfoBox> : <InfoBox>Nhập 1 lần khi bắt đầu dùng sổ.</InfoBox>}
        <Field label="Ngày bắt đầu dùng sổ"><Input type="date" value={start} onChange={(e) => setStart(e.target.value)} /></Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Tiền mặt (két)"><MoneyInput value={cash} onChange={setCash} /></Field>
          <Field label="Ngân hàng"><MoneyInput value={bank} onChange={setBank} /></Field>
        </div>
        {!first ? <Field label="Lý do sửa (bắt buộc)"><Input value={reason} maxLength={200} onChange={(e) => setReason(e.target.value)} /></Field> : null}
        <Button variant="primary" disabled={!ok || m.isPending} onClick={() => m.mutate()}>{first ? 'Lưu số dư đầu' : 'Sửa số dư đầu'}</Button>
      </Card>
    </Section>
  );
}

// ================================================================= Giao diện (CLR-06)
function ThemeTab() {
  const [pref, setPref] = useState<ThemePref>(getTheme());
  return (
    <Section title="Giao diện (máy này)">
      <Seg value={pref} onChange={(v) => (setTheme(v), setPref(v))} options={[{ value: 'light', label: 'Sáng' }, { value: 'dark', label: 'Tối' }, { value: 'system', label: 'Theo máy' }]} />
      <div className="text-sm text-muted">Lưu riêng trên từng thiết bị. Mặc định: Sáng.</div>
    </Section>
  );
}

// ================================================================= Menu & giá (EP-60)
type AdminUnit = MenuUnit;
interface AdminOption {
  id: string;
  group_id: string;
  name: string;
  extra_price: number;
  sort: number;
}
interface MenuResp {
  categories: Category[];
  stations: Array<{ id: string; name: string }>;
  items: MenuItem[];
  units: AdminUnit[];
  option_groups: OptionGroup[];
  options: AdminOption[];
  products: Array<{ id: string; name: string }>;
  sources: string[];
}
const SOURCES = ['GrabFood', 'ShopeeFood'] as const;
type Src = (typeof SOURCES)[number];

function useMenu() {
  return useQuery({ queryKey: ['menu-admin'], queryFn: () => api<MenuResp>('GET', '/menu') });
}
function useMenuMutation<T>(fn: (v: T) => Promise<unknown>, msg: string, after?: () => void) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: fn,
    onSuccess: () => {
      toast(msg);
      void qc.invalidateQueries({ queryKey: ['menu-admin'] });
      void qc.invalidateQueries({ queryKey: ['catalog'] });
      after?.();
    },
    onError: onErr,
  });
}

function MenuTab() {
  const q = useMenu();
  const [cat, setCat] = useState<string>('all');
  const [itemForm, setItemForm] = useState<MenuItem | 'new' | null>(null);
  const [unitForm, setUnitForm] = useState<{ item: MenuItem; unit: AdminUnit | null } | null>(null);
  const [cats, setCats] = useState(false);
  const [opts, setOpts] = useState(false);
  if (q.isLoading) return <EmptyState>Đang tải…</EmptyState>;
  if (!q.data) return <EmptyState>Không tải được menu</EmptyState>;
  const m = q.data;
  const items = m.items.filter((i) => cat === 'all' || i.category_id === cat);
  const prodName = (id: string) => m.products.find((p) => p.id === id)?.name ?? id;
  return (
    <div className="flex flex-col gap-3">
      <InfoBox>Chỉ chủ sửa giá. Lưu là có hiệu lực ngay trên POS; đơn đang mở giữ giá cũ. Mọi lần đổi giá đều ghi nhật ký (cũ → mới).</InfoBox>
      <div className="flex flex-wrap gap-2">
        <Button size="sm" variant="primary" onClick={() => setItemForm('new')}>+ Món</Button>
        <Button size="sm" onClick={() => setCats(true)}>Danh mục</Button>
        <Button size="sm" onClick={() => setOpts(true)}>Tùy chọn</Button>
      </div>
      <Seg value={cat} onChange={setCat} options={[{ value: 'all', label: 'Tất cả' }, ...m.categories.map((c) => ({ value: c.id, label: c.name }))]} />
      {!items.length ? <EmptyState>Chưa có món</EmptyState> : null}
      {items.map((i) => {
        const units = m.units.filter((u) => u.item_id === i.id);
        return (
          <Card key={i.id}>
            <div className="mb-2 flex flex-wrap items-center gap-2">
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2 font-semibold">
                  {i.name}
                  {!i.available ? <Pill tone="danger">Hết</Pill> : null}
                </div>
                <div className="text-sm text-muted">
                  {m.categories.find((c) => c.id === i.category_id)?.name ?? '—'} · Trạm {m.stations.find((s) => s.id === i.station_id)?.name ?? 'không in bếp'}
                  {i.option_group_ids.length ? ` · ${i.option_group_ids.map((g) => m.option_groups.find((x) => x.id === g)?.name).filter(Boolean).join(', ')}` : ''}
                </div>
              </div>
              <Button size="sm" onClick={() => setItemForm(i)}>Sửa món</Button>
              <Button size="sm" onClick={() => setUnitForm({ item: i, unit: null })}>+ Đơn vị</Button>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full min-w-[520px] border-collapse text-left">
                <thead>
                  <tr className="text-label uppercase text-muted">
                    <th className="py-1">Đơn vị</th>
                    <th className="py-1 text-right">Quầy</th>
                    {SOURCES.map((s) => <th key={s} className="py-1 text-right">{s}</th>)}
                    <th className="py-1 pl-3">Trừ kho</th>
                  </tr>
                </thead>
                <tbody>
                  {units.map((u) => (
                    <tr key={u.id} className="cursor-pointer border-t border-line hover:bg-surface-2" onClick={() => setUnitForm({ item: i, unit: u })}>
                      <td className="py-1.5">
                        {u.name}
                        {i.default_unit_id === u.id ? <span className="ml-1 text-xs text-muted">(mặc định)</span> : null}
                      </td>
                      <td className="py-1.5 text-right font-semibold">{formatVnd(u.price)}</td>
                      {SOURCES.map((s) => (
                        <td key={s} className={clsx('py-1.5 text-right', u.channel_prices[s] == null && 'text-muted')}>{u.channel_prices[s] != null ? formatVnd(u.channel_prices[s]!) : 'giá quầy'}</td>
                      ))}
                      <td className="py-1.5 pl-3 text-sm text-muted">{u.stock.length ? u.stock.map((x) => `${prodName(x.product_id)} ${formatWeight(x.grams)}`).join(' + ') : '—'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Card>
        );
      })}
      {itemForm ? <ItemForm menu={m} item={itemForm === 'new' ? null : itemForm} defaultCat={cat === 'all' ? m.categories[0]?.id : cat} onClose={() => setItemForm(null)} /> : null}
      {unitForm ? <UnitForm menu={m} item={unitForm.item} unit={unitForm.unit} onClose={() => setUnitForm(null)} /> : null}
      {cats ? <CategoriesModal menu={m} onClose={() => setCats(false)} /> : null}
      {opts ? <OptionsModal menu={m} onClose={() => setOpts(false)} /> : null}
    </div>
  );
}

function ItemForm({ menu, item, defaultCat, onClose }: { menu: MenuResp; item: MenuItem | null; defaultCat?: string; onClose: () => void }) {
  const [name, setName] = useState(item?.name ?? '');
  const [category, setCategory] = useState(item?.category_id ?? defaultCat ?? '');
  const [station, setStation] = useState(item?.station_id ?? '');
  const [groups, setGroups] = useState<string[]>(item?.option_group_ids ?? []);
  const [defUnit, setDefUnit] = useState(item?.default_unit_id ?? '');
  const [unitName, setUnitName] = useState('Phần');
  const [price, setPrice] = useState<number | null>(null);
  const [grab, setGrab] = useState<number | null>(null);
  const [shopee, setShopee] = useState<number | null>(null);
  const units = item ? menu.units.filter((u) => u.item_id === item.id) : [];
  const m = useMenuMutation(
    () =>
      item
        ? api('PATCH', `/menu/items/${item.id}`, { name: name.trim(), category_id: category, station_id: station || null, option_group_ids: groups, ...(defUnit ? { default_unit_id: defUnit } : {}) })
        : api('POST', '/menu/items', { name: name.trim(), category_id: category, station_id: station || null, option_group_ids: groups, units: [{ name: unitName.trim(), price: price ?? 0, channel_prices: { GrabFood: grab, ShopeeFood: shopee } }] }),
    item ? 'Đã lưu món' : 'Đã thêm món',
    onClose,
  );
  const ok = name.trim() && category && (item || (unitName.trim() && price != null));
  return (
    <Modal title={item ? `Sửa món · ${item.name}` : 'Thêm món'} onClose={onClose} footer={<Button variant="primary" size="lg" block disabled={!ok || m.isPending} onClick={() => m.mutate(undefined)}>Lưu</Button>}>
      <div className="flex flex-col gap-3">
        <Field label="Tên món"><Input autoFocus value={name} maxLength={60} onChange={(e) => setName(e.target.value)} /></Field>
        <Field label="Danh mục">
          <Select value={category} onChange={(e) => setCategory(e.target.value)}>
            {menu.categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
          </Select>
        </Field>
        <Field label="Trạm bếp (in phiếu)">
          <Select value={station} onChange={(e) => setStation(e.target.value)}>
            <option value="">— Không in bếp —</option>
            {menu.stations.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
          </Select>
        </Field>
        {menu.option_groups.length ? (
          <Field label="Nhóm tùy chọn">
            <ToggleChips value={groups} options={menu.option_groups.map((g) => ({ value: g.id, label: g.name }))} onChange={setGroups} />
          </Field>
        ) : null}
        {item && units.length ? (
          <Field label="Đơn vị mặc định">
            <Select value={defUnit} onChange={(e) => setDefUnit(e.target.value)}>
              {units.map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}
            </Select>
          </Field>
        ) : null}
        {!item ? (
          <>
            <div className="mt-1 text-label font-semibold uppercase text-muted">Đơn vị bán đầu tiên</div>
            <Field label="Tên đơn vị"><Input value={unitName} maxLength={30} onChange={(e) => setUnitName(e.target.value)} placeholder="Phần / 1/2 con / 100g / Ly" /></Field>
            <Field label="Giá quầy"><MoneyInput value={price} onChange={setPrice} /></Field>
            <div className="grid grid-cols-2 gap-3">
              <Field label="Giá GrabFood" hint="Trống = giá quầy"><MoneyInput value={grab} onChange={setGrab} /></Field>
              <Field label="Giá ShopeeFood" hint="Trống = giá quầy"><MoneyInput value={shopee} onChange={setShopee} /></Field>
            </div>
            <div className="text-sm text-muted">Quy đổi trừ kho: thêm sau trong "Sửa đơn vị".</div>
          </>
        ) : null}
      </div>
    </Modal>
  );
}

function UnitForm({ menu, item, unit, onClose }: { menu: MenuResp; item: MenuItem; unit: AdminUnit | null; onClose: () => void }) {
  const [name, setName] = useState(unit?.name ?? '');
  const [price, setPrice] = useState<number | null>(unit?.price ?? null);
  const [cp, setCp] = useState<Record<Src, number | null>>({ GrabFood: unit?.channel_prices.GrabFood ?? null, ShopeeFood: unit?.channel_prices.ShopeeFood ?? null });
  const [stock, setStock] = useState<Array<{ product_id: string; grams: number | null }>>(unit?.stock ?? []);
  const [sort, setSort] = useState<number | null>(unit?.sort ?? null);
  const body = { name: name.trim(), price: price ?? 0, channel_prices: cp, stock: stock.filter((x) => x.product_id && x.grams).map((x) => ({ product_id: x.product_id, grams: x.grams! })), ...(sort != null ? { sort } : {}) };
  const save = useMenuMutation(() => (unit ? api('PATCH', `/menu/units/${unit.id}`, body) : api('POST', `/menu/items/${item.id}/units`, body)), unit ? 'Đã lưu' : 'Đã thêm đơn vị', onClose);
  const del = useMenuMutation(() => api('DELETE', `/menu/units/${unit!.id}`), 'Đã xóa đơn vị', onClose);
  const priceChanged = unit && price !== unit.price;
  const ok = name.trim() && price != null && stock.every((x) => x.product_id && x.grams && x.grams > 0);
  return (
    <Modal
      title={unit ? `${item.name} · ${unit.name}` : `Thêm đơn vị · ${item.name}`}
      onClose={onClose}
      footer={
        <>
          {unit ? <Button variant="danger" disabled={del.isPending} onClick={() => confirm(`Xóa đơn vị ${unit.name}?`) && del.mutate(undefined)}>Xóa</Button> : null}
          <Button variant="primary" size="lg" className="flex-1" disabled={!ok || save.isPending} onClick={() => save.mutate(undefined)}>Lưu</Button>
        </>
      }
    >
      <div className="flex flex-col gap-3">
        <div className="grid grid-cols-[1fr_90px] gap-3">
          <Field label="Tên đơn vị"><Input autoFocus={!unit} value={name} maxLength={30} onChange={(e) => setName(e.target.value)} /></Field>
          <Field label="Thứ tự"><IntInput value={sort} max={9999} onChange={setSort} /></Field>
        </div>
        <Field label="Giá quầy / ăn tại chỗ / bàn / hẹn" hint={priceChanged ? `Giá cũ ${formatVnd(unit!.price)} → mới ${formatVnd(price ?? 0)}` : undefined}>
          <MoneyInput value={price} onChange={setPrice} />
        </Field>
        <div className="grid grid-cols-2 gap-3">
          {SOURCES.map((s) => (
            <Field key={s} label={`Giá ${s}`} hint={cp[s] == null ? 'Trống = theo giá quầy' : price ? `+${Math.round(((cp[s]! - price) * 100) / price)}% so với quầy` : undefined}>
              <MoneyInput value={cp[s]} onChange={(v) => setCp((x) => ({ ...x, [s]: v }))} />
            </Field>
          ))}
        </div>
        <Field label="Quy đổi trừ kho (gram / 1 đơn vị)" hint="Món không trừ kho thành phẩm (đồ uống, cơm thêm) để trống">
          <div className="flex flex-col gap-2">
            {stock.map((x, i) => (
              <div key={i} className="flex items-center gap-2">
                <Select value={x.product_id} onChange={(e) => setStock((a) => a.map((y, j) => (j === i ? { ...y, product_id: e.target.value } : y)))}>
                  <option value="">— Thành phẩm —</option>
                  {menu.products.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
                </Select>
                <div className="w-28">
                  <IntInput value={x.grams} max={100_000} placeholder="gram" onChange={(v) => setStock((a) => a.map((y, j) => (j === i ? { ...y, grams: v } : y)))} />
                </div>
                <Button size="sm" variant="ghost" aria-label="Bỏ" onClick={() => setStock((a) => a.filter((_, j) => j !== i))}>×</Button>
              </div>
            ))}
            {stock.length < 5 ? <Button size="sm" onClick={() => setStock((a) => [...a, { product_id: '', grams: null }])}>+ Thành phẩm</Button> : null}
          </div>
        </Field>
      </div>
    </Modal>
  );
}

function CategoriesModal({ menu, onClose }: { menu: MenuResp; onClose: () => void }) {
  const [newName, setNewName] = useState('');
  const [names, setNames] = useState<Record<string, string>>(Object.fromEntries(menu.categories.map((c) => [c.id, c.name])));
  const add = useMenuMutation(() => api('POST', '/menu/categories', { name: newName.trim(), sort: menu.categories.length }), 'Đã thêm danh mục', () => setNewName(''));
  const ren = useMenuMutation((c: Category) => api('PATCH', `/menu/categories/${c.id}`, { name: names[c.id]?.trim() }), 'Đã đổi tên');
  const del = useMenuMutation((c: Category) => api('DELETE', `/menu/categories/${c.id}`), 'Đã xóa danh mục');
  return (
    <Modal title="Danh mục" onClose={onClose}>
      <div className="flex flex-col gap-2">
        {menu.categories.map((c) => {
          const n = menu.items.filter((i) => i.category_id === c.id).length;
          return (
            <div key={c.id} className="flex items-center gap-2">
              <Input value={names[c.id] ?? ''} maxLength={60} onChange={(e) => setNames((x) => ({ ...x, [c.id]: e.target.value }))} />
              <span className="w-14 text-right text-sm text-muted">{n} món</span>
              <Button size="sm" disabled={!names[c.id]?.trim() || names[c.id] === c.name} onClick={() => ren.mutate(c)}>Lưu</Button>
              <Button size="sm" variant="danger" disabled={n > 0} title={n ? 'Còn món trong danh mục' : undefined} onClick={() => confirm(`Xóa danh mục ${c.name}?`) && del.mutate(c)}>Xóa</Button>
            </div>
          );
        })}
        <div className="mt-2 flex items-center gap-2">
          <Input placeholder="Danh mục mới" value={newName} maxLength={60} onChange={(e) => setNewName(e.target.value)} />
          <Button size="sm" variant="primary" disabled={!newName.trim() || add.isPending} onClick={() => add.mutate(undefined)}>Thêm</Button>
        </div>
      </div>
    </Modal>
  );
}

function OptionsModal({ menu, onClose }: { menu: MenuResp; onClose: () => void }) {
  const [gName, setGName] = useState('');
  const [gMulti, setGMulti] = useState(false);
  const addGroup = useMenuMutation(() => api('POST', '/menu/option-groups', { name: gName.trim(), multi: gMulti }), 'Đã thêm nhóm', () => setGName(''));
  return (
    <Modal wide title="Nhóm tùy chọn" onClose={onClose}>
      <div className="flex flex-col gap-4">
        {menu.option_groups.map((g) => <GroupEditor key={g.id} group={g} options={menu.options.filter((o) => o.group_id === g.id)} />)}
        <Card className="flex flex-col gap-2">
          <div className="text-label font-semibold uppercase text-muted">Nhóm mới</div>
          <Input placeholder="VD: Nước chấm" value={gName} maxLength={60} onChange={(e) => setGName(e.target.value)} />
          <Seg value={gMulti ? 'multi' : 'one'} onChange={(v) => setGMulti(v === 'multi')} options={[{ value: 'one', label: 'Chọn 1' }, { value: 'multi', label: 'Chọn nhiều' }]} />
          <Button variant="primary" disabled={!gName.trim() || addGroup.isPending} onClick={() => addGroup.mutate(undefined)}>Thêm nhóm</Button>
        </Card>
      </div>
    </Modal>
  );
}

function GroupEditor({ group, options }: { group: OptionGroup; options: AdminOption[] }) {
  const [draft, setDraft] = useState<Record<string, { name: string; extra_price: number | null }>>(Object.fromEntries(options.map((o) => [o.id, { name: o.name, extra_price: o.extra_price }])));
  const [newName, setNewName] = useState('');
  const [newPrice, setNewPrice] = useState<number | null>(0);
  const multi = useMenuMutation((v: boolean) => api('PATCH', `/menu/option-groups/${group.id}`, { multi: v }), 'Đã lưu nhóm');
  const save = useMenuMutation((o: AdminOption) => api('PATCH', `/menu/options/${o.id}`, { name: draft[o.id]!.name.trim(), extra_price: draft[o.id]!.extra_price ?? 0 }), 'Đã lưu tùy chọn');
  const del = useMenuMutation((o: AdminOption) => api('DELETE', `/menu/options/${o.id}`), 'Đã xóa tùy chọn');
  const add = useMenuMutation(() => api('POST', `/menu/option-groups/${group.id}/options`, { name: newName.trim(), extra_price: newPrice ?? 0 }), 'Đã thêm tùy chọn', () => (setNewName(''), setNewPrice(0)));
  return (
    <Card className="flex flex-col gap-2">
      <div className="flex items-center justify-between gap-2">
        <div className="font-semibold">{group.name}</div>
        <Seg value={group.multi ? 'multi' : 'one'} onChange={(v) => multi.mutate(v === 'multi')} options={[{ value: 'one', label: 'Chọn 1' }, { value: 'multi', label: 'Chọn nhiều' }]} />
      </div>
      {options.map((o) => {
        const d = draft[o.id] ?? { name: o.name, extra_price: o.extra_price };
        const dirty = d.name !== o.name || d.extra_price !== o.extra_price;
        return (
          <div key={o.id} className="flex items-center gap-2">
            <Input value={d.name} maxLength={60} onChange={(e) => setDraft((x) => ({ ...x, [o.id]: { ...d, name: e.target.value } }))} />
            <div className="w-32 shrink-0">
              <MoneyInput value={d.extra_price} onChange={(v) => setDraft((x) => ({ ...x, [o.id]: { ...d, extra_price: v } }))} placeholder="+0" />
            </div>
            <Button size="sm" disabled={!dirty || !d.name.trim()} onClick={() => save.mutate(o)}>Lưu</Button>
            <Button size="sm" variant="ghost" aria-label={`Xóa ${o.name}`} onClick={() => confirm(`Xóa tùy chọn ${o.name}?`) && del.mutate(o)}>×</Button>
          </div>
        );
      })}
      <div className="flex items-center gap-2">
        <Input placeholder="Tùy chọn mới" value={newName} maxLength={60} onChange={(e) => setNewName(e.target.value)} />
        <div className="w-32 shrink-0">
          <MoneyInput value={newPrice} onChange={setNewPrice} placeholder="+0" />
        </div>
        <Button size="sm" variant="primary" disabled={!newName.trim()} onClick={() => add.mutate(undefined)}>Thêm</Button>
      </div>
    </Card>
  );
}
