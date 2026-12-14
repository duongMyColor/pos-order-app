/**
 * Thẻ Cài đặt (ui/management-panel.md › Cài đặt):
 *   CostCards — Chi phí cố định hằng tháng + dòng Phí nền tảng (chỉ Chủ, bookkeeping.md, delivery.md).
 *              Thuế và Số dư đầu quỹ sửa ngay trong Sổ sách › Thuế / Số dư đầu (như prototype).
 *   MenuCard — Menu & giá (EP-60, menu-pricing.md, quyền menu.price): thêm / sửa / xóa món (xóa mềm).
 *   LimitsCard — Hạn mức: mức lệch két chấp nhận (shift-cashier.md "Mức lệch"; Chủ sửa, QL xem).
 *   PaymentCard — Thanh toán & thiết bị: tài khoản QR, báo có, máy in, thuế trên hóa đơn (EP-64, chỉ Chủ), thiết bị (QL + Chủ).
 *   ThemeCard — Giao diện Sáng/Tối/Theo máy (CLR-06, lưu trên từng máy), dạng 1 dòng gọn.
 */
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import clsx from 'clsx';
import { useState, type ReactNode } from 'react';
import { buildVietQr, formatDateTime, formatVnd, formatWeight, type Category, type MenuItem, type MenuUnit, type OptionGroup, type StoreInfo } from '@pos/shared';
import { Button, EmptyState, Field, InfoBox, Input, Modal, Pill, Seg, Switch, toast } from '../../../design-system/components';
import { api, errorMessage } from '../../../shared/api';
import { QrCode } from '../../../shared/qr';
import { getTheme, setTheme, type ThemePref } from '../../../shared/theme';
import { Panel } from '../sections/Panel';
import { Tbl, Td, Th } from '../sections/config/table';
import { can, useManage } from '../session';
import { Card, IntInput, MoneyInput, PermilleInput, Section, Select, ToggleChips } from './form';

const onErr = (e: unknown) => toast(errorMessage(e), 'danger');
const useIsOwner = () => useManage((s) => s.session?.staff.base === 'owner');

/** Cài đặt mục 4 (chỉ Chủ): Chi phí cố định hằng tháng + Phí nền tảng (1 dòng gọn). */
export function CostCards() {
  const q = useStore();
  const st = q.data?.store;
  return (
    <Panel
      title="Chi phí cố định hằng tháng"
      why={[
        'Tiền thuê nhà, lương, điện nước trả theo tháng. Máy chia 30 ngày để tính lãi ròng mỗi ngày.',
        'Thuê 8 triệu + lương 21 triệu + điện nước 3 triệu + khác 1 triệu = 33 triệu/tháng → 1,1 triệu/ngày. Ngày nào lãi gộp dưới 1,1 triệu là lỗ.',
      ]}
    >
      {st ? (
        <>
          <FixedCostForm key={st.id} st={st} />
          <FeesRow key={`fee-${st.id}`} st={st} />
          <FoodCostThresholdForm key={`fct-${st.food_cost_threshold}`} value={st.food_cost_threshold} />
          <PaidLeaveToggle key={`pl-${st.paid_leave}`} value={st.paid_leave} />
        </>
      ) : (
        <EmptyState>{q.isLoading ? 'Đang tải…' : 'Không tải được cài đặt'}</EmptyState>
      )}
    </Panel>
  );
}

