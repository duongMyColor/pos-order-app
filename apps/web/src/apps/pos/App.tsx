/** POS — ghép máy → đăng nhập PIN → bán hàng. ui/pos-screen.md, design-system/11. */
import clsx from 'clsx';
import { lazy, Suspense, useCallback, useEffect, useState } from 'react';
import { Button, Modal, Pill, Seg, Switch, Tabs, Toasts } from '../../design-system/components';
import { api, onAuthEvents, setAuth } from '../../shared/api';
import { getMeta, getPosDb, requestPersist, setMeta, wipeDevice } from '../../shared/db';
import { LoginScreen, PairScreen, type PairResult, type StaffOption } from '../../shared/screens';
import { setSoundEnabled, soundEnabled } from '../../shared/sound';
import { getTheme, setTheme, type ThemePref } from '../../shared/theme';
import { ApproveModal } from './Approve';
import { HistoryScreen } from './History';
import { PrintCard, ReadySidebar } from './Kitchen';
import { SellScreen } from './Sell';
import { ShiftScreen } from './Shift';
import { activePreorders, deliveryLabel, refreshOrderLists } from './orders';
import { usePos, type SessionInfo } from './store';
import { flushOutbox, initOutboxCount, loadCatalogFromCache, login, logout, refreshCatalog, refreshShift, startHub, stopHub } from './sync';

interface DeviceMeta {
  token: string;
  store_id: string;
  name: string;
}

type Tab = 'sell' | 'preorders' | 'tables' | 'history' | 'shift';

// Màn ít dùng (~5% đơn) tải sau để giữ JS ban đầu trong ngân sách PERF-04.
const PreordersScreen = lazy(() => import('./Preorders').then((m) => ({ default: m.PreordersScreen })));
const TablesScreen = lazy(() => import('./Tables').then((m) => ({ default: m.TablesScreen })));

export function App() {
  const [boot, setBoot] = useState<'loading' | 'pair' | 'ready'>('loading');
  const storeId = usePos((s) => s.storeId);
  const session = usePos((s) => s.session);
  const catalog = usePos((s) => s.catalog);

  // Khởi động: đọc device token + phiên từ IndexedDB.
  useEffect(() => {
    requestPersist();
    (async () => {
      const dev = await getMeta<DeviceMeta>('pos', 'device');
      if (!dev) return setBoot('pair');
      setAuth({ device: dev.token });
      usePos.setState({ storeId: dev.store_id, deviceToken: dev.token });
      await loadCatalogFromCache();
      await initOutboxCount();
      const s = await getMeta<SessionInfo>('pos', 'session');
      if (s) {
        setAuth({ session: s.token });
        usePos.setState({ session: s });
      }
      setBoot('ready');
    })();
  }, []);

  // LDB-10: thiết bị bị thu hồi → xóa dữ liệu trên máy. Phiên hết hạn → về màn PIN.
  useEffect(() => {
    onAuthEvents({
      revoked: () => {
        void wipeDevice('pos', usePos.getState().storeId).then(() => location.reload());
      },
      sessionExpired: () => {
        void logout();
      },
    });
  }, []);

  // Sau đăng nhập: tải menu, ca, đơn trong bếp; mở realtime.
  useEffect(() => {
    if (!session) return;
    startHub();
    void refreshCatalog().catch(() => undefined);
    void refreshShift().catch(() => undefined);
    void flushOutbox();
    refreshOrderLists();
    api<{
      items: Array<{ id: string; code: string; queue_no: number | null; type: string; source: string | null; app_code: string | null; status: string; created_at: string; lines: Array<{ item_name: string; unit_name: string; qty: number }> }>;
    }>('GET', '/orders').then(
      (r) => {
        const mk = (o: (typeof r.items)[number]) => ({
          order_id: o.id,
          code: o.code,
          queue_no: o.queue_no,
          summary: o.lines.map((l) => `${l.qty}× ${l.item_name} ${l.unit_name}`).join(', '),
          at: Date.parse(o.created_at),
          ...(o.type === 'delivery' ? { label: deliveryLabel(o.source, o.app_code) } : {}),
        });
        // Đơn hẹn có màn riêng (khách lấy = thanh toán), đơn bàn phục vụ tại bàn → không vào danh sách bếp.
        const list = r.items.filter((o) => o.type === 'quick' || o.type === 'delivery');
        usePos.setState({ kitchen: list.filter((o) => o.status === 'paid').map(mk).reverse(), ready: list.filter((o) => o.status === 'ready').map(mk).reverse() });
      },
      () => undefined,
    );
    // LDB-05: làm mới bản chụp mỗi 15 phút.
    const t = setInterval(() => void refreshCatalog().catch(() => undefined), 15 * 60_000);
    const on = () => (usePos.setState({ online: true }), void flushOutbox());
    const off = () => usePos.setState({ online: false });
    window.addEventListener('online', on);
    window.addEventListener('offline', off);
    return () => {
      clearInterval(t);
      window.removeEventListener('online', on);
      window.removeEventListener('offline', off);
      stopHub();
    };
  }, [session]);

  const onPaired = async (r: PairResult) => {
    await setMeta('pos', 'device', { token: r.token, store_id: r.device.store_id, name: r.device.name });
    setAuth({ device: r.token });
    usePos.setState({ storeId: r.device.store_id, deviceToken: r.token });
    getPosDb(r.device.store_id);
    setBoot('ready');
  };

  const loadStaff = useCallback(async (): Promise<StaffOption[]> => {
    try {
      return (await api<{ items: StaffOption[] }>('GET', '/auth/staff')).items;
    } catch {
      // Mất mạng: dùng danh sách NV trong bản sao (LDB-09).
      return (usePos.getState().catalog?.staff ?? []).filter((s) => s.login && s.offline_pin_hash).map((s) => ({ id: s.id, name: s.name, role_id: s.role_id }));
    }
  }, []);

  if (boot === 'loading') return null;
  if (boot === 'pair' || !storeId) return <PairScreen title="Ghép máy bán hàng (POS)" defaultName="Máy quầy" onPaired={onPaired} />;
  if (!session) {
    return (
      <>
        <LoginScreen storeName={catalog?.store.name ?? 'Quán Quay'} loadStaff={loadStaff} login={login} />
        <Toasts />
      </>
    );
  }
  return <Main />;
}

