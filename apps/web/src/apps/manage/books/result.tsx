/**
 * Tab "Kết quả" của Sổ sách (features/bookkeeping.md mục 1) — bảng lãi lỗ, giá vốn tách thành phần,
 * hộp "Chi tiết ›" (Lãi gộp, Giá vốn, các nhóm bút toán), Điểm hòa vốn, theo kênh, kiểm tra chéo giá vốn,
 * lãi gộp theo món, theo ngày. API EP-53 `GET /reports/books/pl`, `/ledger`, `/opening`.
 */
import { useQuery } from '@tanstack/react-query';
import clsx from 'clsx';
import { useState, type ReactNode } from 'react';
import { formatPermille, formatVnd } from '@pos/shared';
import { EmptyState, InfoBox, Modal } from '../../../design-system/components';
import { api, errorMessage } from '../../../shared/api';
import { FUND_LABEL, GROUP_LABEL, GROUP_SHORT, pct0, qs, rangeOf, vnDate, type Line, type Period } from './shared';
import { Big, Card, Det, KV, ResultBanner, dowVN } from './ui';
import { DayGroups, PeriodBar, sgn } from './list';

interface PLRow {
  key: string;
  label: string;
  value: number;
  prev: number;
  pct: number | null;
  kind: 'line' | 'total' | 'minus';
  note?: string;
}
export interface PLResp {
  period: { from: string; to: string };
  prev_period: { from: string; to: string };
  rows: PLRow[];
  pl: { days: number; revenue: number; net_revenue: number; app_fee: number; other_income: number; adj_in: number; cogs: number; gross: number; opex: { vanhanh: number; depreciation: number }; opex_total: number };
  breakeven: { per_day: number; ducks: number | null; gross_ratio: number } | null;
  channels: Record<string, { orders: number; revenue: number }>;
  cogs_breakdown: {
    meat: Array<{ product_id: string; name: string; amount: number }>;
    ingredients: Array<{ key: string; name: string; amount: number }>;
    waste: { discard: number; meal: number; shrink: number };
    side_cost: number;
  };
  tax_rate: number;
  cost_check: { by_purchase: number; by_sales: number; diff_permille: number | null; status: 'ok' | 'warn' | 'bad' | 'na'; note: string };
  items: Array<{ item_id: string; name: string; qty: number; revenue: number; cost: number | null; gross: number | null; margin: number | null; share: number | null }>;
  days: Array<{ day: string; revenue: number; orders: number; cash: number; qr: number; app: number; cogs: number; gross: number; shrink_g: number | null; shrink_pct: number | null; raw_missing: number; locked: boolean }>;
}
interface OpeningResp {
  fixed_cost: { rent: number; salary: number; util: number; other: number };
}

/** Kênh bán (prototype bkCh). */
const CHANNEL_LABEL: Record<string, string> = { counter: 'Tại quầy (mang về)', dine_in: 'Ăn tại chỗ', table: 'Ngồi bàn', delivery: 'Giao hàng', preorder: 'Đặt trước' };
/** Số thứ tự nhóm lớn trong bảng lãi lỗ. */
const PL_NUM: Record<string, string> = { revenue: '1', net_revenue: '2', gross: '3', profit_before_tax: '4', profit_after_tax: '5' };
/** Dòng → hộp "Chi tiết ›": nhóm bút toán trong Sổ thu chi, hoặc hộp giải thích Giá vốn / Lãi gộp. */
const PL_DRILL: Record<string, string> = {
  revenue: 'ban', app_fee: 'phiapp', other_income: 'thukhac', adj_in: 'dieuchinh', cogs: 'giavon', gross: 'laigop', vanhanh: 'vanhanh', luong: 'luong',
  matbang: 'matbang', diennuoc: 'diennuoc', khac: 'khac', fund_diff: 'chenhquy', adj_out: 'dieuchinh',
};
const PL_LABEL: Record<string, string> = { adj_in: 'Điều chỉnh tăng', adj_out: 'Điều chỉnh giảm' };
const PL_OPEX = ['vanhanh', 'luong', 'matbang', 'diennuoc', 'khac', 'depreciation', 'fund_diff', 'adj_out'];
/** Dòng phụ chỉ hiện khi kỳ này khác 0. */
const PL_OPTIONAL = ['other_income', 'adj_in', 'fund_diff', 'adj_out'];
const FIXED_GROUPS = ['luong', 'matbang', 'diennuoc', 'khac'];
const MAX_ING_ROWS = 8;

/** Dòng con của Giá vốn (prototype bkCogsRows): thịt đã bán theo món thịt, nguyên liệu, thịt hao. Chỉ dòng khác 0. */
function cogsRows(b: PLResp['cogs_breakdown']): Array<[string, number]> {
  const ing = b.ingredients.slice(0, MAX_ING_ROWS).map((x): [string, number] => [x.name, x.amount]);
  const rest = b.ingredients.slice(MAX_ING_ROWS).reduce((a, x) => a + x.amount, 0);
  return [
    ...b.meat.map((x): [string, number] => [`${x.name} đã bán`, x.amount]),
    ...ing,
    ...(rest ? [['Nguyên liệu khác', rest] as [string, number]] : []),
    ['Phụ liệu kèm món', b.side_cost],
    ['Thịt bỏ đi', b.waste.discard],
    ['Nhân viên ăn ca', b.waste.meal],
    ['Hao hụt khi chốt kho', b.waste.shrink],
  ].filter(([, v]) => v) as Array<[string, number]>;
}

