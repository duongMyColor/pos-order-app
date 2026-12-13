/**
 * CMP-M-25 DocPage — các trang Tài liệu trong app Quản lý (specs/ui/docs.md).
 * Nội dung tĩnh lấy từ prototype (content/*.ts), mỗi trang là 1 gói tải riêng (TECH-11).
 * Nút trong tài liệu xử lý bằng 1 bộ bắt click chung trên gốc (data-act / data-view của prototype).
 */
import { useCallback, useEffect, useRef, useState, type KeyboardEvent, type MouseEvent, type ReactNode } from 'react';
import { Seg } from '../../../design-system/components';
import './docs.css';

export type DocKey = 'bat-dau' | 'huong-dan' | 'quy-trinh' | 'so-sach-hd' | 'gian-lan';
export type DocNav = { view: 'quan-ly' | 'so-sach' | DocKey; sec?: 'tong-quan' | 'tien' | 'kho' | 'caidat' };

type Role = 'staff' | 'manager' | 'owner';
type Sec = NonNullable<DocNav['sec']>;
type Loaded = { html?: string; head?: string; variants?: Record<Role, string> };

const LOADERS: Record<DocKey, () => Promise<Loaded>> = {
  'bat-dau': () => import('./content/bat-dau'),
  'huong-dan': () => import('./content/huong-dan'),
  'quy-trinh': () => import('./content/quy-trinh'),
  'so-sach-hd': () => import('./content/so-sach-hd'),
  'gian-lan': () => import('./content/gian-lan'),
};

const DOC_KEYS = Object.keys(LOADERS) as DocKey[];
const SECS: readonly Sec[] = ['tong-quan', 'tien', 'kho', 'caidat'];
const ROLES: readonly Role[] = ['staff', 'manager', 'owner'];
const QT_ROLE_OPTIONS: Array<{ value: Role; label: string }> = [
  { value: 'staff', label: '🧑‍🍳 NV order' },
  { value: 'manager', label: '🧑‍💼 Quản lý' },
  { value: 'owner', label: '👑 Chủ' },
];

const isDoc = (v: string | undefined): v is DocKey => !!v && (DOC_KEYS as string[]).includes(v);
const isSec = (v: string | undefined): v is Sec => !!v && (SECS as string[]).includes(v);
const isRole = (v: string | undefined): v is Role => !!v && (ROLES as string[]).includes(v);

/** Nút ở trang này mở trang tài liệu khác kèm phần cần cuộn tới / vai trò: giữ lại cho lần mở trang kế tiếp. */
let pending: { page: DocKey; anchor?: string; role?: Role } | null = null;

