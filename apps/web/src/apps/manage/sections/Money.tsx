/** Quản lý › Tiền & Két (ui/management-panel.md v0.2 › Tiền & Két; bố cục theo prototype "Quán Quay POS"). */
import { lazy, Suspense, useState } from 'react';
import { businessDate } from '@pos/shared';
import { can, isManager, useManage } from '../session';
import { usePendingCount } from '../tabs/Approvals';
import { AuditFilters, CancelsByStaff, type AuditFilter } from '../tabs/Audit';
import { loading, Panel } from './Panel';

const Approvals = lazy(() => import('../tabs/Approvals'));
const Audit = lazy(() => import('../tabs/Audit'));
const ShiftControl = lazy(() => import('../tabs/Shifts').then((m) => ({ default: m.ShiftControl })));
const ShiftLog = lazy(() => import('../tabs/Shifts').then((m) => ({ default: m.ShiftLog })));
const ExpenseBook = lazy(() => import('../tabs/Shifts').then((m) => ({ default: m.ExpenseBook })));
const Bank = lazy(() => import('../tabs/Bank'));
const OwnerChecks = lazy(() => import('../tabs/Fraud').then((m) => ({ default: m.OwnerChecks })));

/** "❓ Phần này để làm gì?" — chữ lấy từ prototype (WHY). */
const WHY_CHODUYET: [string, string] = [
  'Việc nhân viên không được tự làm nằm ở đây chờ quản lý hoặc chủ duyệt.',
  'Linh xin hủy 1/4 con gà đã chặt vì khách chê nguội → quản lý ra xem tận mắt rồi mới bấm Duyệt. Máy ghi tên người duyệt vào nhật ký.',
];
const WHY_NHATKY: [string, string] = [
  'Mọi thao tác nhạy cảm (hủy, xóa đơn, in lại, sửa giá, đăng nhập sai PIN…) đều ghi ở đây. Không ai sửa hay xóa được.',
  'Thấy Linh hủy 3 lần trong ngày, toàn món thịt, lý do na ná nhau → hỏi người duyệt và xem camera đúng giờ đó.',
];

function ApprovalsPanel() {
  const n = usePendingCount();
  return (
    <Panel title={`Chờ duyệt (${n})`} why={WHY_CHODUYET}>
      <Approvals />
      <span className="text-xs text-muted">Khi quản lý có mặt, duyệt ngay trên POS bằng PIN. Khi vắng, yêu cầu hiện ở đây và trên điện thoại.</span>
    </Panel>
  );
}

function AuditPanel() {
  const [filter, setFilter] = useState<AuditFilter>('all');
  const [date, setDate] = useState(() => businessDate(Date.now()));
  return (
    <Panel title="Nhật ký kiểm soát" why={WHY_NHATKY} action={<AuditFilters filter={filter} onFilter={setFilter} date={date} onDate={setDate} />}>
      <Audit filter={filter} date={date} />
    </Panel>
  );
}

export function MoneySection() {
  const isOwner = useManage((s) => s.session?.staff.base === 'owner');
  return (
    <div className="flex flex-col gap-3.5">
      {isManager() ? <ApprovalsPanel /> : null}
      <Panel title="Hủy theo nhân viên">
        <CancelsByStaff />
      </Panel>
      <AuditPanel />
      {isOwner && can('report.fraud') === 'yes' ? (
        <Panel title="📋 Đối chiếu của chủ" note="Những việc máy không tự kiểm được: so đơn Grab/Shopee với app, nhờ người mua thử.">
          <OwnerChecks />
        </Panel>
      ) : null}
      <Suspense fallback={loading}>
        {isOwner ? (
          <>
            <ShiftControl />
            <ShiftLog />
          </>
        ) : (
          // QL: Chốt ca · đối soát két và Biên bản các ca đứng cạnh nhau (prototype).
          <div className="grid gap-3.5 min-[901px]:grid-cols-2 [&>section]:min-w-0">
            <ShiftControl />
            <ShiftLog />
          </div>
        )}
        <ExpenseBook />
      </Suspense>
      {can('cash.approve') === 'yes' ? (
        <Panel title="Ngân hàng" note="Giao dịch ngân hàng chưa khớp với đơn QR nào.">
          <Bank />
        </Panel>
      ) : null}
    </div>
  );
}