function Cmp({ v }: { v: number | null }) {
  if (v == null) return <small />;
  return (
    <small className={clsx('text-right text-[11.5px] font-semibold', v >= 0 ? 'text-accent' : 'text-danger')}>
      {v >= 0 ? '▲' : '▼'} {pct0(Math.abs(v))}
    </small>
  );
}

/** Dòng bảng lãi lỗ (`.bk-r`). */
function Row({ label, value, cls, onDrill, note, cmp, valueTone }: { label: ReactNode; value: number; cls?: 'b' | 'big' | 'sub' | 'sub2' | 'gvh'; onDrill?: () => void; note?: string; cmp?: ReactNode; valueTone?: boolean }) {
  const bold = cls === 'b' || cls === 'big';
  const content = (
    <>
      <span className={clsx('flex min-w-0 flex-wrap items-center gap-x-1.5', cls === 'sub2' && 'text-muted')}>
        {label}
        {onDrill ? <i className="text-xs not-italic font-normal text-accent opacity-85">Chi tiết ›</i> : null}
        {note ? <em className="ml-1.5 rounded-full bg-surface-2 px-[7px] py-px text-[11.5px] not-italic font-normal text-muted">{note}</em> : null}
      </span>
      <b className={clsx('whitespace-nowrap text-right', valueTone && (value >= 0 ? 'text-accent' : 'text-danger'))}>{sgn(value)}</b>
      {cmp ?? <small />}
    </>
  );
  const c = clsx(
    'grid grid-cols-[1fr_auto_64px] items-center gap-2.5 border-b border-line px-2 py-[7px] text-left max-[640px]:grid-cols-[1fr_auto]',
    bold && 'bg-surface-2 font-bold',
    cls === 'big' && 'text-[17px]',
    (cls === 'sub' || cls === 'gvh') && 'pl-[22px]',
    cls === 'sub2' && 'pl-[38px] text-[13.5px]',
    onDrill && 'cursor-pointer hover:bg-accent-soft',
  );
  return onDrill ? (
    <button type="button" className={c} title="Xem chi tiết" aria-haspopup="dialog" onClick={onDrill}>
      {content}
    </button>
  ) : (
    <div className={c}>{content}</div>
  );
}

function H4({ children }: { children: ReactNode }) {
  return <h4 className="mb-1.5 mt-3.5 font-display text-sm font-bold">{children}</h4>;
}

/** Dòng 2 cột (`.bk-ln2`): ngày + doanh thu · số tiền · %. */
function Ln2({ day, revenue, value, neg }: { day: string; revenue: number; value: number; neg?: boolean }) {
  return (
    <div className="flex items-center gap-2.5 border-b border-line py-2.5">
      <span className="flex flex-1 flex-col">
        <b>{dowVN(day)}, {vnDate(day).slice(0, 5)}</b>
        <small className="text-[12.5px] text-muted">Doanh thu {formatVnd(revenue)}</small>
      </span>
      <b className={neg ? 'text-danger' : value >= 0 ? 'text-accent' : 'text-danger'}>{neg ? `−${formatVnd(value)}` : sgn(value)}</b>
      <span className="w-10 text-right text-sm text-muted">{revenue ? pct0(Math.round((value * 1000) / revenue)) : ''}</span>
    </div>
  );
}

export type ResultSection = 'lailỗ' | 'doanhthu' | 'chiphi' | 'ncc';

