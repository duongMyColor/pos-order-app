/**
 * Sổ sách (features/bookkeeping.md) — chỉ Chủ. 3 nhóm tab: Hằng ngày (Kết quả, Sổ thu chi, Sổ quỹ, Công nợ),
 * Cuối tháng (Khóa & xuất sổ), ⚙ Thiết lập (Thuế, Tài sản, Số dư đầu). API EP-53 / EP-54.
 * Giao diện theo prototype `.bk-*` (design-system/13-components-management.md CMP-M-08/11/12/17/18).
 * Kỳ xem (Hôm nay / 7 ngày / …) dùng chung cho mọi tab, mặc định 7 ngày.
 */
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import clsx from 'clsx';
import { lazy, Suspense, useState, type ReactNode } from 'react';
import { formatDateTime, formatVnd, uuidv7 } from '@pos/shared';
import { Button, EmptyState, Field, InfoBox, Input, Modal, Pill, Seg, toast } from '../../../design-system/components';
import { api, errorMessage } from '../../../shared/api';
import { AssetForm, AssetOff, DeleteEntry, EntryForm, PayDebt, TransferForm, UnlockMonth } from '../books/forms';
import { FarmRecon } from '../books/farm';
import { DayGroups, PeriodBar, hhmm, sgn } from '../books/list';
import { Result, type ResultSection } from '../books/result';
import { Opening, Tax } from '../books/setup';
import {
  FUND_LABEL,
  GROUP_SHORT,
  defaultPeriod,
  download,
  moneyInput,
  parseMoney,
  qs,
  sel,
  today,
  useMut,
  vnDate,
  type AppDebt,
  type Asset,
  type Debt,
  type Line,
  type Period,
} from '../books/shared';
import { BkTabs, Big, Card, Det, MoreMenu, ResultBanner, Stat, Stats } from '../books/ui';
import { SideNav } from '../sections/SideNav';
import { Panel } from '../sections/Panel';
import { PhotoButton } from './PhotoField';

const Payroll = lazy(() => import('./Attendance').then((m) => ({ default: m.Payroll })));
const CostCards = lazy(() => import('./Settings').then((m) => ({ default: m.CostCards })));

type TabKey = 'kq' | 'so' | 'quy' | 'no' | 'luong' | 'khoa' | 'chiphi' | 'thue' | 'ts' | 'sodu';
const thLabel = 'px-2 py-2 text-left text-xs font-semibold uppercase tracking-[.04em] text-muted';

// ================================================================ khung
interface Summary {
  profit_after_tax_month: number;
  revenue_month: number;
  cash_on_hand: { cash: number; bank: number; total: number };
  debts: { count: number; total: number };
  app_owes: number;
  fund_check_tonight: { cash: boolean; bank: boolean; done: boolean };
  setup: { opening: boolean; fixed_cost: boolean; tax: boolean; assets: boolean };
}
/** Thiết lập lần đầu: "Chi phí cố định" nhập ở Quản lý › Cài đặt, các mục khác ở ⚙ Thiết lập của Sổ sách. */
const SETUP: Array<{ key: keyof Summary['setup']; label: string; tab: TabKey }> = [
  { key: 'opening', label: 'Số dư đầu quỹ', tab: 'sodu' },
  { key: 'fixed_cost', label: 'Chi phí cố định hằng tháng', tab: 'chiphi' },
  { key: 'tax', label: 'Tỷ lệ thuế', tab: 'thue' },
  { key: 'assets', label: 'Tài sản (lò, tủ, xe…)', tab: 'ts' },
];

/**
 * `onGuide`: mở trang "Hiểu Sổ sách" — nút "Hướng dẫn đọc sổ" chỉ hiện khi nơi gọi truyền vào.
 * `onGoSettings`: mở Quản lý › Cài đặt (mục "Chi phí cố định hằng tháng" của Thiết lập lần đầu).
 */
