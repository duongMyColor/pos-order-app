/**
 * Khung giao diện Sổ sách theo prototype (`.bk-*`, CMP-M-11/12/17/18 trong design-system/13-components-management.md).
 * Chỉ trình bày — không chứa nghiệp vụ.
 */
import clsx from 'clsx';
import type { ReactNode } from 'react';

/** Chữ giải thích "Phần này để làm gì?" (prototype `WHY`, hiện dạng ⓘ cạnh tiêu đề thẻ). Chữ hướng dẫn, không phải nghiệp vụ. */
export const WHY: Record<string, [string, string]> = {
  'bk-kq': [
    'Lãi lỗ theo kỳ như kế toán: doanh thu, giảm trừ, giá vốn, lãi gộp, chi phí theo nhóm, lãi trước và sau thuế, so với kỳ trước.',
    'Tháng này doanh thu 180 triệu, lãi gộp 65 triệu, chi phí 41 triệu → lãi trước thuế 24 triệu. Bấm "Chi tiết ›" ở dòng Lương nhân viên để xem các khoản lương đã ghi.',
  ],
  'bk-so': [
    'Mọi khoản tiền vào, ra. Bán hàng và Sổ chi máy tự ghi; lương, tiền nhà, điện nước, thu khác thì chủ thêm tay, ghi kèm số chứng từ.',
    'Ngày 05/12 trả tiền điện 2.850.000₫ chuyển khoản: + Thêm khoản › Chi › Điện, nước, internet › quỹ Ngân hàng → Lưu.',
  ],
  'bk-quy': [
    'Theo dõi tiền mặt và tiền ngân hàng: đầu kỳ + thu − chi = cuối kỳ, rồi so với số đếm thực tế hoặc sao kê.',
    'Sổ nói ngân hàng còn 41,2 triệu, sao kê ghi 41,2 triệu → Khớp. Lệch thì xem dòng nào chưa ghi.',
  ],
  'bk-no': [
    'Biết còn nợ ai bao nhiêu, và app giao hàng còn nợ quán bao nhiêu.',
    'Còn nợ Trại vịt Hưng 3,8 triệu (3 phiếu). Grab còn nợ 2,1 triệu: khi Grab chuyển về thì bấm Ghi app đã trả.',
  ],
  'bk-khoa': [
    'Khóa sổ để số liệu đã chốt không bị sửa âm thầm. Khóa tháng thì lãi lỗ tháng đó được giữ nguyên. Sai thì thêm dòng điều chỉnh có lý do.',
    'Ngày 06/12 đã khóa. Phát hiện quên ghi 200.000₫ tiền đá → thêm dòng điều chỉnh hôm nay, ghi "bổ sung chi đá ngày 06/12".',
  ],
  'bk-sodu': [
    'Cho máy biết ngày bắt đầu dùng sổ, két và tài khoản có sẵn bao nhiêu, để Sổ quỹ tính đúng.',
    'Ngày khai trương két có 2.000.000₫ tiền lẻ, tài khoản có 30.000.000₫ → nhập 2 số này một lần.',
  ],
  'bk-ts': [
    'Chia tiền mua lò, tủ, xe ra nhiều tháng để lãi mỗi tháng phản ánh đúng.',
    'Mua lò 36 triệu dùng 36 tháng → mỗi tháng trừ 1 triệu vào lãi, thay vì tháng mua bị trừ 36 triệu.',
  ],
  'bk-thue': [
    'Tỷ lệ thuế để máy ước tính thuế phải nộp, và theo dõi doanh thu năm so với mốc.',
    'Kế toán báo quán tính 3% GTGT + 1,5% TNCN trên doanh thu → thuế ước tính 4,5% doanh thu.',
  ],
  'bk-hv': [
    'Biết mỗi ngày phải bán bao nhiêu mới đủ trả lương, mặt bằng, điện, khấu hao.',
    'Hòa vốn 4,2 triệu/ngày ≈ 6,5 con vịt. Hôm nay bán 5 triệu → có lãi; bán 3 triệu → lỗ.',
  ],
  'bk-gv': [
    'So giá vốn tính theo tiền mua hàng với giá vốn máy tính theo món bán. Lệch nhiều là kho có vấn đề.',
    'Tiền mua − tồn tăng = 20 triệu, máy tính theo món bán = 18,5 triệu → lệch 1,5 triệu (8%): có hàng mất hoặc bán ngoài máy.',
  ],
  'bk-mon': [
    'Biết món nào lãi nhiều, món nào lãi ít để quyết định đẩy bán hay tăng giá.',
    'Vịt nguyên con lãi 60%, nước ngọt chỉ lãi 20% → tập trung giới thiệu vịt, combo cơm.',
  ],
  'bk-xuat': [
    'Tải sổ theo mẫu hộ kinh doanh gửi kế toán, dùng khi khai thuế.',
    'Cuối quý tải Sổ doanh thu (S2b-HKD) và Sổ chi tiết doanh thu, chi phí (S2c-HKD) gửi kế toán.',
  ],
};

