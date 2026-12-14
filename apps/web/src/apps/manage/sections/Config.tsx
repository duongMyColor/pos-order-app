/**
 * Quản lý › Cài đặt — sidebar sub-tabs:
 *   Nhân sự: Chấm công, Tài khoản NV
 *   Menu & Bán: Menu & giá, Khuyến mãi, Khách hàng & tích điểm
 *   Hệ thống: Hạn mức, Thanh toán & thiết bị, Giao diện
 */
import { lazy, Suspense, useState } from 'react';
import { can, isManager, useManage } from '../session';
import { SideNav } from './SideNav';
import { loading } from './Panel';

const Attendance = lazy(() => import('../tabs/Attendance'));
const Staff = lazy(() => import('../tabs/Staff'));
const Customers = lazy(() => import('../tabs/Customers'));
const Promotions = lazy(() => import('../tabs/Promotions'));
const MenuCard = lazy(() => import('../tabs/Settings').then((m) => ({ default: m.MenuCard })));
const LimitsCard = lazy(() => import('../tabs/Settings').then((m) => ({ default: m.LimitsCard })));
const PaymentCard = lazy(() => import('../tabs/Settings').then((m) => ({ default: m.PaymentCard })));
const ThemeCard = lazy(() => import('../tabs/Settings').then((m) => ({ default: m.ThemeCard })));
const Devices = lazy(() => import('../tabs/Devices'));

type SubTab = 'nhansu' | 'menu' | 'hethong';

export function ConfigSection() {
  const isOwner = useManage((s) => s.session?.staff.base === 'owner');
  const manager = isManager();
  const [sub, setSub] = useState<SubTab>('nhansu');

  const items: Array<{ value: SubTab; label: string }> = [
    { value: 'nhansu', label: 'Nhân sự' },
    { value: 'menu', label: 'Menu & Bán' },
    { value: 'hethong', label: 'Hệ thống' },
  ];

  return (
    <SideNav value={sub} onChange={setSub} items={items}>
      <div className="flex flex-col gap-3.5">
        <Suspense fallback={loading}>
          {sub === 'nhansu' ? (
            <>
              {can('staff.clock') === 'yes' ? <Attendance /> : null}
              {manager ? <Staff /> : null}
            </>
          ) : null}
          {sub === 'menu' ? (
            <>
              {can('menu.price') === 'yes' || can('pos.soldOut') === 'yes' ? <MenuCard /> : null}
              {can('promo.edit') === 'yes' ? <Promotions /> : null}
              {manager ? <Customers /> : null}
            </>
          ) : null}
          {sub === 'hethong' ? (
            <>
              {manager ? (
                <>
                  <LimitsCard />
                  <PaymentCard devices={<Devices />} />
                </>
              ) : null}
              <ThemeCard />
            </>
          ) : null}
        </Suspense>
      </div>
    </SideNav>
  );
}
