/**
 * Quản lý — ui/management-panel.md, design-system/13. Điều hướng chip ngang (CMP-M-01).
 * Mỗi tab tải lười (CMP-M-20); mục không có quyền KHÔNG render (CMP-M-21).
 */
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { lazy, Suspense, useCallback, useEffect, useState } from 'react';
import { Button, Chip, Toasts } from '../../design-system/components';
import { api, onAuthEvents, setAuth } from '../../shared/api';
import { delMeta, getMeta, setMeta, wipeDevice } from '../../shared/db';
import { LoginScreen, PairScreen, type PairResult, type StaffOption } from '../../shared/screens';
import { ApproveModal } from '../pos/Approve';
import { can, isManager, useManage, type ManageSession } from './session';

const Dashboard = lazy(() => import('./tabs/Dashboard'));
const Stock = lazy(() => import('./tabs/Stock'));
const Shifts = lazy(() => import('./tabs/Shifts'));
const Bank = lazy(() => import('./tabs/Bank'));
const Audit = lazy(() => import('./tabs/Audit'));
const Devices = lazy(() => import('./tabs/Devices'));
const Approvals = lazy(() => import('./tabs/Approvals'));
const Books = lazy(() => import('./tabs/Books'));
const RawMeat = lazy(() => import('./tabs/RawMeat'));
const Ingredients = lazy(() => import('./tabs/Ingredients'));
const Staff = lazy(() => import('./tabs/Staff'));
const Promotions = lazy(() => import('./tabs/Promotions'));
const Customers = lazy(() => import('./tabs/Customers'));
const Settings = lazy(() => import('./tabs/Settings'));
const Fraud = lazy(() => import('./tabs/Fraud'));

const queryClient = new QueryClient({ defaultOptions: { queries: { staleTime: 15_000, retry: 1, refetchOnWindowFocus: true } } });

type TabKey = 'dash' | 'approvals' | 'books' | 'stock' | 'raw' | 'ing' | 'shifts' | 'bank' | 'staff' | 'promo' | 'customers' | 'fraud' | 'audit' | 'settings' | 'devices';

export function App() {
  const [boot, setBoot] = useState<'loading' | 'pair' | 'ready'>('loading');
  const session = useManage((s) => s.session);
  const storeName = useManage((s) => s.storeName);

  useEffect(() => {
    (async () => {
      const dev = await getMeta<{ token: string }>('manage', 'device');
      if (!dev) return setBoot('pair');
      setAuth({ device: dev.token });
      const s = await getMeta<ManageSession>('manage', 'session');
      if (s) {
        setAuth({ session: s.token });
        useManage.setState({ session: s });
      }
      const name = await getMeta<string>('manage', 'store_name');
      if (name) useManage.setState({ storeName: name });
      setBoot('ready');
    })();
    onAuthEvents({
      revoked: () => void wipeDevice('manage').then(() => location.reload()),
      sessionExpired: () => void logout(),
    });
  }, []);

  const loadStaff = useCallback(async () => (await api<{ items: StaffOption[] }>('GET', '/auth/staff')).items, []);
  const login = useCallback(async (staffId: string, pin: string) => {
    const r = await api<{ token: string; staff: ManageSession['staff']; permissions: ManageSession['permissions'] }>('POST', '/auth/pin', { staff_id: staffId, pin });
    const s: ManageSession = { token: r.token, staff: r.staff, permissions: r.permissions };
    setAuth({ session: r.token });
    await setMeta('manage', 'session', s);
    useManage.setState({ session: s });
    const me = await api<{ store: { name: string } | null }>('GET', '/me').catch(() => null);
    if (me?.store) {
      useManage.setState({ storeName: me.store.name });
      await setMeta('manage', 'store_name', me.store.name);
    }
  }, []);

  const onPaired = async (r: PairResult) => {
    await setMeta('manage', 'device', { token: r.token });
    setAuth({ device: r.token });
    setBoot('ready');
  };

  if (boot === 'loading') return null;
  if (boot === 'pair') return <PairScreen title="Ghép điện thoại Quản lý" defaultName="Điện thoại chủ" onPaired={onPaired} />;
  if (!session) {
    return (
      <>
        <LoginScreen storeName={storeName} loadStaff={loadStaff} login={login} />
        <Toasts />
      </>
    );
  }
  return (
    <QueryClientProvider client={queryClient}>
      <Shell />
    </QueryClientProvider>
  );
}