/** ⓘ nhỏ cạnh tiêu đề, bấm mở popover (prototype `.why-i` / `.why-pop`). */
export function WhyI({ k }: { k: string }) {
  const w = WHY[k];
  if (!w) return null;
  return (
    <details className="relative inline-block align-middle font-normal">
      <summary
        aria-label="Phần này để làm gì?"
        title="Phần này để làm gì?"
        className="inline-flex h-6 w-6 cursor-pointer list-none items-center justify-center rounded-full border border-line text-[13px] text-muted [&::-webkit-details-marker]:hidden"
      >
        ⓘ
      </summary>
      <div className="absolute left-0 top-[30px] z-30 w-[min(320px,80vw)] rounded border border-line bg-surface px-3 py-2.5 font-body text-[13.5px] font-normal leading-normal text-fg shadow">
        <p className="my-1">{w[0]}</p>
        <p className="my-1"><b>Ví dụ:</b> {w[1]}</p>
      </div>
    </details>
  );
}

/** Thẻ panel (`.panel.card`) với tiêu đề h3 + ⓘ + nút bên phải. */
export function Card({ title, why, actions, className, children }: { title?: ReactNode; why?: string; actions?: ReactNode; className?: string; children: ReactNode }) {
  return (
    <section className={clsx('flex min-w-0 flex-col gap-2 rounded border border-line bg-surface p-4', className)}>
      {title ? (
        <div className="mb-1 flex flex-wrap items-center justify-between gap-2">
          <h3 className="m-0 flex items-center gap-2 font-display text-md font-bold">
            {title}
            {why ? <WhyI k={why} /> : null}
          </h3>
          {actions ? <div className="flex flex-wrap gap-2">{actions}</div> : null}
        </div>
      ) : null}
      {children}
    </section>
  );
}

/** Ô số (`.rp-k > div`). */
export function Stat({ label, value, sub, tone }: { label: ReactNode; value: ReactNode; sub?: ReactNode; tone?: 'up' | 'dn' }) {
  return (
    <div className="flex min-w-0 flex-col gap-0.5 rounded border border-line p-2.5">
      <span className="text-label font-semibold uppercase text-muted">{label}</span>
      <b className={clsx('font-display text-lg', tone === 'up' && 'text-accent', tone === 'dn' && 'text-danger')}>{value}</b>
      {sub ? <small className="text-xs text-muted">{sub}</small> : null}
    </div>
  );
}

export function Stats({ children }: { children: ReactNode }) {
  return <div className="grid grid-cols-[repeat(auto-fit,minmax(180px,1fr))] gap-2.5">{children}</div>;
}

/** Ô số lớn (`.bk-big`). */
export function Big({ label, value, sub, tone }: { label: ReactNode; value: ReactNode; sub?: ReactNode; tone?: 'up' | 'dn' }) {
  return (
    <div className="flex flex-col gap-0.5 rounded border border-line px-3 py-2.5">
      <span className="text-[13px] text-muted">{label}</span>
      <b className={clsx('font-display text-[22px]', tone === 'up' && 'text-accent', tone === 'dn' && 'text-danger')}>{value}</b>
      {sub ? <small className="text-[13px] text-muted">{sub}</small> : null}
    </div>
  );
}

