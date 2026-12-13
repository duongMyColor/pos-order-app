/**
 * Nhật ký kiểm soát — chỉ đọc (audit-log.md; management-panel.md v0.2 › Tiền & Két mục 2–3).
 * Bản đầu giới hạn 500 dòng/ngày (EP audit-log).
 */
import { useQuery } from '@tanstack/react-query';
import clsx from 'clsx';
import { businessDate, formatClock, formatVnd } from '@pos/shared';
import { Chip, EmptyState, Input } from '../../../design-system/components';
import { api } from '../../../shared/api';

interface Row {
  id: string;
  type: string;
  staff_name: string | null;
  approver_name: string | null;
  order_code: string | null;
  amount: number | null;
  reason: string;
  created_at: string;
}

export const AUDIT_LABEL: Record<string, string> = {
  'order.create': 'Tạo đơn',
  'order.item_void': 'Hủy món',
  'order.bill_void': 'Hủy hóa đơn',
  'order.preorder_cancel': 'Hủy đơn hẹn',
  'order.cart_clear': 'Xóa đơn',
  'order.reprint': 'In lại',
  'payment.received': 'Thu tiền',
  'payment.refund': 'Trả lại tiền',
  'payment.qr_unmatched': 'QR chưa khớp',
  'payment.bank_assign': 'Gán giao dịch NH',
  'order.price_mismatch': 'Lệch giá',
  'cash.drawer_open': 'Mở két',
  'promo.auto': 'KM (tự động)',
  'loyalty.redeem': 'Dùng điểm (tự động)',
  'loyalty.create': 'Tạo thành viên',
  'loyalty.staff_phone': 'SĐT nhân viên',
  'stock.in': 'Nhập lò',
  'stock.discard': 'Bỏ / NV ăn',
  'stock.void': 'Hủy phiếu kho',
  'menu.sold_out': 'Báo hết món',
  'shift.open': 'Mở ca',
  'shift.count': 'Đếm két',
  'shift.close': 'Chốt ca',
  'cash.expense': 'Ghi chi',
  'cash.expense_delete': 'Xóa khoản chi',
  'stock.edit': 'Sửa phiếu kho',
  'stock.count': 'Chốt kho',
  'raw.buy': 'Mua thịt sống',
  'raw.loss': 'Thịt sống hỏng',
  'raw.count': 'Đếm tủ',
  'raw.void': 'Hủy phiếu thịt sống',
  'ingredient.buy': 'Nhập nguyên liệu',
  'ingredient.void': 'Hủy phiếu NL',
  'ingredient.count': 'Kiểm kê NL',
  'debt.pay': 'Trả nợ',
  'books.edit': 'Sửa sổ',
  'books.lock': 'Khóa sổ',
  'books.unlock': 'Mở khóa sổ',
  'settings.change': 'Sửa cài đặt',
  'menu.edit': 'Sửa menu',
  'menu.price': 'Sửa giá',
  'promo.edit': 'Sửa khuyến mãi',
  'staff.edit': 'Sửa nhân viên',
  'staff.pin_reset': 'Đặt lại PIN',
  'role.edit': 'Sửa phân quyền',
  'attendance.clock': 'Chấm công',
  'attendance.edit': 'Sửa chấm công',
  'auth.login': 'Đăng nhập',
  'auth.login_offline': 'Đăng nhập (mất mạng)',
  'auth.logout': 'Đăng xuất',
  'auth.pin_fail': 'Sai PIN',
  'auth.pin_locked': 'Khóa PIN',
  'auth.approve': 'Duyệt bằng PIN',
  'device.pair': 'Ghép thiết bị',
  'device.revoke': 'Thu hồi thiết bị',
  'owner.app_check': 'So đơn app',
  'fraud.mystery': 'Mua thử',
  'owner.finding_done': 'Chủ xử lý thông báo',
  'owner.finding_reopen': 'Mở lại thông báo',
  'stock.product': 'Sửa danh mục kho',
};
export const auditLabel = (t: string) => AUDIT_LABEL[t] ?? t;

/** Nhóm lọc như prototype: Hủy, trả lại / KM, điểm (máy tự áp) / In lại, mở két, sửa giá… */
const VOID_TYPES = new Set(['order.item_void', 'order.bill_void', 'order.preorder_cancel', 'order.cart_clear', 'payment.refund']);
const AUTO_TYPES = new Set(['promo.auto', 'loyalty.redeem']);
const OTHER_TYPES = new Set(['order.reprint', 'cash.drawer_open', 'menu.price', 'order.price_mismatch', 'auth.pin_fail', 'loyalty.staff_phone', 'cash.expense_delete', 'stock.edit', 'stock.void']);
export type AuditFilter = 'all' | 'void' | 'auto' | 'other';
type Filter = AuditFilter;
export const AUDIT_FILTERS: Array<{ value: Filter; label: string }> = [
  { value: 'all', label: 'Tất cả' },
  { value: 'void', label: 'Hủy, trả lại' },
  { value: 'auto', label: 'KM, điểm (máy tự áp)' },
  { value: 'other', label: 'In lại, mở két, sửa giá…' },
];
const match = (f: Filter, t: string) => f === 'all' || (f === 'void' ? VOID_TYPES.has(t) : f === 'auto' ? AUTO_TYPES.has(t) : OTHER_TYPES.has(t));

export function useAuditDay(date: string) {
  return useQuery({ queryKey: ['audit', date], queryFn: () => api<{ items: Row[] }>('GET', `/audit-log?date=${date}`) });
}

