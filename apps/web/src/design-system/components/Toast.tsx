/** CMP-B-11 Toast — góc dưới phải, nền --fg chữ --bg, tự ẩn. */
import { create } from 'zustand';

interface ToastItem {
  id: number;
  text: string;
  tone: 'default' | 'danger';
}
const useToasts = create<{ items: ToastItem[] }>(() => ({ items: [] }));
let seq = 0;

export function toast(text: string, tone: ToastItem['tone'] = 'default', ms = 3500) {
  const id = ++seq;
  useToasts.setState((s) => ({ items: [...s.items, { id, text, tone }] }));
  setTimeout(() => useToasts.setState((s) => ({ items: s.items.filter((t) => t.id !== id) })), ms);
}

export function Toasts() {
  const items = useToasts((s) => s.items);
  return (
    <div className="pointer-events-none fixed bottom-4 right-4 z-50 flex flex-col items-end gap-2" aria-live="polite">
      {items.map((t) => (
        <div key={t.id} className={t.tone === 'danger' ? 'rounded-btn bg-danger px-4 py-3 font-semibold text-white shadow' : 'rounded-btn bg-fg px-4 py-3 font-semibold text-bg shadow'}>
          {t.text}
        </div>
      ))}
    </div>
  );
}
