/** Màn ghép thiết bị (SEC-01) và đăng nhập PIN (SEC-02, CMP-P-14) — dùng chung POS / Quản lý. */
import { useEffect, useState } from 'react';
import { Button, Field, Input, PinPad } from '../design-system/components';
import { api, errorMessage } from './api';

export interface PairResult {
  device: { id: string; kind: string; name: string; store_id: string };
  token: string;
}

export function PairScreen({ title, defaultName, onPaired }: { title: string; defaultName: string; onPaired: (r: PairResult) => void }) {
  const [code, setCode] = useState('');
  const [name, setName] = useState(defaultName);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const submit = async () => {
    setBusy(true);
    setError(null);
    try {
      onPaired(await api<PairResult>('POST', '/auth/pair', { code, name }));
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="flex min-h-screen items-center justify-center p-4">
      <form
        className="flex w-full max-w-[420px] flex-col gap-4 rounded-lg border border-line bg-surface p-6 shadow"
        onSubmit={(e) => {
          e.preventDefault();
          if (code.length === 6) void submit();
        }}
      >
        <div className="flex items-center gap-3">
          <span className="flex h-8 w-8 items-center justify-center rounded-btn bg-accent font-display font-bold text-accent-fg">Q</span>
          <h1 className="m-0 text-lg font-bold">{title}</h1>
        </div>
        <p className="m-0 text-muted">Máy này chưa ghép với quán. Chủ/Quản lý vào <b>Quản lý → Thiết bị → Thêm thiết bị</b> để lấy mã ghép 6 số (hết hạn sau 10 phút).</p>
        <Field label="Mã ghép">
          <Input inputMode="numeric" autoComplete="one-time-code" maxLength={6} value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))} className="text-center font-display text-2xl tracking-[.3em]" autoFocus />
        </Field>
        <Field label="Tên máy">
          <Input value={name} maxLength={60} onChange={(e) => setName(e.target.value)} />
        </Field>
        {error ? <div className="text-sm font-semibold text-danger">{error}</div> : null}
        <Button type="submit" variant="primary" size="lg" disabled={busy || code.length !== 6 || !name.trim()}>
          {busy ? 'Đang ghép…' : 'Ghép thiết bị'}
        </Button>
      </form>
    </div>
  );
}

export interface StaffOption {
  id: string;
  name: string;
  role_id: string;
  locked?: boolean;
}

const ROLE_LABEL: Record<string, string> = { owner: 'Chủ', manager: 'Quản lý', staff: 'NV order', roast: 'NV quay', chop: 'NV chặt' };

export function LoginScreen({
  storeName,
  loadStaff,
  login,
  footer,
}: {
  storeName: string;
  loadStaff: () => Promise<StaffOption[]>;
  login: (staffId: string, pin: string) => Promise<void>;
  footer?: React.ReactNode;
}) {
  const [staff, setStaff] = useState<StaffOption[]>([]);
  const [picked, setPicked] = useState<StaffOption | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);

  useEffect(() => {
    loadStaff().then(setStaff, (e) => setLoadError(errorMessage(e)));
  }, [loadStaff]);

  const submit = async (pin: string) => {
    if (!picked) return;
    setBusy(true);
    setError(null);
    try {
      await login(picked.id, pin);
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="flex min-h-screen items-center justify-center p-4">
      <div className="flex w-full max-w-[580px] flex-col gap-5 rounded-lg border border-line bg-surface p-6 shadow">
        <div className="flex items-center gap-3">
          <span className="flex h-8 w-8 items-center justify-center rounded-btn bg-accent font-display font-bold text-accent-fg">Q</span>
          <h1 className="m-0 text-lg font-bold">{storeName}</h1>
        </div>
        {loadError ? <div className="text-danger">{loadError}</div> : null}
        {!picked ? (
          <>
            <div className="text-label font-semibold uppercase text-muted">Chọn người đăng nhập</div>
            <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3">
              {staff.map((s) => (
                <button key={s.id} type="button" disabled={s.locked} onClick={() => setPicked(s)} className="flex min-h-[64px] flex-col items-start justify-center rounded border border-line bg-surface px-3 py-2 text-left hover:bg-surface-2 disabled:opacity-50">
                  <span className="font-semibold">{s.name}</span>
                  <span className="text-xs text-muted">{ROLE_LABEL[s.role_id] ?? s.role_id}</span>
                </button>
              ))}
            </div>
          </>
        ) : (
          <>
            <div className="flex items-center justify-between">
              <div>
                <div className="text-label font-semibold uppercase text-muted">Nhập PIN 5 số</div>
                <div className="text-md font-semibold">{picked.name}</div>
              </div>
              <Button variant="ghost" onClick={() => (setPicked(null), setError(null))}>Đổi người</Button>
            </div>
            <PinPad onSubmit={submit} busy={busy} error={error} />
          </>
        )}
        {footer}
      </div>
    </div>
  );
}

/** Quản lý (SEC-04): chỉ nhập PIN 5 số — không ghép thiết bị, không chọn tên. */
export function PinOnlyLoginScreen({ storeName, title, login }: { storeName: string; title: string; login: (pin: string) => Promise<void> }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const submit = async (pin: string) => {
    setBusy(true);
    setError(null);
    try {
      await login(pin);
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="flex min-h-screen items-center justify-center p-4">
      <div className="flex w-full max-w-[420px] flex-col gap-5 rounded-lg border border-line bg-surface p-6 shadow">
        <div className="flex items-center gap-3">
          <span className="flex h-8 w-8 items-center justify-center rounded-btn bg-accent font-display font-bold text-accent-fg">Q</span>
          <div>
            <h1 className="m-0 text-lg font-bold">{storeName}</h1>
            <div className="text-xs text-muted">{title}</div>
          </div>
        </div>
        <div className="text-label font-semibold uppercase text-muted">Nhập PIN 5 số (Chủ / Quản lý)</div>
        <PinPad onSubmit={submit} busy={busy} error={error} />
      </div>
    </div>
  );
}