const useStaffList = () =>
  useQuery({ queryKey: ['staff-login'], queryFn: () => api<{ items: Array<{ id: string; name: string; role_id: string; locked: boolean }> }>('GET', '/auth/staff') });

/** Hủy theo nhân viên (hôm nay): số lần hủy + tiền, KM/điểm máy tự áp. ≥ 2 hủy → thẻ đỏ. Mọi NV đều có thẻ, kể cả 0 hủy. */
export function CancelsByStaff() {
  const q = useAuditDay(businessDate(Date.now()));
  const staff = useStaffList();
  const by = new Map<string, { h: number; ha: number; g: number; ga: number }>();
  for (const x of staff.data?.items ?? []) if (!x.locked) by.set(x.name, { h: 0, ha: 0, g: 0, ga: 0 });
  for (const a of q.data?.items ?? []) {
    const isVoid = VOID_TYPES.has(a.type);
    const isAuto = AUTO_TYPES.has(a.type);
    if (!isVoid && !isAuto) continue;
    const k = a.staff_name ?? '—';
    const s = by.get(k) ?? { h: 0, ha: 0, g: 0, ga: 0 };
    if (isVoid) (s.h++, (s.ha += a.amount ?? 0));
    else (s.g++, (s.ga += a.amount ?? 0));
    by.set(k, s);
  }
  if (q.isLoading) return <EmptyState>Đang tải…</EmptyState>;
  if (!by.size) return <EmptyState>Hôm nay chưa có ai hủy món, hủy hóa đơn hay được KM.</EmptyState>;
  return (
    <div className="grid grid-cols-[repeat(auto-fill,minmax(140px,1fr))] gap-2.5">
      {[...by.entries()]
        .sort((a, b) => b[1].h - a[1].h || b[1].ha - a[1].ha)
        .map(([n, s]) => (
          <div key={n} className="rounded-btn border border-line bg-surface p-3 text-center">
            <div className={clsx('font-display text-[22px] font-bold', s.h >= 2 && 'text-danger')}>{s.h} hủy</div>
            <div className="mt-0.5 text-xs text-muted">
              {n} · {formatVnd(s.ha)}
              <br />
              KM, điểm máy tự áp: {s.g} lần · {formatVnd(s.ga)}
            </div>
          </div>
        ))}
    </div>
  );
}

/** Chip lọc + ngày — đặt bên phải tiêu đề thẻ (prototype). */
export function AuditFilters({ filter, onFilter, date, onDate }: { filter: AuditFilter; onFilter: (f: AuditFilter) => void; date: string; onDate: (d: string) => void }) {
  return (
    <div className="flex flex-wrap items-center gap-1.5">
      {AUDIT_FILTERS.map((x) => (
        <Chip key={x.value} active={filter === x.value} onClick={() => onFilter(x.value)}>
          {x.label}
        </Chip>
      ))}
      <Input type="date" aria-label="Ngày" value={date} onChange={(e) => e.target.value && onDate(e.target.value)} className="!min-h-[36px] w-[150px] text-sm" />
    </div>
  );
}

export default function Audit({ filter = 'all', date }: { filter?: AuditFilter; date?: string }) {
  const day = date ?? businessDate(Date.now());
  const f = filter;
  const q = useAuditDay(day);
  const rows = (q.data?.items ?? []).filter((a) => match(f, a.type));
  return (
    <div className="flex flex-col gap-3">
      {!rows.length ? (
        <EmptyState>{q.isLoading ? 'Đang tải…' : 'Không có nhật ký'}</EmptyState>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-left">
            <thead>
              <tr className="text-label uppercase text-muted">
                <th className="border-b border-line px-1.5 py-2 font-semibold">Giờ</th>
                <th className="border-b border-line px-1.5 py-2 font-semibold">Nhân viên</th>
                <th className="border-b border-line px-1.5 py-2 font-semibold">Loại</th>
                <th className="border-b border-line px-1.5 py-2 font-semibold">Đơn</th>
                <th className="border-b border-line px-1.5 py-2 text-right font-semibold">Số tiền</th>
                <th className="border-b border-line px-1.5 py-2 font-semibold">Lý do</th>
                <th className="border-b border-line px-1.5 py-2 font-semibold">Người duyệt</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((a) => (
                <tr key={a.id}>
                  <td className="whitespace-nowrap border-b border-line px-1.5 py-2">{formatClock(Date.parse(a.created_at))}</td>
                  <td className="whitespace-nowrap border-b border-line px-1.5 py-2 font-semibold">{a.staff_name ?? '—'}</td>
                  <td className="whitespace-nowrap border-b border-line px-1.5 py-2">{auditLabel(a.type)}</td>
                  <td className="whitespace-nowrap border-b border-line px-1.5 py-2">{a.order_code ? `#${a.order_code}` : '—'}</td>
                  <td className="whitespace-nowrap border-b border-line px-1.5 py-2 text-right">{a.amount ? formatVnd(a.amount) : '—'}</td>
                  <td className="min-w-[180px] border-b border-line px-1.5 py-2 text-muted">{a.reason || '—'}</td>
                  <td className="whitespace-nowrap border-b border-line px-1.5 py-2">{a.approver_name ?? '—'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <span className="text-xs text-muted">Nhật ký chỉ ghi thêm, không ai sửa hoặc xóa được, kể cả chủ.</span>
    </div>
  );
}