export function Result({ p, setP, goTax, section }: { p: Period; setP: (p: Period) => void; goTax: () => void; section?: ResultSection }) {
  const [modal, setModal] = useState<{ g: string; label: string } | null>(null);
  const [openCp, setOpenCp] = useState(false);
  const q = useQuery({ queryKey: ['books', 'pl', p], queryFn: () => api<PLResp>('GET', `/reports/books/pl?${qs(p)}`) });
  const d = q.data;
  const r = (k: string) => d?.rows.find((x) => x.key === k);
  const line = (k: string, cls: 'b' | 'big' | 'sub' | 'gvh' = 'sub') => {
    const x = r(k);
    if (!x) return null;
    if (PL_OPTIONAL.includes(k) && !x.value) return null;
    const g = PL_DRILL[k];
    const total = x.kind === 'total' || k === 'revenue';
    const label = `${PL_NUM[k] ? `${PL_NUM[k]}. ` : ''}${PL_LABEL[k] ?? x.label}`;
    return (
      <Row
        key={k}
        label={label}
        value={x.kind === 'minus' ? -x.value : x.value}
        cls={total ? (k === 'profit_after_tax' ? 'big' : 'b') : cls}
        note={x.note}
        valueTone={k === 'profit_before_tax' || k === 'profit_after_tax'}
        cmp={total ? <Cmp v={x.pct} /> : undefined}
        onDrill={g ? () => setModal({ g, label: x.label }) : undefined}
      />
    );
  };
  const r0 = rangeOf(p);
  const showAll = !section;
  const showLaiLo = showAll || section === 'lailỗ';
  const showDT = showAll || section === 'doanhthu';
  const showCP = showAll || section === 'chiphi';
  const showNCC = showAll || section === 'ncc';
  return (
    <div className="flex flex-col gap-3.5">
      {!showLaiLo ? (
        <>
          <PeriodBar value={p} onChange={setP} />
          {q.isLoading ? <EmptyState>Đang tải…</EmptyState> : null}
          {q.error ? <EmptyState>{errorMessage(q.error)}</EmptyState> : null}
        </>
      ) : null}
      {showLaiLo ? (
      <div className="grid grid-cols-12 gap-3.5">
        <Card title="Kết quả kinh doanh" why="bk-kq" className="col-span-8 max-[900px]:col-span-12">
          <PeriodBar value={p} onChange={setP} />
          {q.isLoading ? <EmptyState>Đang tải…</EmptyState> : null}
          {q.error ? <EmptyState>{errorMessage(q.error)}</EmptyState> : null}
          {d ? (
            <>
              <div className="my-2 flex flex-col">
                <div className="grid grid-cols-[1fr_auto_64px] items-center gap-2.5 border-b-2 border-line px-2 py-[7px] text-xs uppercase tracking-[.04em] text-muted max-[640px]:grid-cols-[1fr_auto]">
                  <span>{d.pl.days} ngày</span>
                  <b>Số tiền</b>
                  <small className="text-right max-[640px]:hidden" title={`So với ${vnDate(d.prev_period.from)} – ${vnDate(d.prev_period.to)}`}>So kỳ trước</small>
                </div>
                {line('revenue')}
                {line('app_fee')}
                {line('other_income')}
                {line('adj_in')}
                {line('net_revenue')}
                {line('cogs', 'gvh')}
                {cogsRows(d.cogs_breakdown).map(([n, v]) => <Row key={n} label={n} value={-v} cls="sub2" />)}
                {line('gross')}
                <button
                  type="button"
                  aria-expanded={openCp}
                  onClick={() => setOpenCp(!openCp)}
                  className="grid grid-cols-[1fr_auto_64px] items-center gap-2.5 border-b border-line px-2 py-[7px] text-left font-semibold hover:bg-surface-2 max-[640px]:grid-cols-[1fr_auto]"
                >
                  <span>
                    {openCp ? '▾' : '▸'} Chi phí hoạt động <i className="ml-1 text-xs not-italic font-normal text-accent opacity-85">{openCp ? 'Thu gọn' : 'Mở ra'}</i>
                  </span>
                  <b className="whitespace-nowrap">{d.pl.opex_total < 0 ? '+' : '−'}{formatVnd(Math.abs(d.pl.opex_total))}</b>
                  <small />
                </button>
                {openCp ? PL_OPEX.map((k) => line(k)) : null}
                {line('profit_before_tax')}
                {line('tax')}
                {line('profit_after_tax')}
              </div>
              <p className="m-0 text-sm text-muted">
                Lương, mặt bằng, điện tính theo tháng của chi phí; tháng chưa ghi thực chi thì máy tạm phân bổ. Thuế là ước tính.{' '}
                <button type="button" className="text-accent underline" onClick={goTax}>Sửa tỷ lệ thuế</button>
              </p>
            </>
          ) : null}
        </Card>
        <Breakeven d={d} />
      </div>
      ) : null}
      {d ? (
        <>
          {showDT ? (
          <>
          <div className="grid grid-cols-12 gap-3.5">
            <Card title="Doanh thu theo kênh" className="col-span-6 max-[900px]:col-span-12">
              {Object.entries(d.channels)
                .filter(([, v]) => v.revenue)
                .sort((a, b) => b[1].revenue - a[1].revenue)
                .map(([k, v]) => (
                  <div key={k} className="my-[5px] grid grid-cols-[110px_1fr_auto] items-center gap-2 text-[13px]" title={`${v.orders} đơn`}>
                    <span>{CHANNEL_LABEL[k] ?? k}</span>
                    <span>
                      <i className="block h-2.5 min-w-[2px] rounded-[5px] bg-accent" style={{ width: `${Math.round((v.revenue / Math.max(1, d.pl.revenue)) * 100)}%` }} />
                    </span>
                    <b>{formatVnd(v.revenue)}</b>
                  </div>
                ))}
              {!Object.values(d.channels).some((v) => v.revenue) ? <span className="text-sm text-muted">Chưa có doanh thu trong kỳ.</span> : null}
            </Card>
            <Card title="Kiểm tra chéo giá vốn" why="bk-gv" className="col-span-6 max-[900px]:col-span-12">
              <ResultBanner
                tone={d.cost_check.status === 'na' ? 'none' : d.cost_check.status}
                right={d.cost_check.diff_permille == null ? null : `Chênh ${formatVnd(Math.abs(d.cost_check.by_purchase - d.cost_check.by_sales))} (${formatPermille(d.cost_check.diff_permille)})`}
              >
                {d.cost_check.status === 'ok' ? '✓ ' : ''}
                {d.cost_check.note}
              </ResultBanner>
              <Det summary="Xem cách tính">
                <KV k="Giá vốn theo tiền mua trong kỳ" v={formatVnd(d.cost_check.by_purchase)} />
                <KV k="Giá vốn máy tính theo món bán" v={formatVnd(d.cost_check.by_sales)} />
                <p className="m-0 mt-1.5 text-sm text-muted">Chênh ≤3% khớp · 3–6% nên xem · trên 6% có vấn đề.</p>
              </Det>
            </Card>
          </div>
          <Items d={d} />
          {d.days.length ? <Daily d={d} /> : null}
          </>
          ) : null}
          {showCP ? (
          <>
          <FoodCost p={p} />
          <DailyNVL p={p} />
          </>
          ) : null}
          {showNCC ? <SupplierSummary p={p} /> : null}
        </>
      ) : null}
      {modal && d ? (
        <Modal
          wide
          onClose={() => setModal(null)}
          title={
            <span className="flex flex-col">
              Chi tiết: {modal.g === 'laigop' ? 'Lãi gộp' : modal.g === 'giavon' ? 'Giá vốn' : modal.label}
              <small className="text-sm font-normal text-muted">{vnDate(r0.from)}{r0.from !== r0.to ? ` – ${vnDate(r0.to)}` : ''}</small>
            </span>
          }
        >
          <div className="max-h-[70vh] overflow-auto text-[14.5px]">
            {modal.g === 'laigop' ? <GrossBody d={d} openCogs={() => setModal({ g: 'giavon', label: 'Giá vốn' })} /> : modal.g === 'giavon' ? <CogsBody d={d} /> : <Drill group={modal.g} p={p} />}
          </div>
        </Modal>
      ) : null}
    </div>
  );
}