export default function DocsPage({ page, onNavigate }: { page: DocKey; onNavigate: (t: DocNav) => void }) {
  const rootRef = useRef<HTMLDivElement>(null);
  const [doc, setDoc] = useState<{ page: DocKey; m: Loaded } | null>(null);
  // Như prototype: vai trò đang chọn giữ nguyên khi chuyển qua lại giữa các trang.
  const [stRole, setStRole] = useState<Role>('staff');
  const [qtRole, setQtRole] = useState<Role>('staff');

  useEffect(() => {
    let off = false;
    if (pending?.page === page && pending.role) {
      if (page === 'quy-trinh') setQtRole(pending.role);
      if (page === 'bat-dau') setStRole(pending.role);
    }
    LOADERS[page]().then((m) => {
      if (!off) setDoc({ page, m });
    });
    return () => {
      off = true;
    };
  }, [page]);

  const scrollToId = useCallback((id: string, flash: boolean) => {
    const el = rootRef.current?.querySelector<HTMLElement>('#' + CSS.escape(id));
    if (!el) return;
    el.scrollIntoView({ behavior: 'smooth', block: 'start' });
    if (flash) {
      el.classList.add('flash');
      window.setTimeout(() => el.classList.remove('flash'), 1600);
    }
  }, []);

  const ready = doc?.page === page ? doc.m : null;
  useEffect(() => {
    if (!ready || pending?.page !== page) return;
    const anchor = pending.anchor;
    pending = null;
    if (anchor) requestAnimationFrame(() => scrollToId(anchor, true));
  }, [ready, page, scrollToId]);

  const go = useCallback(
    (view: string | undefined, opt: { anchor?: string; role?: string; sec?: string } = {}) => {
      if (view === 'quan-ly') return onNavigate(isSec(opt.sec) ? { view: 'quan-ly', sec: opt.sec } : { view: 'quan-ly' });
      if (view === 'so-sach') return onNavigate({ view: 'so-sach' });
      if (!isDoc(view)) return; // 'pos', 'man-khach': app Quản lý không có → chỉ là chữ hướng dẫn
      const role = isRole(opt.role) ? opt.role : undefined;
      if (view === page) {
        if (role && page === 'quy-trinh') setQtRole(role);
        if (role && page === 'bat-dau') setStRole(role);
        if (opt.anchor) scrollToId(opt.anchor, true);
        return;
      }
      pending = { page: view, anchor: opt.anchor || undefined, role };
      onNavigate({ view });
    },
    [onNavigate, page, scrollToId],
  );

  const onClick = (e: MouseEvent<HTMLDivElement>) => {
    const t = (e.target as Element).closest<HTMLElement>('[data-act],[data-view]');
    if (!t || !rootRef.current?.contains(t)) return;
    const d = t.dataset;
    if (!d.act) return go(d.view);
    switch (d.act) {
      case 'doc-go':
        return go(d.v, d.v === 'quan-ly' ? { sec: d.a } : { anchor: d.a, role: d.r });
      case 'guide-go':
      case 'fr-go':
        return go('quan-ly', { sec: d.sec });
      case 'fc-open':
        return go('quan-ly', { sec: 'tong-quan' });
      case 'st-role':
        if (isRole(d.k)) setStRole(d.k);
        return;
      case 'bkg-go':
        return scrollToId('bkg-' + d.k, false);
      case 'qt-jump':
        return d.id ? scrollToId(d.id, true) : undefined;
      case 'qt-chk':
        return toggleCheck(t);
      case 'fr-g':
        return filterFraud(t, d.k || 'all');
      case 'print-cards':
        return printCards(rootRef.current);
      default:
        return; // việc chỉ có trong prototype: không làm gì
    }
  };

  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    if (e.key !== 'Enter' && e.key !== ' ') return;
    const link = (e.target as Element).closest<HTMLElement>('.sd-link');
    if (!link) return;
    e.preventDefault();
    go(link.dataset.view);
  };

  let body: ReactNode = null;
  if (ready) {
    if (page === 'quy-trinh' && ready.variants) {
      body = (
        <div className="guide qt">
          <div style={{ display: 'contents' }} dangerouslySetInnerHTML={{ __html: ready.head ?? '' }} />
          <Seg className="qt-roles" value={qtRole} options={QT_ROLE_OPTIONS} onChange={setQtRole} />
          <div key={qtRole} style={{ display: 'contents' }} dangerouslySetInnerHTML={{ __html: ready.variants[qtRole] }} />
        </div>
      );
    } else {
      const html = ready.variants ? ready.variants[stRole] : (ready.html ?? '');
      body = <div key={page + stRole} dangerouslySetInnerHTML={{ __html: html }} />;
    }
  }

  return (
    // Bắt click/phím của các nút nằm trong nội dung tĩnh (data-act / data-view của prototype).
    <div ref={rootRef} className="doc-root" onClick={onClick} onKeyDown={onKeyDown}>
      {page !== 'bat-dau' && (
        <div className="doc-back">
          <span>Mới dùng, chưa biết đọc từ đâu?</span>
          <button type="button" className="btn sm" data-view="bat-dau">
            🧭 Xem trang Bắt đầu
          </button>
        </div>
      )}
      {body ?? <p className="muted">Đang tải…</p>}
    </div>
  );
}

/** Quy trình: ô tick chỉ đánh dấu khi đọc, không lưu (specs/ui/docs.md). */
function toggleCheck(btn: HTMLElement) {
  const on = !btn.classList.contains('on');
  btn.classList.toggle('on', on);
  btn.setAttribute('aria-pressed', String(on));
  const box = btn.querySelector('.qt-box');
  if (box) box.textContent = on ? '✓' : '';
  const card = btn.closest('section');
  const count = card?.querySelector('.qt-ph .muted');
  if (card && count) {
    const all = card.querySelectorAll('.qt-chk');
    const done = card.querySelectorAll('.qt-chk.on');
    count.textContent = `${done.length}/${all.length} việc`;
  }
}

/** Gian lận: lọc tình huống theo nhóm (chip "Tất cả / Tiền & quầy / …"). */
function filterFraud(chip: HTMLElement, g: string) {
  const root = chip.closest('.doc-root');
  if (!root) return;
  chip.parentElement?.querySelectorAll('[data-act="fr-g"]').forEach((c) => c.setAttribute('aria-pressed', String(c === chip)));
  root.querySelectorAll<HTMLElement>('details.fr-case').forEach((d) => {
    d.style.display = g !== 'all' && d.dataset.g !== g ? 'none' : '';
  });
}

/** Bắt đầu: "In thẻ" — chỉ in khung thẻ dán quầy. */
function printCards(root: HTMLElement | null) {
  const el = root?.querySelector('#st-cards');
  if (!el) return;
  el.classList.add('print-area');
  document.body.classList.add('doc-printing');
  const done = () => {
    el.classList.remove('print-area');
    document.body.classList.remove('doc-printing');
    window.removeEventListener('afterprint', done);
  };
  window.addEventListener('afterprint', done);
  try {
    window.print();
  } catch {
    done();
  }
}