/** CMP-M-12 ResultBanner (`.bk-res`). */
export function ResultBanner({ tone, children, right }: { tone: 'ok' | 'warn' | 'bad' | 'none'; children: ReactNode; right?: ReactNode }) {
  return (
    <div
      className={clsx(
        'flex flex-wrap items-center justify-between gap-x-3 gap-y-2 rounded px-3 py-2.5',
        tone === 'ok' && 'bg-accent-soft font-bold text-accent',
        tone === 'warn' && 'bg-warn-soft font-bold text-warn',
        tone === 'bad' && 'bg-danger-soft font-bold text-danger',
        tone === 'none' && 'bg-surface-2 font-semibold text-muted',
      )}
    >
      <span>{children}</span>
      {right ? <span className="font-semibold">{right}</span> : null}
    </div>
  );
}

/** Mục thu gọn (`.bk-det`): "▸ Cách tính". */
export function Det({ summary, children }: { summary: ReactNode; children: ReactNode }) {
  return (
    <details className="group my-1">
      <summary className="flex min-h-[32px] cursor-pointer list-none items-center gap-1.5 py-1.5 text-[13.5px] font-semibold text-accent [&::-webkit-details-marker]:hidden">
        <span className="text-[10px] transition-transform group-open:rotate-90">▶</span>
        {summary}
      </summary>
      {children}
    </details>
  );
}

/** Dòng 2 cột nhỏ trong "Cách tính". */
export function KV({ k, v, bold }: { k: ReactNode; v: ReactNode; bold?: boolean }) {
  return (
    <div className={clsx('flex items-center justify-between gap-2.5 border-b border-line py-[7px] pr-2', bold ? 'bg-surface-2 pl-2 font-bold' : 'pl-[22px]')}>
      <span>{k}</span>
      <b>{v}</b>
    </div>
  );
}

/** CMP-M-17 SubTabs (`.bk-tabs`): tab gạch chân 3px accent, có nhãn nhóm. */
export function BkTabs<T extends string>({ value, items, onChange }: { value: T; items: Array<{ group: string } | { value: T; label: ReactNode }>; onChange: (v: T) => void }) {
  return (
    <nav className="mt-2.5 flex items-stretch gap-0.5 overflow-x-auto border-b border-line [scrollbar-width:none]" role="tablist">
      {items.map((t, i) =>
        'group' in t ? (
          <span key={`g${i}`} className={clsx('flex-none self-center whitespace-nowrap pr-1 text-[11px] font-bold uppercase tracking-[.06em] text-muted opacity-80', i ? 'pl-3.5' : '')}>
            {t.group}
          </span>
        ) : (
          <button
            key={t.value}
            type="button"
            role="tab"
            aria-selected={t.value === value}
            onClick={() => onChange(t.value)}
            className={clsx(
              'flex min-h-[44px] flex-none items-center whitespace-nowrap border-b-[3px] px-3 py-2.5 font-semibold',
              t.value === value ? 'border-accent text-fg' : 'border-transparent text-muted hover:text-fg',
            )}
          >
            {t.label}
          </button>
        ),
      )}
    </nav>
  );
}

/** Menu ⋯ (`.bk-menu`). */
export function MoreMenu({ children }: { children: ReactNode }) {
  return (
    <details className="relative">
      <summary aria-label="Thao tác" className="flex h-10 w-10 cursor-pointer list-none items-center justify-center rounded-btn border border-line text-lg leading-none [&::-webkit-details-marker]:hidden">
        ⋯
      </summary>
      <div className="absolute right-0 top-11 z-20 flex flex-col gap-1 rounded border border-line bg-surface p-1.5 shadow">{children}</div>
    </details>
  );
}

const DOW = ['Chủ nhật', 'Thứ 2', 'Thứ 3', 'Thứ 4', 'Thứ 5', 'Thứ 6', 'Thứ 7'];
export const dowVN = (d: string) => DOW[new Date(`${d}T00:00:00Z`).getUTCDay()] ?? '';