/** Hộp "Chi tiết: Lãi gộp" (prototype bkGross). */
function GrossBody({ d, openCogs }: { d: PLResp; openCogs: () => void }) {
  const P = d.pl;
  const gm = P.revenue ? P.gross / P.revenue : 0;
  const top = d.items.filter((x) => x.gross != null).slice(0, 8);
  return (
    <>
      <ResultBanner tone={P.gross >= 0 ? 'ok' : 'bad'} right={`= ${(Math.round(gm * 1000) / 10).toLocaleString('vi-VN')}% doanh thu: cứ bán 100.000₫ còn lại ${formatVnd(Math.round(gm * 100_000))} để trả chi phí`}>
        Lãi gộp {formatVnd(P.gross)}
      </ResultBanner>
      <H4>Cách tính</H4>
      <div className="flex flex-col">
        <Row label="Doanh thu bán hàng" value={P.revenue} />
        <Row label="− Phí app Grab, Shopee" value={-P.app_fee} cls="sub" />
        {P.other_income ? <Row label="+ Thu khác" value={P.other_income} cls="sub" /> : null}
        {P.adj_in ? <Row label="+ Điều chỉnh tăng" value={P.adj_in} cls="sub" /> : null}
        <Row label="= Doanh thu thuần" value={P.net_revenue} cls="b" />
        <Row label="− Giá vốn" value={-P.cogs} cls="sub" onDrill={openCogs} />
        <Row label="= Lãi gộp" value={P.gross} cls="b" valueTone />
      </div>
      <H4>Món nào làm ra lãi gộp</H4>
      {top.length ? (
        top.map((x) => (
          <div key={x.item_id} className="grid grid-cols-[minmax(120px,1.4fr)_2fr_110px_44px] items-center gap-2.5 border-b border-line px-1 py-2 max-[640px]:grid-cols-[1fr_auto_44px]">
            <span className="flex flex-col font-semibold">
              {x.name}
              <small className="text-[12.5px] font-normal text-muted">Doanh thu {formatVnd(x.revenue)}</small>
            </span>
            <span className="max-[640px]:hidden">{P.gross > 0 ? <i className="block h-2.5 rounded-md bg-accent" style={{ width: `${Math.max(2, Math.round(((x.gross ?? 0) / P.gross) * 100))}%` }} /> : null}</span>
            <b className="text-right text-accent">+{formatVnd(x.gross ?? 0)}</b>
            <span className="text-right font-semibold">{x.margin == null ? '—' : pct0(x.margin)}</span>
          </div>
        ))
      ) : (
        <p className="m-0 text-muted">Chưa có món nào tính được giá vốn.</p>
      )}
      {d.days.length ? (
        <>
          <H4>Theo ngày</H4>
          {d.days.map((x) => <Ln2 key={x.day} day={x.day} revenue={x.revenue} value={x.gross} />)}
        </>
      ) : null}
      <p className="text-sm text-muted">Lãi gộp = doanh thu thuần − giá vốn. Chưa trừ vận hành, lương, mặt bằng, điện, khấu hao, thuế. Lãi gộp từng ngày chưa gồm thu khác, điều chỉnh.</p>
    </>
  );
}