export default function Books({ onGuide }: { onGuide?: () => void } = {}) {
  const [tab, setTab] = useState<TabKey>('kq');
  const [p, setP] = useState<Period>(defaultPeriod());
  const [hideSetup, setHideSetup] = useState(() => localStorage.getItem('books.setup.hidden') === '1');
  const sum = useQuery({ queryKey: ['books', 'summary'], queryFn: () => api<Summary>('GET', '/reports/books/summary') });
  const s = sum.data;
  const nDone = s ? SETUP.filter((x) => s.setup[x.key]).length : 0;
  const go = (k: TabKey) => (setTab(k), window.scrollTo({ top: 0 }));
  const tile = (k: TabKey, lbl: string, v: ReactNode, sub: ReactNode, opt: { vTone?: 'up' | 'dn'; box?: 'need' | 'ok'; main?: boolean } = {}) => (
    <button
      type="button"
      onClick={() => go(k)}
      className={clsx(
        'flex min-w-0 flex-col items-start gap-0.5 rounded-[12px] border px-3 py-2.5 text-left',
        opt.box === 'need' ? 'border-warn bg-warn-soft' : opt.box === 'ok' ? 'border-accent bg-accent-soft' : 'border-line bg-surface hover:border-accent',
      )}
    >
      <span className="text-[12.5px] font-semibold text-muted">{lbl}</span>
      <b className={clsx('font-display', opt.main ? 'text-xl' : 'text-[18px]', opt.vTone === 'up' && 'text-accent', opt.vTone === 'dn' && 'text-danger')}>{v}</b>
      <small className="text-[12.5px] text-muted">{sub}</small>
    </button>
  );
  const ck = (b: boolean) => (b ? '✓' : '○');
  return (
    <div className="flex flex-col gap-3.5">
      <section className="flex flex-col gap-2 rounded border border-line bg-surface p-4">
        <div className="flex items-center justify-between gap-2.5">
          <h2 className="m-0 font-display text-[22px] font-bold">📒 Sổ sách</h2>
          {onGuide ? <Button size="sm" onClick={onGuide}>Hướng dẫn đọc sổ</Button> : null}
        </div>
        {s ? (
          <div className="mt-1.5 grid grid-cols-5 gap-2 max-[900px]:grid-cols-2 max-[520px]:grid-cols-1">
            {tile('kq', 'Lãi sau thuế tháng này', sgn(s.profit_after_tax_month), `Doanh thu ${formatVnd(s.revenue_month)}`, { vTone: s.profit_after_tax_month < 0 ? 'dn' : 'up', main: true })}
            {tile('quy', 'Tiền đang có', formatVnd(s.cash_on_hand.total), `Két ${formatVnd(s.cash_on_hand.cash)} · NH ${formatVnd(s.cash_on_hand.bank)}`)}
            {tile('no', 'Quán còn nợ', formatVnd(s.debts.total), `${s.debts.count} khoản chưa trả`, { vTone: s.debts.total ? 'dn' : undefined })}
            {tile('no', 'App còn nợ quán', formatVnd(s.app_owes), 'Grab, Shopee')}
            {tile('quy', 'Đối chiếu tối nay', s.fund_check_tonight.done ? '✓ Đã xong' : 'Chưa làm', `${ck(s.fund_check_tonight.cash)} Tiền mặt · ${ck(s.fund_check_tonight.bank)} Ngân hàng`, {
              box: s.fund_check_tonight.done ? 'ok' : 'need',
            })}
          </div>
        ) : sum.error ? (
          <InfoBox tone="danger">{errorMessage(sum.error)}</InfoBox>
        ) : null}
        {s && nDone < SETUP.length && !hideSetup ? (
          <div className="my-1.5 flex flex-wrap items-center gap-1.5 rounded border border-dashed border-warn bg-warn-soft px-2.5 py-2 text-[13.5px]">
            <b>Thiết lập lần đầu: {nDone}/{SETUP.length}</b>
            {SETUP.map((x) => (
              <button
                key={x.key}
                type="button"
                onClick={() => go(x.tab)}
                className={clsx('min-h-[36px] rounded-full border bg-surface px-3 py-1.5 text-[13px]', s.setup[x.key] ? 'border-accent text-accent' : 'border-line')}
              >
                {ck(s.setup[x.key])} {x.label}
              </button>
            ))}
            <button
              type="button"
              className="px-1.5 text-accent underline"
              onClick={() => (localStorage.setItem('books.setup.hidden', '1'), setHideSetup(true), toast('Đã ẩn. Các mục vẫn ở ⚙ Thiết lập'))}
            >
              Ẩn
            </button>
          </div>
        ) : null}
        <BkTabs
          value={tab}
          onChange={go}
          items={[
            { group: 'Hằng ngày' },
            { value: 'kq', label: 'Kết quả' },
            { value: 'so', label: 'Sổ thu chi' },
            { value: 'quy', label: 'Sổ quỹ' },
            { value: 'no', label: 'Công nợ' },
            { value: 'luong', label: 'Bảng lương' },
            { group: 'Cuối tháng' },
            { value: 'khoa', label: 'Khóa & xuất sổ' },
            { group: '⚙ Thiết lập' },
            { value: 'chiphi', label: 'Chi phí' },
            { value: 'thue', label: 'Thuế' },
            { value: 'ts', label: 'Tài sản' },
            { value: 'sodu', label: 'Số dư đầu' },
          ]}
        />
      </section>
      {tab === 'kq' ? <ResultWithNav p={p} setP={setP} goTax={() => go('thue')} /> : null}
      {tab === 'so' ? <Ledger p={p} setP={setP} go={go} /> : null}
      {tab === 'quy' ? <Fund p={p} setP={setP} /> : null}
      {tab === 'no' ? <Debts /> : null}
      {tab === 'luong' ? <Suspense fallback={<EmptyState>Đang tải…</EmptyState>}><Card title="Bảng lương"><Payroll /></Card></Suspense> : null}
      {tab === 'khoa' ? <Locks p={p} setP={setP} /> : null}
      {tab === 'chiphi' ? <Suspense fallback={<EmptyState>Đang tải…</EmptyState>}><CostCards /></Suspense> : null}
      {tab === 'thue' ? <Tax /> : null}
      {tab === 'ts' ? <Assets setupDone={!!s?.setup.assets} /> : null}
      {tab === 'sodu' ? <Opening /> : null}
    </div>
  );
}

const RESULT_SUBS: Array<{ value: ResultSection; label: string }> = [
  { value: 'lailỗ', label: 'Lãi lỗ' },
  { value: 'doanhthu', label: 'Doanh thu' },
  { value: 'chiphi', label: 'Chi phí & NVL' },
  { value: 'ncc', label: 'Nhà cung cấp' },
];

function ResultWithNav({ p, setP, goTax }: { p: Period; setP: (p: Period) => void; goTax: () => void }) {
  const [sub, setSub] = useState<ResultSection>('lailỗ');
  return (
    <SideNav value={sub} onChange={setSub} items={RESULT_SUBS}>
      <Result p={p} setP={setP} goTax={goTax} section={sub} />
    </SideNav>
  );
}