/** Cài đặt mục 6: Menu & giá — sửa / xóa món cần menu.price; cột "Đang bán" (bật/tắt món) cần pos.soldOut. */
export function MenuCard() {
  const canEdit = can('menu.price') === 'yes';
  const [itemForm, setItemForm] = useState<MenuItem | 'new' | null>(null);
  const [cats, setCats] = useState(false);
  const [opts, setOpts] = useState(false);
  return (
    <Panel
      title="Menu & giá"
      note={canEdit ? 'Thêm, sửa, xóa món và đơn vị bán. Lưu là có hiệu lực ngay trên POS; đơn đang mở giữ giá cũ. Mọi thay đổi đều ghi nhật ký (giá cũ → mới). Hết thịt mà chưa kịp quay thêm: tắt "Đang bán", POS hiện "Hết".' : 'Giá và món do chủ cửa hàng sửa. Hết thịt mà chưa kịp quay thêm: tắt "Đang bán", POS hiện "Hết". Tồn về 0 máy tự tắt, nhập thêm tự mở lại.'}
      action={
        !canEdit ? undefined : <div className="flex flex-wrap gap-2">
          <Button size="sm" onClick={() => setCats(true)}>Danh mục</Button>
          <Button size="sm" onClick={() => setOpts(true)}>Tùy chọn</Button>
          <Button variant="primary" onClick={() => setItemForm('new')}>+ Thêm món</Button>
        </div>
      }
    >
      <MenuTab itemForm={itemForm} setItemForm={setItemForm} cats={cats} setCats={setCats} opts={opts} setOpts={setOpts} />
    </Panel>
  );
}

/**
 * Cài đặt › Hạn mức: mức lệch két chấp nhận (stores.cash_diff_limit, mặc định 20.000₫).
 * Lệch đến mức này = lệch nhỏ (vàng, ghi lý do); lệch hơn → máy báo chủ (shift-cashier.md). Chủ sửa; Quản lý chỉ xem.
 */
export function LimitsCard() {
  const isOwner = useIsOwner();
  const own = useStore(isOwner);
  const cat = useQuery({ queryKey: ['catalog'], queryFn: () => api<{ store: StoreInfo; items: MenuItem[] }>('GET', '/bootstrap'), enabled: !isOwner });
  const value = isOwner ? own.data?.store.cash_diff_limit : cat.data?.store.cash_diff_limit;
  return (
    <Panel title="Hạn mức">
      {isOwner && own.data ? (
        <CashLimitForm key={own.data.store.cash_diff_limit} value={own.data.store.cash_diff_limit} />
      ) : (
        <div className="flex flex-col gap-1.5">
          <span className="text-label font-semibold uppercase text-muted">Mức lệch két chấp nhận (₫)</span>
          <b className="text-md">{value == null ? '…' : formatVnd(value)}</b>
        </div>
      )}
      <span className="text-xs text-muted">
        Lệch két đến mức này coi là lệch nhỏ (ghi lý do, để ý nếu lặp lại); lệch hơn máy báo chủ.{' '}
        {isOwner ? 'Đổi có hiệu lực ngay.' : 'Chỉ chủ cửa hàng đổi mục này.'} Hạn mức chi mỗi lần của từng vai trò: chỉnh ở Cài đặt › Phân quyền.
      </span>
    </Panel>
  );
}

function CashLimitForm({ value }: { value: number }) {
  const save = useSaveStore('Đã lưu mức lệch két');
  const [v, setV] = useState<number | null>(value);
  const dirty = v != null && v !== value;
  return (
    <Field label="Mức lệch két chấp nhận (₫)">
      <div className="flex gap-2">
        <div className="flex-1">
          <MoneyInput value={v} onChange={setV} />
        </div>
        {dirty ? (
          <Button variant="primary" disabled={save.isPending} onClick={() => save.mutate({ cash_diff_limit: v })}>
            Lưu
          </Button>
        ) : null}
      </div>
    </Field>
  );
}

function FoodCostThresholdForm({ value }: { value: number }) {
  const save = useSaveStore('Đã lưu ngưỡng food cost');
  const [v, setV] = useState<number | null>(value);
  const dirty = v != null && v !== value;
  const pct = v != null ? (v / 10).toFixed(1).replace('.0', '') : '—';
  return (
    <Field label={`Ngưỡng Food cost % (${pct}%)`} hint="Vượt ngưỡng → báo cáo hiện cảnh báo đỏ. Nhập phần nghìn, VD 400 = 40%.">
      <div className="flex gap-2">
        <div className="flex-1">
          <IntInput value={v} max={1000} onChange={setV} />
        </div>
        {dirty ? (
          <Button variant="primary" disabled={save.isPending} onClick={() => save.mutate({ food_cost_threshold: v })}>
            Lưu
          </Button>
        ) : null}
      </div>
    </Field>
  );
}