/** Hộp "Chi tiết: Giá vốn" (prototype bkCogs) — theo cách tính của bookkeeping.md: thịt × giá vốn/kg + NL theo tiền nhập + hàng bỏ. */
function CogsBody({ d }: { d: PLResp }) {
  const P = d.pl;
  const pc = P.revenue ? P.cogs / P.revenue : 0;
  const rows = cogsRows(d.cogs_breakdown);
  return (
    <>
      <ResultBanner tone="warn" right={`= ${(Math.round(pc * 1000) / 10).toLocaleString('vi-VN')}% doanh thu: cứ bán 100.000₫ thì ${formatVnd(Math.round(pc * 100_000))} là tiền hàng`}>
        Giá vốn {formatVnd(P.cogs)}
      </ResultBanner>
      <p className="my-2 leading-normal">
        <b>Giá vốn là gì?</b> Là tiền gốc của hàng đã bán ra: thịt, gạo, rau, nước chấm, đồ uống, cộng phần thịt phải bỏ hoặc hao hụt. Giá vốn gồm 3 phần:
      </p>
      <ol className="mb-2 mt-1 list-decimal pl-[22px] leading-relaxed">
        <li><b>Thịt đã bán</b>: số gram máy tự trừ kho khi bán × giá vốn mỗi kg.</li>
        <li><b>Nguyên liệu</b> (gạo, rau, nước chấm, đồ uống…): tính theo tiền nhập nguyên liệu trong kỳ.</li>
        <li><b>Hàng bỏ, ăn ca, hao hụt</b>: thịt không bán được nhưng vẫn mất tiền mua, theo giá vốn mỗi kg.</li>
      </ol>
      <H4>
        Cả kỳ {vnDate(d.period.from)}
        {d.period.from !== d.period.to ? ` – ${vnDate(d.period.to)}` : ''}: từng thành phần
      </H4>
      <div className="flex flex-col">
        {rows.map(([n, v]) => <Row key={n} label={n} value={-v} cls="sub" />)}
        {d.cogs_breakdown.ingredients.length > MAX_ING_ROWS ? (
          <p className="m-0 px-2 py-1 text-sm text-muted">
            Nguyên liệu khác: {d.cogs_breakdown.ingredients.slice(MAX_ING_ROWS).map((x) => x.name).join(', ')}.
          </p>
        ) : null}
        <Row label="Tổng giá vốn" value={-P.cogs} cls="b" />
      </div>
      {d.days.some((x) => x.cogs) ? (
        <>
          <H4>Theo ngày</H4>
          {d.days.filter((x) => x.cogs).map((x) => <Ln2 key={x.day} day={x.day} revenue={x.revenue} value={x.cogs} neg />)}
          <p className="text-sm text-muted">Chi tiết từng loại thịt của mỗi ngày xem ở Quản lý › Kho.</p>
        </>
      ) : null}
      <p className="text-sm text-muted">
        Giá vốn cao bất thường (trên khoảng 50% doanh thu) thường do: giá mua thịt tăng, bỏ hàng nhiều, hoặc cân kho bị thiếu. So thêm ở thẻ <b>Kiểm tra chéo giá vốn</b>.
      </p>
    </>
  );
}

/** Hộp "Chi tiết" của 1 nhóm bút toán: các dòng Sổ thu chi trong kỳ (prototype bkDrill). */
function Drill({ group, p }: { group: string; p: Period }) {
  const q = useQuery({
    queryKey: ['books', 'ledger', p, group, 'all', ''],
    queryFn: () => api<{ totals: { count: number }; items: Line[]; truncated: boolean }>('GET', `/reports/books/ledger?${qs(p)}&kind=all&group=${group === 'chenhquy' ? 'chenhquy,boithuong' : group}`),
  });
  if (q.isLoading) return <EmptyState>Đang tải…</EmptyState>;
  if (q.error) return <InfoBox tone="danger">{errorMessage(q.error)}</InfoBox>;
  const items = q.data?.items ?? [];
  return (
    <div className="flex flex-col gap-2">
      <DayGroups
        lines={items.slice(0, 400).map((l) => ({
          id: l.id,
          day: l.day,
          at: l.at,
          direction: l.direction,
          amount: l.amount,
          title: l.description || l.group_label,
          sub: [GROUP_SHORT[l.group] ?? l.group_label, l.doc, l.fund !== 'none' ? FUND_LABEL[l.fund] : '', l.staff].filter(Boolean).join(' · '),
          deleted: l.deleted,
          noFund: l.fund === 'none',
        }))}
        locked={(day) => items.some((l) => l.day === day && l.locked)}
      />
      {!items.length && FIXED_GROUPS.includes(group) ? <p className="m-0 text-sm text-muted">Kỳ này chưa có khoản thực chi nên đang dùng số phân bổ. Thêm ở Sổ thu chi.</p> : null}
      {items.length > 400 || q.data?.truncated ? <span className="text-sm text-muted">Chỉ hiện 400 dòng đầu — xem đủ ở tab Sổ thu chi (lọc nhóm “{GROUP_LABEL[group] ?? group}”).</span> : null}
    </div>
  );
}

