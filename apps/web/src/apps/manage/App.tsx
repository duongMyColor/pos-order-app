/**
 * Quản lý — ui/management-panel.md v0.2, design-system/13 CMP-M-01: appbar (Quản lý · Sổ sách · Tài liệu) + 4 chip mục.
 * Mỗi tab tải lười (CMP-M-20); mục không có quyền KHÔNG render (CMP-M-21).
 */
import { QueryClient, QueryClientProvider, useQuery } from '@tanstack/react-query';
import clsx from 'clsx';
import { Component, lazy, Suspense, useCallback, useEffect, useState, type ErrorInfo, type ReactNode } from 'react';
import { Button, Chip, CountBadge, Toasts } from '../../design-system/components';

class ErrorBoundary extends Component<{ children: ReactNode }, { error: Error | null }> {
  state: { error: Error | null } = { error: null };
  static getDerivedStateFromError(error: Error) { return { error }; }
  componentDidCatch(error: Error, info: ErrorInfo) { console.error('ErrorBoundary caught:', error, info); }
  render() {
    if (this.state.error) return <div className="p-8 text-center"><h2 className="text-danger font-bold">Lỗi render</h2><pre className="mt-2 text-left text-sm whitespace-pre-wrap bg-surface-2 p-4 rounded">{this.state.error.message}{'\n'}{this.state.error.stack}</pre><button className="mt-4 rounded bg-accent px-4 py-2 text-accent-fg" onClick={() => this.setState({ error: null })}>Thử lại</button></div>;
    return this.props.children;
  }
}
import { api, getAuth, onAuthEvents, setAuth } from '../../shared/api';
import { delMeta, getMeta, setMeta } from '../../shared/db';
import { PinOnlyLoginScreen } from '../../shared/screens';
import { ApproveModal } from '../pos/Approve';
import { can, isManager, useManage, type ManageSession } from './session';

const Overview = lazy(() => import('./tabs/Overview'));
const Books = lazy(() => import('./tabs/Books'));
const DocsPage = lazy(() => import('./docs/DocsPage'));
const MoneySection = lazy(() => import('./Sections').then((m) => ({ default: m.MoneySection })));
const StockSection = lazy(() => import('./Sections').then((m) => ({ default: m.StockSection })));
const ConfigSection = lazy(() => import('./Sections').then((m) => ({ default: m.ConfigSection })));


const queryClient = new QueryClient({ defaultOptions: { queries: { staleTime: 15_000, retry: 1, refetchOnWindowFocus: true } } });

type SecKey = 'tong-quan' | 'tien' | 'kho' | 'caidat';
type DocKey = 'bat-dau' | 'huong-dan' | 'quy-trinh' | 'so-sach-hd' | 'gian-lan';
type ViewKey = 'quan-ly' | 'so-sach' | DocKey;