function PaidLeaveToggle({ value }: { value: boolean }) {
  const save = useSaveStore('Đã lưu cài đặt nghỉ phép');
  return (
    <div className="flex items-center justify-between gap-3 rounded border border-line bg-surface-2 px-4 py-3">
      <div className="flex flex-col gap-0.5">
        <span className="text-sm font-semibold">Nghỉ phép tính công</span>
        <span className="text-xs text-muted">Bật: nghỉ Phép (P) và Ốm (O) vẫn tính ngày công khi trả lương theo ngày.</span>
      </div>
      <Switch checked={value} onChange={(v) => { if (!save.isPending) save.mutate({ paid_leave: v }); }} label="Nghỉ phép tính công" />
    </div>
  );
}

/** Cài đặt mục 8: Thanh toán & thiết bị — dạng dòng gọn như prototype; chi tiết ngân hàng (chỉ Chủ), thiết bị (QL + Chủ). */
export function PaymentCard({ devices }: { devices: ReactNode }) {
  const isOwner = useIsOwner();
  return (
    <Panel title="Thanh toán & thiết bị">
      {isOwner ? <StoreSummary /> : <p className="m-0 text-sm text-muted">Chỉ chủ cửa hàng xem và đổi tài khoản ngân hàng, thuế. Quản lý kiểm tra được máy in ở danh sách thiết bị.</p>}
      {devices}
    </Panel>
  );
}

/** Cài đặt mục 9: Giao diện (CLR-06, lưu trên từng máy) — 1 dòng gọn. */
export function ThemeCard() {
  const [pref, setPref] = useState<ThemePref>(getTheme());
  return (
    <section className="flex flex-wrap items-center justify-between gap-3 rounded border border-line bg-surface px-4 py-3">
      <div className="flex min-w-0 flex-col">
        <h3 className="m-0 font-display text-md font-bold">Giao diện</h3>
        <span className="text-xs text-muted">Lưu riêng trên máy này. Mặc định: Sáng.</span>
      </div>
      <div className="w-full max-w-[360px]">
        <Seg value={pref} onChange={(v) => (setTheme(v), setPref(v))} options={[{ value: 'light', label: 'Sáng' }, { value: 'dark', label: 'Tối' }, { value: 'system', label: 'Theo máy' }]} />
      </div>
    </section>
  );
}

/** Tên ngắn ngân hàng theo BIN (NAPAS) cho dòng "Tài khoản nhận VietQR". */
const BANKS: Record<string, string> = {
  '970436': 'Vietcombank', '970407': 'Techcombank', '970422': 'MB', '970415': 'VietinBank', '970418': 'BIDV', '970405': 'Agribank',
  '970432': 'VPBank', '970423': 'TPBank', '970416': 'ACB', '970403': 'Sacombank', '970437': 'HDBank', '970441': 'VIB', '970443': 'SHB', '970448': 'OCB',
};