function Breakeven({ d }: { d: PLResp | undefined }) {
  const op = useQuery({ queryKey: ['books', 'opening'], queryFn: () => api<OpeningResp>('GET', '/reports/books/opening') });
  const be = d?.breakeven;
  const days = d?.pl.days ?? 0;
  const avg = d && days ? Math.round(d.pl.revenue / days) : null;
  const fixed = op.data ? op.data.fixed_cost.rent + op.data.fixed_cost.salary + op.data.fixed_cost.util + op.data.fixed_cost.other : null;
  return (
    <Card title="Điểm hòa vốn" why="bk-hv" className="col-span-4 max-[900px]:col-span-12">
      {!d ? null : !be ? (
        <p className="m-0 text-muted">Kỳ này chưa có lãi gộp nên chưa tính được.</p>
      ) : (
        <>
          <Big label="Mỗi ngày cần bán tối thiểu" value={formatVnd(be.per_day)} sub={be.ducks ? `≈ ${be.ducks} con vịt quay nguyên con` : undefined} />
          {avg != null ? (
            <Big
              label="Kỳ này bán trung bình"
              value={formatVnd(avg)}
              tone={avg >= be.per_day ? 'up' : 'dn'}
              sub={`${avg >= be.per_day ? '▲ Cao hơn' : '▼ Thấp hơn'} mức hòa vốn ${formatVnd(Math.abs(avg - be.per_day))}/ngày`}
            />
          ) : null}
          <Det summary="Cách tính">
            <KV k="Chi phí cố định mỗi tháng" v={fixed == null ? '…' : formatVnd(fixed)} />
            <KV k="Khấu hao mỗi tháng" v={formatVnd(days ? Math.round((d.pl.opex.depreciation / days) * 30) : 0)} />
            <KV k="Vận hành trung bình mỗi ngày" v={formatVnd(days ? Math.round(d.pl.opex.vanhanh / days) : 0)} />
            <KV k="Tỷ lệ lãi gộp" v={formatPermille(be.gross_ratio)} />
            <p className="m-0 mt-1.5 text-sm text-muted">(Cố định + khấu hao) ÷ 30 + vận hành mỗi ngày, chia cho tỷ lệ lãi gộp. Chưa tính thuế.</p>
          </Det>
        </>
      )}
    </Card>
  );
}

/** Lãi gộp theo món (prototype bkItems). Món chưa có giá vốn (không trừ kho thịt) hiện "—". */
function Items({ d }: { d: PLResp }) {
  const grid = 'grid grid-cols-[minmax(140px,1.4fr)_2fr_130px_56px] items-center gap-2.5 border-b border-line px-1 py-2 max-[640px]:grid-cols-[1fr_auto_44px]';
  return (
    <Card title="Lãi gộp theo món" why="bk-mon">
      <div className={clsx(grid, 'text-xs uppercase tracking-[.04em] text-muted')}>
        <span>Món</span>
        <span className="max-[640px]:hidden">Phần trong tổng lãi</span>
        <span className="text-right">Lãi gộp</span>
        <span className="text-right">% lãi</span>
      </div>
      {d.items.slice(0, 12).map((i) => (
        <div key={i.item_id} className={grid}>
          <span className="flex flex-col font-semibold">
            {i.name}
            <small className="text-[12.5px] font-normal text-muted">Doanh thu {formatVnd(i.revenue)}</small>
          </span>
          <span className="flex items-center gap-1.5 max-[640px]:hidden">
            {i.share != null ? (
              <>
                <i className="block h-2.5 rounded-md bg-accent" style={{ width: `${Math.max(2, Math.round(i.share / 10))}%` }} />
                <em className="text-[12.5px] not-italic text-muted">{pct0(i.share)}</em>
              </>
            ) : null}
          </span>
          {i.gross == null ? (
            <span className="text-right text-sm text-muted">chưa có giá vốn</span>
          ) : (
            <b className={clsx('text-right', i.gross >= 0 ? 'text-accent' : 'text-danger')}>
              {i.gross >= 0 ? '+' : ''}
              {sgn(i.gross)}
            </b>
          )}
          <span className="text-right font-semibold">{i.margin == null ? '—' : pct0(i.margin)}</span>
        </div>
      ))}
      {!d.items.length ? <p className="m-0 text-muted">Chưa bán món nào.</p> : null}
      <span className="text-sm text-muted">
        Ước tính: thịt theo giá vốn mỗi kg × số gram trừ kho khi bán (con, nửa con, lạng). Món không trừ kho thịt (cơm thêm, rau, đồ uống…) hoặc thịt chưa có giá vốn mỗi kg thì chưa tính được, hiện —. Chưa trừ chi phí cố định.
      </span>
    </Card>
  );
}