function Main() {
  const [tab, setTab] = useState<Tab>('sell');
  const [settings, setSettings] = useState(false);
  const s = usePos();
  const preorderCount = activePreorders(s.preorders).length;
  const openTables = s.tables?.items.filter((t) => t.order).length ?? 0;
  if (!s.catalog) return <div className="p-8 text-center text-muted">Đang tải menu…</div>;
  // NV quay không thấy POS bán hàng (auth-permissions.md).
  const canSell = s.session!.staff.base === 'owner' || s.session!.permissions['pos.sell'] === true;
  return (
    <div className="min-h-screen">
      {/* Header (ui/pos-screen.md v0.2): logo QQ + tên quán · máy in · ca · "Tên · Đổi người" · ⚙. */}
      <header className="sticky top-0 z-20 flex min-h-[56px] flex-wrap items-center gap-3 border-b border-line bg-surface px-4 py-2">
        <div className="mr-auto flex items-center gap-2.5">
          <span className="flex h-8 w-8 items-center justify-center rounded-btn bg-accent font-display font-bold text-accent-fg">QQ</span>
          <h1 className="m-0 font-display text-[17px] font-bold max-[520px]:hidden">{s.catalog.store.name}</h1>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {!s.online ? <Pill tone="danger">Mất mạng{s.outboxCount ? ` · ${s.outboxCount} chờ gửi` : ''}</Pill> : s.outboxCount ? <Pill tone="low">{s.outboxCount} chờ gửi</Pill> : null}
          {s.outboxFailed ? <Pill tone="danger">{s.outboxFailed} lỗi gửi</Pill> : null}
          {!s.bridgeOnline ? <Pill tone="low">Máy in chưa sẵn sàng</Pill> : null}
          {s.shift ? <Pill tone="stock">{s.shift.name}</Pill> : <Pill tone="low">Chưa mở ca</Pill>}
          {s.session!.offline ? <Pill tone="low">Offline</Pill> : null}
          <Button size="sm" onClick={() => void logout()}>
            {s.session!.staff.name} · Đổi người
          </Button>
          <Button size="sm" variant="ghost" aria-label="Cài đặt" onClick={() => setSettings(true)}>⚙</Button>
        </div>
      </header>
      <main className="p-4">
        {/* Thanh màn hình (segmented, dưới header) — số (n) là badge đếm. */}
        <div className="mb-4 w-fit max-w-full">
          <Tabs
            value={tab}
            onChange={setTab}
            tabs={[
              { value: 'sell', label: 'Bán mới' },
              ...(canSell
                ? [
                    { value: 'preorders' as const, label: 'Đơn hẹn', count: preorderCount },
                    { value: 'tables' as const, label: 'Bàn đang mở', count: openTables },
                  ]
                : []),
              { value: 'history', label: 'Hóa đơn đã thu' },
              { value: 'shift', label: 'Ca của tôi' },
            ]}
          />
        </div>
        {tab === 'sell' ? canSell ? <SellScreen sidebar={<ReadySidebar />} /> : <div className="p-8 text-center text-muted">Vai trò của bạn không bán hàng. Dùng ứng dụng Quản lý → Kho để nhập lò.</div> : null}
        {tab === 'preorders' || tab === 'tables' ? (
          <Suspense fallback={<div className="p-8 text-center text-muted">Đang tải…</div>}>
            {tab === 'preorders' ? <PreordersScreen onGoSell={() => setTab('sell')} /> : <TablesScreen onGoSell={() => setTab('sell')} />}
          </Suspense>
        ) : null}
        {tab === 'history' ? <HistoryScreen /> : null}
        {tab === 'shift' ? <ShiftScreen /> : null}
      </main>
      <PrintCard />
      <ApproveModal />
      <Toasts />
      {settings ? <SettingsModal onClose={() => setSettings(false)} /> : null}
    </div>
  );
}

function SettingsModal({ onClose }: { onClose: () => void }) {
  const [theme, setT] = useState<ThemePref>(getTheme());
  const [sound, setSound] = useState(soundEnabled());
  return (
    <Modal title="Cài đặt máy" onClose={onClose}>
      <div className="flex flex-col gap-4">
        <div>
          <div className="mb-2 text-label font-semibold uppercase text-muted">Giao diện</div>
          <Seg value={theme} onChange={(v) => (setT(v), setTheme(v))} options={[{ value: 'light', label: 'Sáng' }, { value: 'dark', label: 'Tối' }, { value: 'system', label: 'Theo máy' }]} />
        </div>
        <label className={clsx('flex items-center justify-between')}>
          <span>Âm báo</span>
          <Switch checked={sound} label="Âm báo" onChange={(v) => (setSound(v), setSoundEnabled(v))} />
        </label>
      </div>
    </Modal>
  );
}