export function App() {
  const [boot, setBoot] = useState<'loading' | 'ready'>('loading');
  const session = useManage((s) => s.session);
  const storeName = useManage((s) => s.storeName);

  useEffect(() => {
    (async () => {
      // SEC-04: Quản lý không ghép thiết bị — chỉ phiên đăng nhập PIN. Bỏ device token cũ (nếu máy từng ghép).
      await delMeta('manage', 'device');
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
      revoked: () => void logout(),
      sessionExpired: () => void logout(),
    });
  }, []);

  const login = useCallback(async (pin: string) => {
    const r = await api<{ token: string; staff: ManageSession['staff']; permissions: ManageSession['permissions'] }>('POST', '/auth/manage-pin', { pin });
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

  if (boot === 'loading') return null;
  if (!session) {
    return (
      <>
        <PinOnlyLoginScreen storeName={storeName} title="Quản lý" login={login} />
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

let loggingOut = false;
async function logout() {
  if (loggingOut) return;
  loggingOut = true;
  try {
    if (getAuth().session) await api('POST', '/auth/logout').catch(() => undefined);
  } finally {
    loggingOut = false;
  }
  setAuth({ session: null });
  await delMeta('manage', 'session');
  useManage.setState({ session: null });
  queryClient.clear();
}

/** Thanh trên (CMP-M-01 .mg-topbar): ca hiện tại · người đứng quầy. */
function ShiftInfo() {
  const cur = useQuery({
    queryKey: ['shift-current'],
    queryFn: () => api<{ shift: { name: string; opened_at: string; cashier_id: string } | null }>('GET', '/shifts/current'),
    refetchInterval: 30_000,
  });
  const staff = useQuery({ queryKey: ['staff-login'], queryFn: () => api<{ items: Array<{ id: string; name: string }> }>('GET', '/auth/staff') });
  const sh = cur.data?.shift;
  if (!cur.data) return null;
  if (!sh) return <span className="ml-auto text-sm text-muted">Chưa mở ca</span>;
  const cashier = staff.data?.items.find((x) => x.id === sh.cashier_id)?.name;
  const from = new Date(sh.opened_at).toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit' });
  return (
    <span className="ml-auto flex flex-wrap items-center gap-3 text-sm text-muted">
      <span>{sh.name} · từ {from}</span>
      {cashier ? <span>NV order <b className="text-fg">{cashier}</b></span> : null}
    </span>
  );
}

const ROLE_NOTE: Record<string, string> = {
  owner: 'Toàn quyền. 4 mục: Tổng quan · Tiền & Két · Kho · Cài đặt. Tổng quan là nơi kiểm tra quán và gian lận mỗi tối.',
  manager: 'Điều hành ca tại quán. Giống Chủ nhưng không xem lãi lỗ, giá vốn, thiết lập ngân hàng.',
};

function Shell() {
  const session = useManage((s) => s.session)!;
  const storeName = useManage((s) => s.storeName);
  const isOwner = session.staff.base === 'owner';
  const manager = isManager();
  const [view, setView] = useState<ViewKey>('quan-ly');
  const [sec, setSec] = useState<SecKey>('tong-quan');
  // Badge đếm yêu cầu chờ duyệt (management-panel.md v0.2 › Layout).
  const pending = useQuery({
    queryKey: ['approvals', 'pending'],
    queryFn: () => api<{ items: unknown[] }>('GET', '/approvals?status=pending'),
    enabled: manager,
    refetchInterval: 60_000,
  });
  const nPending = pending.data?.items.length ?? 0;
  const pages: Array<{ key: ViewKey; label: string; show: boolean; doc?: boolean }> = [
    { key: 'quan-ly', label: 'Quản lý', show: true },
    { key: 'so-sach', label: '📒 Sổ sách', show: isOwner },
    { key: 'bat-dau', label: '🧭 Bắt đầu', show: true, doc: true },
    { key: 'huong-dan', label: '📍 Hướng dẫn', show: true, doc: true },
    { key: 'quy-trinh', label: '📘 Quy trình', show: true, doc: true },
    { key: 'so-sach-hd', label: '📗 Hiểu Sổ sách', show: isOwner, doc: true },
    { key: 'gian-lan', label: '🛡 Gian lận', show: isOwner && can('report.fraud') === 'yes', doc: true },
  ];
  const secs: Array<{ key: SecKey; label: string }> = [
    { key: 'tong-quan', label: 'Tổng quan' },
    { key: 'tien', label: 'Tiền & Két' },
    { key: 'kho', label: 'Kho' },
    { key: 'caidat', label: 'Cài đặt' },
  ];
  const goSec = (k: SecKey) => {
    setView('quan-ly');
    setSec(k);
    window.scrollTo({ top: 0 });
  };
  const roleLabel = { owner: 'Chủ cửa hàng', manager: 'Quản lý', staff: 'Nhân viên' }[session.staff.base] ?? session.staff.role_id;
  const visiblePages = pages.filter((p) => p.show);
  return (
    <div className="min-h-screen">
      <header className="sticky top-0 z-20 border-b border-line bg-surface">
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2 px-4 py-2.5">
          <div className="mr-auto flex items-center gap-2.5">
            <span className="grid h-8 w-8 place-items-center rounded-btn bg-accent font-display text-[15px] font-bold text-accent-fg">QQ</span>
            <div className="leading-tight">
              <h1 className="m-0 font-display text-lg font-bold">{storeName}</h1>
              <small className="block text-xs text-muted">Quản lý quán · Vịt quay · Gà quay · Heo quay</small>
            </div>
          </div>
          <nav className="flex max-w-full gap-1 overflow-x-auto rounded bg-surface-2 p-1" role="tablist">
            {visiblePages.map((p, i) => (
              <span key={p.key} className="contents">
                {p.doc && !visiblePages[i - 1]?.doc ? (
                  <span aria-hidden className="ml-1 self-center whitespace-nowrap border-l border-line px-1 pl-2.5 text-[10.5px] uppercase tracking-[.06em] text-muted">Tài liệu</span>
                ) : null}
                <button
                  type="button"
                  role="tab"
                  aria-selected={view === p.key}
                  onClick={() => (setView(p.key), window.scrollTo({ top: 0 }))}
                  className={clsx(
                    'flex items-center whitespace-nowrap rounded-sm px-3 py-[7px]',
                    p.doc ? 'font-medium' : 'font-semibold',
                    view === p.key ? 'bg-surface text-fg shadow' : 'text-muted hover:text-fg',
                  )}
                >
                  {p.label}
                  {p.key === 'quan-ly' ? <CountBadge n={nPending} /> : null}
                </button>
              </span>
            ))}
          </nav>
        </div>
      </header>
      {view === 'quan-ly' ? (
        <main className="flex flex-col gap-3.5 px-4 pb-10 pt-4">
          <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
            <div className="flex flex-wrap items-center gap-2.5">
              <span className="grid h-10 w-10 flex-none place-items-center rounded-full bg-accent font-display text-lg font-bold text-accent-fg">
                {session.staff.name.trim().charAt(0).toUpperCase()}
              </span>
              <div className="mr-1.5 flex flex-col leading-tight">
                <b>{session.staff.name}</b>
                <span className="text-sm text-muted">{roleLabel}</span>
              </div>
              <Button size="sm" onClick={() => void logout()}>Đăng xuất</Button>
            </div>
            {manager ? <ShiftInfo /> : null}
          </div>
          <nav className="flex gap-1.5 overflow-x-auto pb-0.5" aria-label="Mục quản lý">
            {secs.map((t) => (
              <Chip key={t.key} active={sec === t.key} onClick={() => setSec(t.key)}>
                {t.label}
                {t.key === 'tien' ? <CountBadge n={nPending} /> : null}
              </Chip>
            ))}
          </nav>
          <p className="-mt-1 mb-0 text-sm text-muted">{ROLE_NOTE[session.staff.base] ?? ''}</p>
          <ErrorBoundary>
          <Suspense fallback={<div className="p-8 text-center text-muted">Đang tải…</div>}>
            {sec === 'tong-quan' ? <Overview go={goSec} /> : null}
            {sec === 'tien' ? <MoneySection /> : null}
            {sec === 'kho' ? <StockSection /> : null}
            {sec === 'caidat' ? <ConfigSection /> : null}
          </Suspense>
          </ErrorBoundary>
        </main>
      ) : (
        <main className="px-4 pb-10 pt-4">
          <ErrorBoundary>
          <Suspense fallback={<div className="p-8 text-center text-muted">Đang tải…</div>}>
            {view === 'so-sach' && isOwner ? <Books onGuide={() => (setView('so-sach-hd'), window.scrollTo({ top: 0 }))} /> : null}
            {view !== 'so-sach' ? (
              <DocsPage
                page={view}
                onNavigate={(t) => {
                  if (t.view === 'quan-ly') goSec(t.sec ?? 'tong-quan');
                  else (setView(t.view), window.scrollTo({ top: 0 }));
                }}
              />
            ) : null}
          </Suspense>
          </ErrorBoundary>
        </main>
      )}
      <ApproveModal />
      <Toasts />
    </div>
  );
}