/** Food cost % — tỷ lệ giá vốn / doanh thu thuần (bookkeeping.md). */
function FoodCost({ p }: { p: Period }) {
  const q = useQuery({ queryKey: ['books', 'food-cost', p], queryFn: () => api<{ cogs: number; net_revenue: number; food_cost_permille: number; prev_permille: number; threshold_permille: number; status: string; label: string }>('GET', `/reports/books/food-cost?${qs(p)}`) });
  const d = q.data;
  if (!d) return null;
  const pctStr = (pm: number) => `${(pm / 10).toFixed(1)}%`;
  const tone = d.status === 'good' ? 'text-accent' : d.status === 'warn' ? 'text-warn' : 'text-danger';
  return (
    <Card title="Food cost %" why="bk-fc">
      <div className="flex items-center gap-4">
        <span className={clsx('text-2xl font-bold', tone)}>{pctStr(d.food_cost_permille)}</span>
        <span className={clsx('rounded-full px-3 py-0.5 text-sm font-semibold', d.status === 'good' ? 'bg-accent-soft text-accent' : d.status === 'warn' ? 'bg-warn-soft text-warn' : 'bg-danger-soft text-danger')}>{d.label}</span>
        <Cmp v={d.food_cost_permille - d.prev_permille} />
      </div>
      <p className="mt-2 text-sm text-muted">Giá vốn {formatVnd(d.cogs)} / Doanh thu thuần {formatVnd(d.net_revenue)} = {pctStr(d.food_cost_permille)}. Ngưỡng cảnh báo: {pctStr(d.threshold_permille)}.</p>
      {d.status !== 'good' ? <InfoBox tone={d.status === 'warn' ? 'warn' : 'danger'}>Food cost {pctStr(d.food_cost_permille)} {d.status === 'warn' ? 'cần xem lại' : 'vượt ngưỡng'} — ngưỡng {pctStr(d.threshold_permille)}. Kiểm tra giá mua, lượng bỏ, hao hụt.</InfoBox> : null}
    </Card>
  );
}

/** Báo cáo chi NVL hàng ngày (bookkeeping.md). */
function DailyNVL({ p }: { p: Period }) {
  const q = useQuery({ queryKey: ['books', 'daily-nvl', p], queryFn: () => api<{ rows: Array<{ day: string; raw: number; ingredients: number; operations: number; total_nvl: number; revenue: number; nvl_pct: number }>; total_nvl: number; total_revenue: number; avg_nvl: number; nvl_pct: number; prev_total: number; prev_nvl_pct: number }>('GET', `/reports/books/daily-nvl?${qs(p)}`) });
  const d = q.data;
  if (!d || !d.rows.length) return null;
  const pctStr = (pm: number) => `${(pm / 10).toFixed(1)}%`;
  const nvlColor = (pm: number) => pm > 600 ? 'text-danger' : pm > 500 ? 'text-warn' : 'text-accent';
  return (
    <Card title="Chi NVL hàng ngày">
      <div className="mb-2 flex items-center gap-4">
        <Big label="Tổng NVL" value={formatVnd(d.total_nvl)} sub={`TB ${formatVnd(d.avg_nvl)}/ngày`} />
        <Big label="NVL/DT" value={pctStr(d.nvl_pct)} tone={d.nvl_pct > 600 ? 'dn' : d.nvl_pct > 500 ? 'dn' : 'up'} sub={`Kỳ trước ${pctStr(d.prev_nvl_pct)}`} />
      </div>
      <div className="overflow-x-auto">
        <table className="w-full min-w-[600px] text-sm">
          <thead><tr className="border-b border-line">
            {['Ngày', 'Mua thịt', 'Mua NL', 'Vận hành', 'Tổng NVL', 'Doanh thu', 'NVL/DT'].map((h) => <th key={h} className={clsx(nvlTh, h === 'Ngày' ? 'text-left' : 'text-right')}>{h}</th>)}
          </tr></thead>
          <tbody className="divide-y divide-line">
            {d.rows.map((r) => (
              <tr key={r.day}>
                <td className="p-2">{vnDate(r.day).slice(0, 5)}</td>
                <td className="p-2 text-right">{formatVnd(r.raw)}</td>
                <td className="p-2 text-right">{formatVnd(r.ingredients)}</td>
                <td className="p-2 text-right">{formatVnd(r.operations)}</td>
                <td className="p-2 text-right font-semibold">{formatVnd(r.total_nvl)}</td>
                <td className="p-2 text-right">{formatVnd(r.revenue)}</td>
                <td className={clsx('p-2 text-right font-semibold', nvlColor(r.nvl_pct))}>{pctStr(r.nvl_pct)}</td>
              </tr>
            ))}
            <tr className="border-t-2 border-line font-bold">
              <td className="p-2">Tổng</td>
              <td className="p-2 text-right">{formatVnd(d.rows.reduce((a, r) => a + r.raw, 0))}</td>
              <td className="p-2 text-right">{formatVnd(d.rows.reduce((a, r) => a + r.ingredients, 0))}</td>
              <td className="p-2 text-right">{formatVnd(d.rows.reduce((a, r) => a + r.operations, 0))}</td>
              <td className="p-2 text-right">{formatVnd(d.total_nvl)}</td>
              <td className="p-2 text-right">{formatVnd(d.total_revenue)}</td>
              <td className={clsx('p-2 text-right', nvlColor(d.nvl_pct))}>{pctStr(d.nvl_pct)}</td>
            </tr>
          </tbody>
        </table>
      </div>
    </Card>
  );
}
const nvlTh = 'px-2 py-2 text-xs font-semibold uppercase tracking-[.04em] text-muted';