// ================================================================ 2. Sổ thu chi
function Ledger({ p, setP, go }: { p: Period; setP: (p: Period) => void; go: (k: TabKey) => void }) {
  const [group, setGroup] = useState('');
  const [kind, setKind] = useState<'all' | 'auto' | 'manual'>('all');
  const [search, setSearch] = useState('');
  const [form, setForm] = useState<{ mode: 'create' | 'edit' | 'adjust'; line?: Line } | null>(null);
  const [transfer, setTransfer] = useState(false);
  const [del, setDel] = useState<Line | null>(null);
  const [comp, setComp] = useState<Line | null>(null);
  const q = useQuery({
    queryKey: ['books', 'ledger', p, group, kind, search],
    queryFn: () => api<{ totals: { count: number; in: number; out: number; net: number }; items: Line[]; truncated: boolean }>('GET', `/reports/books/ledger?${qs(p)}&kind=${kind}${group ? `&group=${group}` : ''}${search ? `&q=${encodeURIComponent(search)}` : ''}`),
  });
  const items = q.data?.items ?? [];
  const lockedDays = new Set(items.filter((l) => l.locked).map((l) => l.day));
  const actionsOf = (l: Line): ReactNode => {
    if (l.shift_id && !l.deleted) return l.compensated ? <Pill tone="served">NV đã bồi thường</Pill> : <Button size="sm" onClick={() => setComp(l)}>NV bồi thường</Button>;
    if (l.ref_type === 'asset') return <Button size="sm" onClick={() => go('ts')}>Ở Tài sản</Button>;
    if (l.can_adjust) return <Button size="sm" onClick={() => setForm({ mode: 'adjust', line: l })}>Điều chỉnh</Button>;
    if (l.can_edit || l.can_delete)
      return (
        <MoreMenu>
          {l.can_edit ? <Button size="sm" onClick={() => setForm({ mode: 'edit', line: l })}>Sửa</Button> : null}
          {l.can_delete ? <Button size="sm" variant="danger" onClick={() => setDel(l)}>Xóa</Button> : null}
        </MoreMenu>
      );
    return null;
  };
  return (
    <Card
      title="Sổ thu chi"
      why="bk-so"
      actions={
        <>
          <Button variant="primary" onClick={() => setForm({ mode: 'create' })}>+ Thêm khoản</Button>
          <Button onClick={() => setTransfer(true)}>⇄ Chuyển quỹ</Button>
        </>
      }
    >
      <PeriodBar value={p} onChange={setP} />
      <div className="my-1 flex flex-wrap items-center gap-2">
        <div className="min-w-[200px] flex-[1_1_220px]">
          <Input type="search" placeholder="Tìm diễn giải, số chứng từ…" value={search} onChange={(e) => setSearch(e.target.value)} aria-label="Tìm" />
        </div>
        <div className="w-[220px] max-w-full">
          <select className={sel} value={group} onChange={(e) => setGroup(e.target.value)} aria-label="Lọc theo nhóm">
            <option value="">Mọi nhóm</option>
            {Object.entries(GROUP_SHORT).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
          </select>
        </div>
        <Seg value={kind} onChange={setKind} options={[{ value: 'all', label: 'Tất cả' }, { value: 'auto', label: 'Máy ghi' }, { value: 'manual', label: 'Nhập tay' }]} />
      </div>
      {q.data ? (
        <div className="flex flex-wrap gap-4 text-[13.5px]">
          <span>{q.data.totals.count} dòng</span>
          <span>Thu <b className="text-accent">+{formatVnd(q.data.totals.in)}</b></span>
          <span>Chi <b className="text-danger">−{formatVnd(q.data.totals.out)}</b></span>
          <span>Chênh lệch <b className={q.data.totals.net < 0 ? 'text-danger' : ''}>{sgn(q.data.totals.net)}</b></span>
        </div>
      ) : null}
      {q.data?.truncated ? <InfoBox tone="warn">Chỉ hiện 3.000 dòng mới nhất — thu hẹp kỳ để xem đủ.</InfoBox> : null}
      {q.isLoading ? <EmptyState>Đang tải…</EmptyState> : null}
      {q.error ? <InfoBox tone="danger">{errorMessage(q.error)}</InfoBox> : null}
      {q.data ? (
        <DayGroups
          actions
          locked={(d) => lockedDays.has(d)}
          lines={items.map((l) => ({
            id: l.id,
            day: l.day,
            at: l.at,
            direction: l.direction,
            amount: l.amount,
            deleted: l.deleted,
            noFund: l.fund === 'none',
            title: l.description || l.group_label,
            badges: (
              <>
                {l.source === 'manual' ? <Pill tone="new">Nhập tay</Pill> : null}
                {l.source === 'adj' ? <Pill tone="cooking">Điều chỉnh</Pill> : null}
                {l.source === 'transfer' ? <Pill tone="stock">Chuyển quỹ</Pill> : null}
                {l.deleted ? <Pill tone="danger">Đã hủy</Pill> : l.edited ? <Pill tone="low">Đã sửa</Pill> : null}
                {l.period && l.period !== l.day.slice(0, 7) ? <Pill tone="new">chi phí tháng {l.period.slice(5, 7)}/{l.period.slice(0, 4)}</Pill> : null}
              </>
            ),
            sub: [l.bk_ref, GROUP_SHORT[l.group] ?? l.group_label, l.doc, l.fund !== 'none' ? FUND_LABEL[l.fund] ?? l.fund : '', l.staff].filter(Boolean).join(' · '),
            photo: l.photo ? <PhotoButton photoKey={l.photo} title={`Chứng từ: ${l.description}`} /> : null,
            actions: actionsOf(l),
          }))}
        />
      ) : null}
      {form ? <EntryForm {...form} onClose={() => setForm(null)} /> : null}
      {transfer ? <TransferForm onClose={() => setTransfer(false)} /> : null}
      {del ? <DeleteEntry line={del} onClose={() => setDel(null)} /> : null}
      {comp ? <Compensate line={comp} onClose={() => setComp(null)} /> : null}
    </Card>
  );
}

/** "NV bồi thường" cho dòng thiếu quỹ khi chốt ca (shift-cashier.md "Bồi thường"): ghi dòng thu `boithuong` vào quỹ Tiền mặt. */
function Compensate({ line, onClose }: { line: Line; onClose: () => void }) {
  const m = useMut(
    () => {
      const id = uuidv7();
      return api('POST', '/books/entries', { id, day: today(), group: 'boithuong', fund: 'cash', amount: line.amount, description: `NV bồi thường: ${line.description}`, doc: 'Chốt ca', comp_shift: line.shift_id }, { idempotencyKey: id });
    },
    `Đã ghi: NV bồi thường ${formatVnd(line.amount)} vào quỹ tiền mặt`,
    [['books']],
    onClose,
  );
  return (
    <Modal title="NV bồi thường thiếu quỹ" onClose={onClose} footer={<Button variant="primary" block disabled={m.isPending} onClick={() => m.mutate()}>Ghi {formatVnd(line.amount)} vào quỹ tiền mặt</Button>}>
      <div className="flex flex-col gap-2 text-sm">
        <span>{line.description} · {vnDate(line.day)}</span>
        <span className="text-muted">Máy ghi dòng thu "NV bồi thường" hôm nay vào quỹ Tiền mặt, giảm chi phí "Thừa/thiếu quỹ" trong Kết quả.</span>
      </div>
    </Modal>
  );
}

// ================================================================ 3. Sổ quỹ
interface FundResp {
  fund: 'cash' | 'bank';
  opening: number;
  in: number;
  out: number;
  closing: number;
  expected_today: number;
  warnings: Array<{ level: 'warn' | 'info'; message: string }>;
  lines: Array<{ id: string; day: string; at: string; group: string; group_label: string; direction: 'in' | 'out'; amount: number; description: string; staff: string }>;
  checks: Array<{ id: string; day: string; expected: number; actual: number; diff: number; staff: string; at: string }>;
}

function Fund({ p, setP }: { p: Period; setP: (p: Period) => void }) {
  const [fund, setFund] = useState<'cash' | 'bank'>('cash');
  const [actual, setActual] = useState('');
  const [result, setResult] = useState<{ expected: number; actual: number; diff: number } | null>(null);
  const q = useQuery({ queryKey: ['books', 'fund', fund, p], queryFn: () => api<FundResp>('GET', `/reports/books/fund?fund=${fund}&${qs(p)}`) });
  const m = useMut(
    () => {
      const id = uuidv7();
      return api<{ expected: number; actual: number; diff: number }>('POST', '/books/fund-checks', { fund, actual: parseMoney(actual) }, { idempotencyKey: id });
    },
    '',
    [['books']],
    (r) => (setResult(r), setActual('')),
  );
  const d = q.data;
  const fn = fund === 'cash' ? 'tiền mặt' : 'ngân hàng';
  const todayCheck = d?.checks.find((x) => x.day === today());
  const last = result ?? todayCheck ?? null;
  const lastAt = !result && todayCheck ? ` lúc ${hhmm(todayCheck.at)}` : '';
  return (
    <Card
      title="Sổ quỹ"
      why="bk-quy"
      actions={<Seg value={fund} onChange={(v) => (setFund(v), setResult(null))} options={[{ value: 'cash', label: 'Tiền mặt' }, { value: 'bank', label: 'Ngân hàng' }]} />}
    >
      {q.isLoading ? <EmptyState>Đang tải…</EmptyState> : null}
      {q.error ? <InfoBox tone="danger">{errorMessage(q.error)}</InfoBox> : null}
      {d ? (
        <>
          <div className="grid grid-cols-[1.2fr_1fr_auto] items-end gap-2.5 max-[760px]:grid-cols-1">
            <Big label={`Theo sổ, hôm nay ${fund === 'cash' ? 'két + tiền chủ đang cầm' : 'tài khoản ngân hàng'} phải có`} value={formatVnd(d.expected_today)} />
            <label className="flex flex-col gap-1.5">
              <span className="text-label font-semibold uppercase text-muted">{fund === 'cash' ? 'Tiền mặt đếm được' : 'Số dư trên app ngân hàng'}</span>
              <Input inputMode="numeric" placeholder={`VD ${d.expected_today.toLocaleString('vi-VN')}`} value={moneyInput(actual)} onChange={(e) => setActual(e.target.value)} />
            </label>
            <Button variant="primary" className="min-h-[44px]" disabled={!actual || m.isPending} onClick={() => m.mutate()}>Đối chiếu</Button>
          </div>
          {last ? (
            last.diff === 0 ? (
              <ResultBanner tone="ok">✓ Khớp{lastAt} · {formatVnd(last.actual)}</ResultBanner>
            ) : (
              <ResultBanner tone="bad">
                Lệch: {last.diff > 0 ? 'thừa' : 'thiếu'} {formatVnd(Math.abs(last.diff))}{lastAt} (sổ {formatVnd(last.expected)}, thực tế {formatVnd(last.actual)}) — dò lại các dòng hôm nay
              </ResultBanner>
            )
          ) : (
            <ResultBanner tone="none">Hôm nay chưa đối chiếu quỹ {fn}.</ResultBanner>
          )}
          {d.warnings?.map((w, i) => (
            <InfoBox key={i} tone={w.level === 'warn' ? 'warn' : 'info'}>{w.message}</InfoBox>
          ))}
        </>
      ) : null}
      <div className="mt-1.5">
        <PeriodBar value={p} onChange={setP} />
      </div>
      {d ? (
        <>
          <Stats>
            <Stat label="Đầu kỳ" value={formatVnd(d.opening)} />
            <Stat label="Thu trong kỳ" value={`+${formatVnd(d.in)}`} tone="up" />
            <Stat label="Chi trong kỳ" value={`−${formatVnd(d.out)}`} tone="dn" />
            <Stat label="Cuối kỳ theo sổ" value={sgn(d.closing)} tone={d.closing < 0 ? 'dn' : undefined} />
          </Stats>
          {d.checks.length ? (
            <Det summary={`Các lần đối chiếu gần đây (${d.checks.length})`}>
              <div className="overflow-x-auto">
                <table className="w-full min-w-[520px] text-sm">
                  <thead>
                    <tr className="border-b border-line">
                      <th className={thLabel}>Ngày</th>
                      <th className={clsx(thLabel, 'text-right')}>Theo sổ</th>
                      <th className={clsx(thLabel, 'text-right')}>Thực tế</th>
                      <th className={clsx(thLabel, 'text-right')}>Lệch</th>
                      <th className={thLabel}>Người</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-line">
                    {d.checks.map((x) => (
                      <tr key={x.id} className={x.diff ? 'bg-danger-soft' : ''}>
                        <td className="p-2">{vnDate(x.day)} {hhmm(x.at)}</td>
                        <td className="p-2 text-right">{formatVnd(x.expected)}</td>
                        <td className="p-2 text-right">{formatVnd(x.actual)}</td>
                        <td className={clsx('p-2 text-right', x.diff && 'font-semibold text-danger')}>{x.diff ? `${x.diff > 0 ? '+' : '−'}${formatVnd(Math.abs(x.diff))}` : 'Khớp'}</td>
                        <td className="p-2">{x.staff}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </Det>
          ) : null}
          <h4 className="m-0 mt-2 font-display text-[15px] font-bold">Các dòng {fn} trong kỳ</h4>
          <DayGroups
            lines={d.lines.map((l) => ({
              id: l.id,
              day: l.day,
              at: l.at,
              direction: l.direction,
              amount: l.amount,
              title: l.description || l.group_label,
              sub: [GROUP_SHORT[l.group] ?? l.group_label, fund === 'cash' ? 'Tiền mặt' : 'Ngân hàng', l.staff].filter(Boolean).join(' · '),
            }))}
          />
        </>
      ) : null}
    </Card>
  );
}

// ================================================================ 4. Công nợ
interface DebtsResp {
  farm: Debt[];
  ingredients: Debt[];
  aging: Array<{ supplier: string; lt7: number; lt14: number; lt30: number; gt30: number; total: number }>;
  apps: AppDebt[];
  total_owed: number;
  app_owes: number;
  last_app_paid: string | null;
}

function Debts() {
  const q = useQuery({ queryKey: ['books', 'debts'], queryFn: () => api<DebtsResp>('GET', '/reports/books/debts') });
  const [pay, setPay] = useState<Debt | null>(null);
  const [confirmAll, setConfirmAll] = useState<string | null>(null);
  const settleAll = useMut(
    () => {
      const id = uuidv7();
      return api<{ fee: number }>('POST', '/books/app-settle-all', { id, source: confirmAll! }, { idempotencyKey: id });
    },
    'Đã ghi phần còn lại là phí app',
    [['books']],
    () => setConfirmAll(null),
  );
  const d = q.data;
  if (q.isLoading) return <Card><EmptyState>Đang tải…</EmptyState></Card>;
  if (!d) return <Card><EmptyState>{errorMessage(q.error)}</EmptyState></Card>;
  const total = (rows: Debt[]) => rows.reduce((a, r) => a + r.amount, 0);
  const ago = d.last_app_paid ? Math.round((Date.parse(`${today()}T00:00:00Z`) - Date.parse(`${d.last_app_paid}T00:00:00Z`)) / 86_400_000) : null;
  return (
    <div className="flex flex-col gap-3.5">
      <Card title="Công nợ" why="bk-no">
        <Stats>
          <Stat label="Quán còn nợ" value={formatVnd(d.total_owed)} tone={d.total_owed ? 'dn' : undefined} sub={`trại ${formatVnd(total(d.farm))} · nguyên liệu ${formatVnd(total(d.ingredients))}`} />
          <Stat label="App còn nợ quán" value={formatVnd(d.app_owes)} sub={ago == null ? 'Chưa ghi lần app trả nào' : `Lần app trả gần nhất: ${ago ? `${ago} ngày trước` : 'hôm nay'}`} />
        </Stats>
      </Card>
      {d.aging.length > 0 && (
        <Card title="Tuổi nợ theo NCC" why="bk-aging">
          <div className="overflow-x-auto">
            <table className="w-full min-w-[600px] text-[14px]">
              <thead>
                <tr className="border-b border-line">
                  <th className={thLabel}>Nhà cung cấp</th>
                  <th className={clsx(thLabel, 'text-right')}>{'< 7 ngày'}</th>
                  <th className={clsx(thLabel, 'text-right')}>7–14 ngày</th>
                  <th className={clsx(thLabel, 'text-right')}>14–30 ngày</th>
                  <th className={clsx(thLabel, 'text-right')}>{'>30 ngày'}</th>
                  <th className={clsx(thLabel, 'text-right')}>Tổng</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {d.aging.map((a) => (
                  <tr key={a.supplier}>
                    <td className="p-2 font-medium">{a.supplier}</td>
                    <td className="p-2 text-right">{a.lt7 ? <span className="text-green-600">{formatVnd(a.lt7)}</span> : '—'}</td>
                    <td className="p-2 text-right">{a.lt14 ? <span className="text-yellow-600">{formatVnd(a.lt14)}</span> : '—'}</td>
                    <td className="p-2 text-right">{a.lt30 ? <span className="text-orange-600">{formatVnd(a.lt30)}</span> : '—'}</td>
                    <td className="p-2 text-right">{a.gt30 ? <span className="font-semibold text-red-600">{formatVnd(a.gt30)}</span> : '—'}</td>
                    <td className="p-2 text-right font-semibold">{formatVnd(a.total)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      )}
      <FarmRecon />
      <div className="grid grid-cols-12 gap-3.5">
        <Card title="Nợ nguyên liệu, đồ uống" className="col-span-6 max-[900px]:col-span-12">
          {d.ingredients.length ? (
            <div className="flex flex-col">
              {d.ingredients.map((r) => (
                <div key={r.id} className="flex flex-wrap items-center gap-2.5 border-b border-line py-2.5">
                  <span className="flex min-w-0 flex-1 flex-col">
                    <b>{r.supplier}</b>
                    <small className="text-[13px] text-muted">Phiếu nhập · {r.item} · {vnDate(r.day)}</small>
                  </span>
                  <b className="text-danger">{formatVnd(r.amount)}</b>
                  <Button size="sm" variant="primary" onClick={() => setPay(r)}>Trả nợ</Button>
                </div>
              ))}
            </div>
          ) : (
            <div className="rounded border border-dashed border-line p-4 text-center text-muted">Không còn nợ nguyên liệu.</div>
          )}
          <span className="text-sm text-muted">Trả xong máy tự ghi vào Sổ chi và Sổ thu chi.</span>
        </Card>
        <Card title="Ghi tiền app trả về" className="col-span-6 max-[900px]:col-span-12">
          <AppSettleForm apps={d.apps} />
          <span className="text-sm text-muted">"App trừ thêm": phí, khuyến mãi quán chịu ghi trong bảng đối soát. Máy ghi khoản app trả vào quỹ Ngân hàng.</span>
          {d.apps
            .filter((a) => a.outstanding > 0 && a.outstanding * 20 <= a.sales)
            .map((a) => (
              <div key={a.source}>
                <Button size="sm" onClick={() => setConfirmAll(a.source)}>{a.source} đã trả hết kỳ: ghi {formatVnd(a.outstanding)} còn lại là phí app</Button>
              </div>
            ))}
        </Card>
      </div>
      {pay ? <PayDebt debt={pay} onClose={() => setPay(null)} /> : null}
      {confirmAll ? (
        <Modal title={`${confirmAll} đã trả hết kỳ`} onClose={() => setConfirmAll(null)} footer={<Button variant="primary" block disabled={settleAll.isPending} onClick={() => settleAll.mutate()}>Xác nhận</Button>}>
          Chỉ làm khi app đã trả hết kỳ đối soát. Số còn lại ({formatVnd(d.apps.find((x) => x.source === confirmAll)?.outstanding ?? 0)}) sẽ ghi là phí app.
        </Modal>
      ) : null}
    </div>
  );
}

/** "Ghi app đã trả" (prototype bkNo): app vừa chuyển về + mã đối soát + app trừ thêm → POST /books/app-settle. */
function AppSettleForm({ apps }: { apps: AppDebt[] }) {
  const [source, setSource] = useState(apps[0]?.source ?? '');
  const [amount, setAmount] = useState('');
  const [doc, setDoc] = useState('');
  const [extra, setExtra] = useState('');
  const m = useMut(
    () => {
      const id = uuidv7();
      return api('POST', '/books/app-settle', { id, source, amount: parseMoney(amount), doc: doc.trim() || undefined, extra_fee: parseMoney(extra) || undefined }, { idempotencyKey: id });
    },
    'Đã ghi vào quỹ ngân hàng',
    [['books']],
    () => (setAmount(''), setDoc(''), setExtra('')),
  );
  const cur = apps.find((a) => a.source === source);
  return (
    <div className="flex flex-col gap-2">
      {apps.length > 1 ? (
        <div className="flex flex-wrap items-center gap-2">
          <Seg value={source} onChange={setSource} options={apps.map((a) => ({ value: a.source, label: a.source }))} />
          {cur ? <span className="text-sm text-muted">còn nợ {formatVnd(Math.max(0, cur.outstanding))}</span> : null}
        </div>
      ) : null}
      <div className="grid grid-cols-[repeat(3,minmax(0,1fr))_auto] items-end gap-2.5 max-[760px]:grid-cols-1">
        <Field label="App vừa chuyển về">
          <Input inputMode="numeric" placeholder="VD 3.500.000" value={moneyInput(amount)} onChange={(e) => setAmount(e.target.value)} />
        </Field>
        <Field label="Mã đối soát">
          <Input value={doc} maxLength={100} placeholder="VD: GRAB-W49" onChange={(e) => setDoc(e.target.value)} />
        </Field>
        <Field label="App trừ thêm">
          <Input inputMode="numeric" placeholder="nếu có" value={moneyInput(extra)} onChange={(e) => setExtra(e.target.value)} />
        </Field>
        <Button variant="primary" className="min-h-[44px]" disabled={!source || (!parseMoney(amount) && !parseMoney(extra)) || m.isPending} onClick={() => m.mutate()}>Ghi app đã trả</Button>
      </div>
    </div>
  );
}

// ================================================================ 7. Khóa & xuất sổ
interface LocksResp {
  months: string[];
  day_locks: { count: number; last: string | null };
  locked_until: string | null;
  locks: Array<{ id: string; kind: 'day' | 'month'; period: string; snapshot: { revenue: number; gross: number; profit_after_tax: number }; locked_by: string; locked_at: string; unlocked_by: string | null; unlocked_at: string | null; unlock_reason: string | null }>;
  export: { ytd_revenue: number; threshold: number; suggested_forms: string[] };
}
/** Mẫu xuất (prototype bkKhoa): nhãn nút "Nên dùng" và "Mẫu khác". */
const FORM_REC: Record<string, string> = { S1a: 'Sổ doanh thu bán hàng (mẫu S1a-HKD)', S2b: 'Sổ doanh thu bán hàng (mẫu S2b-HKD)', S2c: 'Sổ chi tiết doanh thu, chi phí (mẫu S2c-HKD)', purchase_list: 'Bảng kê hàng hóa mua vào', asset_book: 'Sổ theo dõi tài sản cố định' };
const FORMS: Array<{ value: string; label: string }> = [
  { value: 'S1a', label: 'Sổ doanh thu (S1a-HKD, hộ đến 1 tỷ/năm)' },
  { value: 'S2b', label: 'Sổ doanh thu (S2b-HKD)' },
  { value: 'S2c', label: 'Sổ chi tiết doanh thu, chi phí (S2c-HKD)' },
  { value: 'purchase_list', label: 'Bảng kê hàng hóa mua vào (theo NCC)' },
  { value: 'asset_book', label: 'Sổ theo dõi tài sản cố định (TT 45/2013)' },
  { value: 'ledger', label: 'Sổ thu chi chi tiết' },
  { value: 'pl', label: 'Kết quả kinh doanh' },
];
const ymVN = (m: string) => `${m.slice(5, 7)}/${m.slice(0, 4)}`;

function Locks({ p, setP }: { p: Period; setP: (p: Period) => void }) {
  const [unlock, setUnlock] = useState<string | null>(null);
  const lk = useQuery({ queryKey: ['books', 'locks'], queryFn: () => api<LocksResp>('GET', '/reports/books/locks') });
  const qc = useQueryClient();
  const lockMonth = useMutation({
    mutationFn: (month: string) => api('POST', '/books/lock', { kind: 'month', month }, { idempotencyKey: uuidv7() }),
    onSuccess: (_r, month) => (toast(`Đã khóa sổ tháng ${ymVN(month)}: số liệu tháng này được giữ nguyên`), void qc.invalidateQueries({ queryKey: ['books'] })),
    onError: (e) => toast(errorMessage(e), 'danger'),
  });
  const [busy, setBusy] = useState(false);
  const doExport = async (form: string) => {
    setBusy(true);
    try {
      await download(`/reports/books/export?form=${form}&${qs(p)}`);
    } catch (e) {
      toast(e instanceof Error ? e.message : 'Không xuất được', 'danger');
    } finally {
      setBusy(false);
    }
  };
  const d = lk.data;
  const curMonth = today().slice(0, 7);
  const ex = d?.export;
  const rec = ex?.suggested_forms ?? [];
  const other = FORMS.filter((f) => !rec.includes(f.value));
  return (
    <div className="grid grid-cols-12 gap-3.5">
      <Card title="Khóa sổ" why="bk-khoa" className="col-span-6 max-[900px]:col-span-12">
        {lk.isLoading ? <EmptyState>Đang tải…</EmptyState> : null}
        {lk.error ? <InfoBox tone="danger">{errorMessage(lk.error)}</InfoBox> : null}
        {d ? (
          <>
            <div className="flex flex-col">
              {d.months.map((m) => {
                const active = d.locks.find((x) => x.kind === 'month' && x.period === m && !x.unlocked_at);
                const lastUnlock = !active ? d.locks.find((x) => x.kind === 'month' && x.period === m && x.unlocked_at) : undefined;
                const cur = m >= curMonth;
                return (
                  <div key={m} className="flex flex-wrap items-center gap-2.5 border-b border-line py-2.5">
                    <span className="flex min-w-0 flex-1 flex-col">
                      <b>Tháng {ymVN(m)}</b>
                      <small className="text-[13px] text-muted">
                        {active ? `🔒 Đã khóa · lãi sau thuế ${sgn(active.snapshot.profit_after_tax)}` : cur ? 'Đang mở (tháng chưa hết)' : 'Chưa khóa'}
                      </small>
                      {active ? <small className="text-xs text-muted">Khóa: {active.locked_by} {formatDateTime(Date.parse(active.locked_at))}</small> : null}
                      {lastUnlock ? <small className="text-xs text-muted">Đã mở khóa: {lastUnlock.unlocked_by} {formatDateTime(Date.parse(lastUnlock.unlocked_at!))} — {lastUnlock.unlock_reason}</small> : null}
                    </span>
                    {active ? (
                      <Button size="sm" onClick={() => setUnlock(m)}>Mở khóa…</Button>
                    ) : cur ? null : (
                      <Button size="sm" variant="primary" disabled={lockMonth.isPending} onClick={() => lockMonth.mutate(m)}>Khóa sổ tháng</Button>
                    )}
                  </div>
                );
              })}
            </div>
            <p className="m-0 text-sm text-muted">
              {d.day_locks.count ? `Ngày tự khóa khi bấm Chốt ngày: đã khóa ${d.day_locks.count} ngày, gần nhất ${d.day_locks.last ? vnDate(d.day_locks.last) : '—'}.` : 'Chưa có ngày nào khóa.'} Khóa tháng thì lãi lỗ tháng đó được giữ nguyên.
            </p>
          </>
        ) : null}
      </Card>
      <Card title="Xuất sổ cho kế toán" why="bk-xuat" className="col-span-6 max-[900px]:col-span-12">
        <PeriodBar value={p} onChange={setP} />
        {ex ? (
          <div className="my-2 flex flex-col gap-2 rounded border border-accent bg-accent-soft p-2.5">
            <span className="text-label font-semibold uppercase text-accent">
              Nên dùng (doanh thu năm {ex.ytd_revenue > ex.threshold ? 'đã trên' : 'dưới'} {formatVnd(ex.threshold)})
            </span>
            {rec.map((f) => (
              <Button key={f} variant="primary" disabled={busy} onClick={() => void doExport(f)}>⬇ {FORM_REC[f] ?? f}</Button>
            ))}
          </div>
        ) : null}
        <Det summary="Mẫu khác">
          <div className="flex flex-col gap-1.5">
            {other.map((f) => (
              <Button key={f.value} className="justify-start text-left" disabled={busy} onClick={() => void doExport(f.value)}>⬇ {f.label}</Button>
            ))}
          </div>
        </Det>
        <p className="m-0 text-sm text-muted">File CSV mở bằng Excel. Mẫu theo Thông tư 152/2025/TT-BTC; nên xác nhận với kế toán.</p>
      </Card>
      {unlock ? <UnlockMonth month={unlock} onClose={() => setUnlock(null)} /> : null}
    </div>
  );
}

// ================================================================ 6. Tài sản
const ASSET_STATUS: Record<Asset['status'], string> = { depreciating: 'Đang khấu hao', done: 'Đã hết', inactive: 'Ngưng dùng', not_started: 'Chưa bắt đầu' };

function Assets({ setupDone }: { setupDone: boolean }) {
  const q = useQuery({ queryKey: ['books', 'assets'], queryFn: () => api<{ items: Asset[]; monthly_total: number }>('GET', '/reports/books/assets') });
  const [add, setAdd] = useState(false);
  const [off, setOff] = useState<Asset | null>(null);
  const [dispose, setDispose] = useState<Asset | null>(null);
  const ok = useMut(() => api('POST', '/books/setup/assets-ok', {}), 'Đã xác nhận danh sách tài sản', [['books']]);
  const items = q.data?.items ?? [];
  return (
    <Card
      title="Tài sản, dụng cụ"
      why="bk-ts"
      actions={
        <>
          {!setupDone ? <Button disabled={ok.isPending} onClick={() => ok.mutate()}>✓ Danh sách đã đủ</Button> : null}
          <Button variant="primary" onClick={() => setAdd(true)}>+ Thêm tài sản</Button>
        </>
      }
    >
      {q.isLoading ? <EmptyState>Đang tải…</EmptyState> : null}
      {q.error ? <InfoBox tone="danger">{errorMessage(q.error)}</InfoBox> : null}
      {q.data ? (
        <>
          <Stats>
            <Stat label="Khấu hao tháng này" value={formatVnd(q.data.monthly_total)} sub="trừ vào lãi mỗi tháng" />
            <Stat label="Tổng giá mua" value={formatVnd(items.reduce((a, x) => a + x.price, 0))} sub={`${items.length} tài sản`} />
          </Stats>
          <div className="overflow-x-auto">
            <table className="w-full min-w-[820px] text-[15px]">
              <thead>
                <tr className="border-b border-line">
                  {['Tài sản', 'Ngày mua', 'Giá mua', 'Dùng trong', 'Khấu hao/tháng', 'Đã khấu hao', 'Còn lại', '', ''].map((h, i) => (
                    <th key={i} className={thLabel}>{h}</th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {items.map((a) => (
                  <tr key={a.id}>
                    <td className="p-2" title={a.paid_with === 'existing' ? 'Đã có từ trước' : a.paid_with === 'bank' ? 'Trả ngân hàng' : 'Trả tiền mặt'}>{a.name}</td>
                    <td className="p-2">{vnDate(a.bought_on)}</td>
                    <td className="p-2">{formatVnd(a.price)}</td>
                    <td className="p-2">{a.months} tháng</td>
                    <td className="p-2">{formatVnd(a.monthly)}</td>
                    <td className="p-2">{formatVnd(a.price - a.remaining_value)}</td>
                    <td className="p-2">{formatVnd(a.remaining_value)}</td>
                    <td className="p-2"><Pill tone={a.status === 'depreciating' ? 'new' : 'served'}>{ASSET_STATUS[a.status]}</Pill></td>
                    <td className="p-2">
                      {a.active ? (
                        <MoreMenu>
                          <Button size="sm" onClick={() => setDispose(a)}>Thanh lý</Button>
                          <Button size="sm" variant="danger" onClick={() => setOff(a)}>Ngưng dùng</Button>
                        </MoreMenu>
                      ) : null}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            {!items.length ? <EmptyState>Chưa có tài sản nào (lò quay, tủ đông, tủ kính…)</EmptyState> : null}
          </div>
        </>
      ) : null}
      {add ? <AssetForm onClose={() => setAdd(false)} /> : null}
      {off ? <AssetOff asset={off} onClose={() => setOff(null)} /> : null}
      {dispose ? <DisposeAsset asset={dispose} onClose={() => setDispose(null)} /> : null}
    </Card>
  );
}

function DisposeAsset({ asset, onClose }: { asset: Asset; onClose: () => void }) {
  const [reason, setReason] = useState('');
  const [salePrice, setSalePrice] = useState('');
  const [paidWith, setPaidWith] = useState<'cash' | 'bank'>('cash');
  const sale = parseMoney(salePrice);
  const gainLoss = sale - asset.remaining_value;
  const m = useMut(
    () => api('POST', `/books/assets/${asset.id}/dispose`, { reason: reason.trim(), sale_price: sale, paid_with: paidWith }),
    `Đã thanh lý ${asset.name}`,
    [['books']],
    onClose,
  );
  return (
    <Modal title={`Thanh lý · ${asset.name}`} onClose={onClose} footer={<Button variant="primary" block disabled={!reason.trim() || m.isPending} onClick={() => m.mutate()}>Xác nhận thanh lý</Button>}>
      <div className="flex flex-col gap-3">
        <div className="rounded border border-line bg-surface-alt p-2.5 text-sm">
          <div>Giá mua: {formatVnd(asset.price)} · Đã khấu hao: {formatVnd(asset.price - asset.remaining_value)}</div>
          <div>Giá trị còn lại: <b>{formatVnd(asset.remaining_value)}</b></div>
        </div>
        <Field label="Lý do thanh lý">
          <Input value={reason} maxLength={200} onChange={(e) => setReason(e.target.value)} placeholder="VD: Hỏng không sửa được" />
        </Field>
        <Field label="Giá bán thanh lý (₫)" hint="Bỏ trống hoặc 0 = vứt bỏ">
          <Input inputMode="numeric" value={moneyInput(salePrice)} onChange={(e) => setSalePrice(e.target.value)} placeholder="0" />
        </Field>
        {sale > 0 ? (
          <Field label="Nhận tiền bằng">
            <Seg value={paidWith} onChange={setPaidWith} options={[{ value: 'cash', label: 'Tiền mặt' }, { value: 'bank', label: 'Ngân hàng' }]} />
          </Field>
        ) : null}
        <div className="text-sm text-muted">
          {gainLoss > 0 ? `Lãi thanh lý: +${formatVnd(gainLoss)}` : gainLoss < 0 ? `Lỗ thanh lý: −${formatVnd(Math.abs(gainLoss))}` : 'Không lãi/lỗ'}
          {' — máy tự ghi vào Sổ thu chi.'}
        </div>
      </div>
    </Modal>
  );
}