function StoreSummary() {
  const q = useStore();
  const dev = useQuery({ queryKey: ['devices'], queryFn: () => api<{ items: Array<{ kind: string; revoked_at: string | null; last_seen_at: string | null }> }>('GET', '/devices') });
  const [open, setOpen] = useState(false);
  const st = q.data?.store;
  if (!st) return <EmptyState>{q.isLoading ? 'Đang tải…' : 'Không tải được cài đặt'}</EmptyState>;
  const feed = q.data?.bank_feed_last_at;
  const bridges = (dev.data?.items ?? []).filter((d) => d.kind === 'print_bridge' && !d.revoked_at);
  const lastSeen = Math.max(0, ...bridges.map((d) => (d.last_seen_at ? Date.parse(d.last_seen_at) : 0)));
  const printerOn = lastSeen > Date.now() - 10 * 60_000;
  const row = 'flex items-center justify-between gap-2';
  return (
    <div className="flex flex-col gap-1.5">
      <div className={row}>
        <span>Tài khoản nhận VietQR</span>
        {st.bank_account ? (
          <b className="text-right">
            {(st.bank_bin && BANKS[st.bank_bin]) || st.bank_account_name || 'Ngân hàng'} ••• {st.bank_account.slice(-4)}
          </b>
        ) : (
          <Pill tone="low">Chưa cài</Pill>
        )}
      </div>
      <div className={row}>
        <span>Báo có tự động</span>
        {feed ? <Pill tone="ready" className="whitespace-nowrap">Đã nhận · {formatDateTime(Date.parse(feed))}</Pill> : <Pill tone="low">Chưa nhận báo có nào</Pill>}
      </div>
      <div className={row}>
        <span>Máy in quầy (hóa đơn + phiếu chặt)</span>
        {!bridges.length ? <Pill tone="low">Chưa ghép</Pill> : printerOn ? <Pill tone="ready">Đang chạy</Pill> : <Pill tone="danger">Mất kết nối</Pill>}
      </div>
      <div className={row}>
        <span>Thuế VAT trên hóa đơn</span>
        <span className="text-right">Tắt</span>
      </div>
      <div className="mt-1">
        <Button size="sm" onClick={() => setOpen(true)}>Sửa thông tin quán & ngân hàng</Button>
      </div>
      {open ? (
        <Modal wide title="Thông tin quán & tài khoản nhận QR" onClose={() => setOpen(false)}>
          <StoreForm key={st.id} st={st} />
        </Modal>
      ) : null}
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
  tax_mode: 'all';
  app_fee: { GrabFood: number; ShopeeFood: number };
  fixed_cost: { rent: number; salary: number; util: number; other: number };
  opening_cash: number | null;
  opening_bank: number | null;
  books_start: string | null;
  locked_until: string | null;
  cash_diff_limit: number;
  food_cost_threshold: number;
  paid_leave: boolean;
}

function useStore(enabled = true) {
  return useQuery({ queryKey: ['settings-store'], queryFn: () => api<{ store: StoreSettings; bank_feed_last_at: string | null }>('GET', '/settings/store'), enabled });
}
function useSaveStore(msg = 'Đã lưu') {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (patch: Partial<StoreSettings>) => api<{ store: StoreSettings }>('PATCH', '/settings/store', patch),
    onSuccess: (r) => {
      toast(msg);
      qc.setQueryData(['settings-store'], (old: { store: StoreSettings; bank_feed_last_at: string | null } | undefined) => ({ bank_feed_last_at: null, ...old, store: r.store }));
      void qc.invalidateQueries({ queryKey: ['catalog'] });
      if (r.store.name) useManage.setState({ storeName: r.store.name });
    },
    onError: onErr,
  });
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

/** Phí nền tảng (delivery.md): 1 dòng gọn dưới Chi phí cố định — % GrabFood / ShopeeFood thu trên mỗi đơn app. */
function FeesRow({ st }: { st: StoreSettings }) {
  const save = useSaveStore('Đã lưu phí nền tảng');
  const [fee, setFee] = useState(st.app_fee);
  const dirty = fee.GrabFood !== st.app_fee.GrabFood || fee.ShopeeFood !== st.app_fee.ShopeeFood;
  return (
    <div className="flex flex-wrap items-end gap-3 border-t border-line pt-3">
      <div className="flex min-w-[200px] flex-[1_1_220px] flex-col gap-0.5">
        <b>Phí nền tảng</b>
        <span className="text-xs text-muted">Phần trăm GrabFood / ShopeeFood thu trên mỗi đơn app, trừ vào doanh thu app.</span>
      </div>
      <div className="w-40">
        <Field label="GrabFood"><PermilleInput value={fee.GrabFood} onChange={(v) => setFee((x) => ({ ...x, GrabFood: v ?? 0 }))} /></Field>
      </div>
      <div className="w-40">
        <Field label="ShopeeFood"><PermilleInput value={fee.ShopeeFood} onChange={(v) => setFee((x) => ({ ...x, ShopeeFood: v ?? 0 }))} /></Field>
      </div>
      <Button disabled={!dirty || save.isPending} onClick={() => save.mutate({ app_fee: fee })}>Lưu phí</Button>
    </div>
  );
}

