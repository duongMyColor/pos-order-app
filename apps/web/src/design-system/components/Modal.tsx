/** CMP-B-10 Modal — 440px (wide 680px), cao tối đa 90vh, nền mờ --overlay, không blur. Esc = đóng (LAY-11). */
import clsx from 'clsx';
import { useEffect, type ReactNode } from 'react';

export function Modal({ title, onClose, children, footer, wide }: { title: ReactNode; onClose: () => void; children: ReactNode; footer?: ReactNode; wide?: boolean }) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);
  return (
    <div className="fixed inset-0 z-40 flex items-center justify-center bg-overlay p-4" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div role="dialog" aria-modal="true" className={clsx('flex max-h-[90vh] w-full flex-col rounded-lg bg-surface shadow', wide ? 'max-w-[680px]' : 'max-w-[440px]')}>
        <div className="flex items-center justify-between gap-3 border-b border-line px-4 py-3">
          <h3 className="m-0 text-lg font-bold">{title}</h3>
          <button type="button" aria-label="Đóng" onClick={onClose} className="h-10 w-10 rounded-btn text-xl text-muted hover:bg-surface-2">×</button>
        </div>
        <div className="flex-1 overflow-y-auto px-4 py-3">{children}</div>
        {footer ? <div className="flex gap-2 border-t border-line px-4 py-3">{footer}</div> : null}
      </div>
    </div>
  );
}