/** Tổng hợp mua hàng theo NCC (bookkeeping.md). */
function SupplierSummary({ p }: { p: Period }) {
  const q = useQuery({ queryKey: ['books', 'suppliers', p], queryFn: () => api<{ rows: Array<{ supplier: string; count: number; total: number; avg_per: number; share: number; prev_total: number; change_pct: number | null }>; grand_total: number }>('GET', `/reports/books/suppliers?${qs(p)}`) });
  const d = q.data;
  if (!d || !d.rows.length) return null;
  return (
    <Card title="Mua hàng theo NCC">
      <div className="overflow-x-auto">
        <table className="w-full min-w-[550px] text-sm">
          <thead><tr className="border-b border-line">
            {['NCC', 'Số lần', 'Tổng tiền', 'TB/lần', '% tổng', 'So kỳ trước'].map((h) => <th key={h} className={clsx(nvlTh, h === 'NCC' ? 'text-left' : 'text-right')}>{h}</th>)}
          </tr></thead>
          <tbody className="divide-y divide-line">
            {d.rows.map((r) => (
              <tr key={r.supplier}>
                <td className="p-2 font-semibold">{r.supplier}</td>
                <td className="p-2 text-right">{r.count}</td>
                <td className="p-2 text-right font-semibold">{formatVnd(r.total)}</td>
                <td className="p-2 text-right">{formatVnd(r.avg_per)}</td>
                <td className="p-2 text-right">{pct0(r.share)}</td>
                <td className="p-2 text-right">{r.change_pct == null ? '—' : <Cmp v={r.change_pct} />}</td>
              </tr>
            ))}
            <tr className="border-t-2 border-line font-bold">
              <td className="p-2">Tổng</td>
              <td className="p-2 text-right">{d.rows.reduce((a, r) => a + r.count, 0)}</td>
              <td className="p-2 text-right">{formatVnd(d.grand_total)}</td>
              <td colSpan={3} />
            </tr>
          </tbody>
        </table>
      </div>
    </Card>
  );
}

const thLabel = 'px-2 py-2 text-left text-xs font-semibold uppercase tracking-[.04em] text-muted';

/** Theo ngày (prototype bkDaily): chỉ những ngày có số liệu, mới nhất trước. */
function Daily({ d }: { d: PLResp }) {
  return (
    <Card title="Theo ngày">
      <div className="overflow-x-auto">
        <table className="w-full min-w-[760px] text-sm">
          <thead>
            <tr className="border-b border-line">
              <th className={thLabel}>Ngày</th>
              {['Doanh thu', 'Đơn', 'Tiền mặt', 'QR', 'App', 'Lãi gộp', 'Hao hụt', 'Thịt thiếu'].map((h) => (
                <th key={h} className={clsx(thLabel, 'text-right')}>{h}</th>
              ))}
              <th className={thLabel}>Sổ</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-line">
            {d.days.map((r) => (
              <tr key={r.day}>
                <td className="p-2"><b>{dowVN(r.day)}, {vnDate(r.day).slice(0, 5)}</b></td>
                <td className="p-2 text-right">{formatVnd(r.revenue)}</td>
                <td className="p-2 text-right">{r.orders}</td>
                <td className="p-2 text-right">{formatVnd(r.cash)}</td>
                <td className="p-2 text-right">{formatVnd(r.qr)}</td>
                <td className="p-2 text-right">{formatVnd(r.app)}</td>
                <td className={clsx('p-2 text-right', r.gross < 0 && 'text-danger')}>{sgn(r.gross)}</td>
                <td className={clsx('p-2 text-right', (r.shrink_pct ?? 0) > 100 ? 'font-bold text-danger' : (r.shrink_pct ?? 0) > 50 ? 'text-warn' : '')}>{r.shrink_pct == null ? '—' : formatPermille(r.shrink_pct)}</td>
                <td className={clsx('p-2 text-right', r.raw_missing > 0 && 'font-bold text-danger')}>{r.raw_missing ? `${r.raw_missing} con` : '—'}</td>
                <td className="p-2">{r.locked ? '🔒' : <span className="text-muted">Mở</span>}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </Card>
  );
}