function FixedCostForm({ st }: { st: StoreSettings }) {
  const save = useSaveStore('Đã lưu chi phí cố định');
  const [fc, setFc] = useState(st.fixed_cost);
  const perDay = Math.round((st.fixed_cost.rent + st.fixed_cost.salary + st.fixed_cost.util + st.fixed_cost.other) / 30);
  return (
    <div className="flex flex-col gap-3">
      <span className="text-sm text-muted">
        Máy chia theo số ngày để trừ vào lãi mỗi ngày (Lãi ròng). Tháng nào chủ đã ghi khoản thực chi ở 📒 Sổ sách thì Sổ sách dùng số thực chi. Lương trả theo tháng ghi ở đây, không ghi thêm vào Sổ chi. Hiện tại: <b className="text-fg">{formatVnd(perDay)}/ngày</b>.
      </span>
      <div className="grid grid-cols-4 gap-3 max-[900px]:grid-cols-2 max-[520px]:grid-cols-1">
        <Field label="Thuê mặt bằng" hint="Tiền nhà mỗi tháng"><MoneyInput value={fc.rent} onChange={(v) => setFc((x) => ({ ...x, rent: v ?? 0 }))} /></Field>
        <Field label="Lương nhân viên" hint="Tổng lương cả quán mỗi tháng"><MoneyInput value={fc.salary} onChange={(v) => setFc((x) => ({ ...x, salary: v ?? 0 }))} /></Field>
        <Field label="Điện, nước, internet" hint="Ước tính mỗi tháng"><MoneyInput value={fc.util} onChange={(v) => setFc((x) => ({ ...x, util: v ?? 0 }))} /></Field>
        <Field label="Khác" hint="Bảo trì, phí phần mềm… (lò, tủ ghi ở Sổ sách › Tài sản)"><MoneyInput value={fc.other} onChange={(v) => setFc((x) => ({ ...x, other: v ?? 0 }))} /></Field>
      </div>
      <Button variant="primary" block disabled={save.isPending} onClick={() => save.mutate({ fixed_cost: fc })}>Lưu chi phí cố định</Button>
    </div>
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

function MenuTab({ itemForm, setItemForm, cats, setCats, opts, setOpts }: {
  itemForm: MenuItem | 'new' | null;
  setItemForm: (v: MenuItem | 'new' | null) => void;
  cats: boolean;
  setCats: (v: boolean) => void;
  opts: boolean;
  setOpts: (v: boolean) => void;
}) {
  const qc = useQueryClient();
  const q = useMenu();
  const [unitForm, setUnitForm] = useState<{ item: MenuItem; unit: AdminUnit | null } | null>(null);
  const [delItem, setDelItem] = useState<MenuItem | null>(null);
  const canSoldOut = can('pos.soldOut') === 'yes';
  const canEdit = can('menu.price') === 'yes';
  // Công tắc "Đang bán" = bật/tắt hết món (EP pos.soldOut, cùng API với Kho › Báo hết món).
  const avail = useMutation({
    mutationFn: ({ id, available }: { id: string; available: boolean }) => api('PATCH', `/menu/items/${id}/availability`, { available }),
    onSuccess: (_r, x) => {
      toast(x.available ? 'Đã bật bán' : 'Đã tắt — POS hiện Hết');
      void qc.invalidateQueries({ queryKey: ['menu-admin'] });
      void qc.invalidateQueries({ queryKey: ['catalog'] });
    },
    onError: onErr,
  });
  if (q.isLoading) return <EmptyState>Đang tải…</EmptyState>;
  if (!q.data) return <EmptyState>Không tải được menu</EmptyState>;
  const m = q.data;
  const prodName = (id: string) => m.products.find((p) => p.id === id)?.name ?? id;
  return (
    <>
      {!m.items.length ? (
        <EmptyState>Chưa có món</EmptyState>
      ) : (
        <Tbl minWidth={700}>
          <thead>
            <tr>
              <Th>Món</Th>
              <Th>Giá theo đơn vị</Th>
              <Th>Đang bán</Th>
              <Th />
            </tr>
          </thead>
          <tbody>
            {m.items.map((i) => {
              const units = m.units.filter((u) => u.item_id === i.id);
              return (
                <tr key={i.id}>
                  <Td>
                    <b>{i.name}</b>
                    <div className="text-xs text-muted">
                      {m.categories.find((c) => c.id === i.category_id)?.name ?? '—'}
                      {i.option_group_ids.length ? ` · ${i.option_group_ids.map((g) => m.option_groups.find((x) => x.id === g)?.name).filter(Boolean).join(', ')}` : ''}
                    </div>
                  </Td>
                  <Td>
                    <div className="flex flex-wrap gap-1.5">
                      {units.map((u) => {
                        const ch = SOURCES.filter((src) => u.channel_prices[src] != null).map((src) => `${src} ${formatVnd(u.channel_prices[src]!)}`);
                        const stock = u.stock.map((x) => `${prodName(x.product_id)} ${formatWeight(x.grams)}`);
                        return (
                          <button
                            key={u.id}
                            type="button"
                            title={[...ch, stock.length ? `Trừ kho: ${stock.join(' + ')}` : ''].filter(Boolean).join('\n') || 'Sửa đơn vị'}
                            disabled={!canEdit}
                            onClick={() => setUnitForm({ item: i, unit: u })}
                            className={clsx('flex min-w-[92px] flex-col rounded-[8px] border bg-surface-2 px-2.5 py-1 text-left leading-tight hover:border-accent', i.default_unit_id === u.id ? 'border-muted' : 'border-line')}
                          >
                            <span className="text-[11.5px] text-muted">{u.name}</span>
                            <b className="text-sm">{formatVnd(u.price)}</b>
                          </button>
                        );
                      })}
                      {canEdit ? (
                        <button type="button" onClick={() => setUnitForm({ item: i, unit: null })} className="min-h-[42px] rounded-[8px] border border-dashed border-line px-2.5 text-sm text-muted hover:border-accent hover:text-fg">
                          + Đơn vị
                        </button>
                      ) : null}
                    </div>
                  </Td>
                  <Td>
                    {canSoldOut ? (
                      <Switch checked={i.available} label={`Đang bán ${i.name}`} onChange={(v) => avail.mutate({ id: i.id, available: v })} />
                    ) : (
                      <Pill tone={i.available ? 'ready' : 'danger'}>{i.available ? 'Đang bán' : 'Hết'}</Pill>
                    )}
                  </Td>
                  <Td r>
                    {canEdit ? (
                      <span className="inline-flex gap-1.5">
                        <Button size="sm" onClick={() => setItemForm(i)}>Sửa</Button>
                        <Button size="sm" variant="danger" onClick={() => setDelItem(i)}>Xóa</Button>
                      </span>
                    ) : null}
                  </Td>
                </tr>
              );
            })}
          </tbody>
        </Tbl>
      )}
      <span className="text-sm text-muted">Bấm vào ô giá để sửa giá quầy, giá GrabFood/ShopeeFood và quy đổi trừ kho của đơn vị đó.</span>
      {itemForm ? <ItemForm menu={m} item={itemForm === 'new' ? null : itemForm} defaultCat={m.categories[0]?.id} onClose={() => setItemForm(null)} /> : null}
      {delItem ? <DeleteItem item={delItem} onClose={() => setDelItem(null)} /> : null}
      {unitForm ? <UnitForm menu={m} item={unitForm.item} unit={unitForm.unit} onClose={() => setUnitForm(null)} /> : null}
      {cats ? <CategoriesModal menu={m} onClose={() => setCats(false)} /> : null}
      {opts ? <OptionsModal menu={m} onClose={() => setOpts(false)} /> : null}
    </>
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

/** Xóa món (xóa mềm): món biến khỏi menu và POS, hóa đơn cũ vẫn giữ tên món. Lý do không bắt buộc, ghi nhật ký. */
function DeleteItem({ item, onClose }: { item: MenuItem; onClose: () => void }) {
  const [reason, setReason] = useState('');
  const del = useMenuMutation(() => api('DELETE', `/menu/items/${item.id}${reason.trim() ? `?reason=${encodeURIComponent(reason.trim())}` : ''}`), `Đã xóa ${item.name}`, onClose);
  return (
    <Modal
      title={`Xóa món · ${item.name}`}
      onClose={onClose}
      footer={
        <>
          <Button onClick={onClose}>Không xóa</Button>
          <Button variant="danger" className="flex-1" disabled={del.isPending} onClick={() => del.mutate(undefined)}>Xóa món</Button>
        </>
      }
    >
      <div className="flex flex-col gap-3">
        <InfoBox tone="warn">Món sẽ biến khỏi menu và máy POS. Hóa đơn, báo cáo cũ vẫn giữ tên món. Muốn tạm ngưng bán thì tắt "Đang bán" thay vì xóa.</InfoBox>
        <Field label="Lý do (không bắt buộc)"><Input autoFocus value={reason} maxLength={200} onChange={(e) => setReason(e.target.value)} placeholder="VD: bỏ món khỏi thực đơn" /></Field>
        <span className="text-xs text-muted">Lần xóa được ghi vào nhật ký.</span>
      </div>
    </Modal>
  );
}

function UnitForm({ menu, item, unit, onClose }: { menu: MenuResp; item: MenuItem; unit: AdminUnit | null; onClose: () => void }) {
  const [name, setName] = useState(unit?.name ?? '');
  const [price, setPrice] = useState<number | null>(unit?.price ?? null);
  const [cp, setCp] = useState<Record<Src, number | null>>({ GrabFood: unit?.channel_prices.GrabFood ?? null, ShopeeFood: unit?.channel_prices.ShopeeFood ?? null });
  const [stock, setStock] = useState<Array<{ product_id: string; grams: number | null; side_cost: number | null }>>(unit?.stock.map((x) => ({ ...x, side_cost: x.side_cost ?? 0 })) ?? []);
  const [sort, setSort] = useState<number | null>(unit?.sort ?? null);
  const body = { name: name.trim(), price: price ?? 0, channel_prices: cp, stock: stock.filter((x) => x.product_id && x.grams).map((x) => ({ product_id: x.product_id, grams: x.grams!, side_cost: x.side_cost ?? 0 })), ...(sort != null ? { sort } : {}) };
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
                <div className="w-28">
                  <MoneyInput value={x.side_cost} placeholder="Phụ liệu" onChange={(v) => setStock((a) => a.map((y, j) => (j === i ? { ...y, side_cost: v } : y)))} />
                </div>
                <Button size="sm" variant="ghost" aria-label="Bỏ" onClick={() => setStock((a) => a.filter((_, j) => j !== i))}>×</Button>
              </div>
            ))}
            {stock.length < 5 ? <Button size="sm" onClick={() => setStock((a) => [...a, { product_id: '', grams: null, side_cost: null }])}>+ Thành phẩm</Button> : null}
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
