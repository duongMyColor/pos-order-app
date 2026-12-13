/**
 * Quản lý › Cài đặt (ui/management-panel.md v0.2 › Cài đặt): trang cuộn gồm các thẻ, thẻ nào vai trò không có quyền thì không render.
 * 1 Chấm công hôm nay (+ Bảng giờ công) · 2 Tài khoản · 3 Phân quyền (Chủ) · 4 Chi phí cố định + Phí nền tảng (Chủ) ·
 * 5 Khách hàng & tích điểm · 6 Menu & giá (menu.price / pos.soldOut) · 7 Khuyến mãi (promo.edit) ·
 * 8 Hạn mức (mức lệch két — Chủ sửa, QL xem) | Thanh toán & thiết bị · 9 Giao diện (1 dòng gọn).
 * Thuế và Số dư đầu quỹ sửa trong Sổ sách › Thuế / Số dư đầu (như prototype).
 * Mỗi thẻ tự vẽ khung Panel (tabs/*).
 */
import { lazy, Suspense } from 'react';
import { can, isManager, useManage } from '../session';
import { loading } from './Panel';

const Attendance = lazy(() => import('../tabs/Attendance'));
const Staff = lazy(() => import('../tabs/Staff'));
const Customers = lazy(() => import('../tabs/Customers'));
const Promotions = lazy(() => import('../tabs/Promotions'));
const CostCards = lazy(() => import('../tabs/Settings').then((m) => ({ default: m.CostCards })));
const MenuCard = lazy(() => import('../tabs/Settings').then((m) => ({ default: m.MenuCard })));
const LimitsCard = lazy(() => import('../tabs/Settings').then((m) => ({ default: m.LimitsCard })));
const PaymentCard = lazy(() => import('../tabs/Settings').then((m) => ({ default: m.PaymentCard })));
const ThemeCard = lazy(() => import('../tabs/Settings').then((m) => ({ default: m.ThemeCard })));
const Devices = lazy(() => import('../tabs/Devices'));

export function ConfigSection() {
  const isOwner = useManage((s) => s.session?.staff.base === 'owner');
  const manager = isManager();
  return (
    <div className="flex flex-col gap-3.5">
      <Suspense fallback={loading}>
        {can('staff.clock') === 'yes' ? <Attendance /> : null}
        {manager ? <Staff /> : null}
        {isOwner ? <CostCards /> : null}
        {manager ? <Customers /> : null}
        {can('menu.price') === 'yes' || can('pos.soldOut') === 'yes' ? <MenuCard /> : null}
        {can('promo.edit') === 'yes' ? <Promotions /> : null}
        {manager ? (
          <div className="grid grid-cols-2 items-start gap-3.5 max-[900px]:grid-cols-1">
            <LimitsCard />
            <PaymentCard devices={<Devices />} />
          </div>
        ) : null}
        <ThemeCard />
      </Suspense>
    </div>
  );
}
