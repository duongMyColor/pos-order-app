/** Đăng ký service worker (vite-plugin-pwa) — cache app + font để mở được khi mất mạng (TECH-01). */
export function registerSW() {
  if (import.meta.env.PROD && 'serviceWorker' in navigator) {
    window.addEventListener('load', () => {
      navigator.serviceWorker.register('/sw.js', { scope: '/' }).catch(() => undefined);
    });
  }
}