async function logout() {
  await api('POST', '/auth/logout').catch(() => undefined);
  setAuth({ session: null });
  await delMeta('manage', 'session');
  useManage.setState({ session: null });
  queryClient.clear();
}

function Shell() {
  const session = useManage((s) => s.session)!;
  const storeName = useManage((s) => s.storeName);
  // CMP-M-21: chỉ hiện mục người dùng có quyền.
  const tabs: Array<{ key: TabKey; label: string; show: boolean }> = [
    { key: 'dash', label: 'Tổng quan', show: can('report.revenue') === 'yes' },
    { key: 'approvals', label: 'Chờ duyệt', show: isManager() },
    { key: 'books', label: 'Sổ sách', show: session.staff.base === 'owner' },
    { key: 'stock', label: 'Kho', show: can('stock.in') !== 'no' || isManager() },
    { key: 'raw', label: 'Thịt sống', show: isManager() },
    { key: 'ing', label: 'NL', show: isManager() },
    { key: 'shifts', label: 'Ca / Két', show: isManager() },
    { key: 'bank', label: 'Ngân hàng', show: can('cash.approve') === 'yes' },
    { key: 'staff', label: 'NV', show: isManager() },
    { key: 'promo', label: 'KM', show: can('promo.edit') === 'yes' },
    { key: 'customers', label: 'Khách', show: isManager() },
    { key: 'fraud', label: 'Gian lận', show: can('report.fraud') === 'yes' },
    { key: 'audit', label: 'Nhật ký', show: isManager() },
    { key: 'settings', label: 'Cài đặt', show: session.staff.base === 'owner' },
    { key: 'devices', label: 'Thiết bị', show: isManager() },
  ];
  const visible = tabs.filter((t) => t.show);
  const [tab, setTab] = useState<TabKey>(visible[0]?.key ?? 'stock');
  return (
    <div className="min-h-screen">
      <header className="sticky top-0 z-20 border-b border-line bg-surface">
        <div className="flex items-center gap-3 px-4 py-2">
          <span className="flex h-8 w-8 items-center justify-center rounded-btn bg-accent font-display font-bold text-accent-fg">Q</span>
          <div className="min-w-0 flex-1">
            <div className="truncate font-display font-bold">{storeName}</div>
            <div className="text-xs text-muted">
              {session.staff.name} · {{ owner: 'Chủ', manager: 'Quản lý', staff: 'Nhân viên' }[session.staff.base] ?? session.staff.role_id}
            </div>
          </div>
          <Button size="sm" onClick={() => void logout()}>Đăng xuất</Button>
        </div>
        <nav className="flex gap-2 overflow-x-auto px-4 pb-2">
          {visible.map((t) => (
            <Chip key={t.key} active={tab === t.key} onClick={() => setTab(t.key)}>
              {t.label}
            </Chip>
          ))}
        </nav>
      </header>
      <main className="p-4">
        <Suspense fallback={<div className="p-8 text-center text-muted">Đang tải…</div>}>
          {tab === 'dash' ? <Dashboard /> : null}
          {tab === 'stock' ? <Stock /> : null}
          {tab === 'shifts' ? <Shifts /> : null}
          {tab === 'bank' ? <Bank /> : null}
          {tab === 'audit' ? <Audit /> : null}
          {tab === 'devices' ? <Devices /> : null}
          {tab === 'approvals' ? <Approvals /> : null}
          {tab === 'books' ? <Books /> : null}
          {tab === 'raw' ? <RawMeat /> : null}
          {tab === 'ing' ? <Ingredients /> : null}
          {tab === 'staff' ? <Staff /> : null}
          {tab === 'promo' ? <Promotions /> : null}
          {tab === 'customers' ? <Customers /> : null}
          {tab === 'fraud' ? <Fraud /> : null}
          {tab === 'settings' ? <Settings /> : null}
        </Suspense>
        {!visible.length ? <div className="p-8 text-center text-muted">Vai trò của bạn chưa có mục nào trong Quản lý.</div> : null}
      </main>
      <ApproveModal />
      <Toasts />
    </div>
  );
}
