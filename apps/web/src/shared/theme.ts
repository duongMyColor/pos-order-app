/** CLR-06: Sáng / Tối / Theo máy. Mặc định Sáng. */
export type ThemePref = 'light' | 'dark' | 'system';
const KEY = 'qq-theme';

export function getTheme(): ThemePref {
  const v = localStorage.getItem(KEY);
  return v === 'dark' || v === 'system' ? v : 'light';
}

export function applyTheme(pref: ThemePref = getTheme()) {
  const dark = pref === 'dark' || (pref === 'system' && window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches);
  document.documentElement.setAttribute('data-theme', dark ? 'dark' : 'light');
}

export function setTheme(pref: ThemePref) {
  localStorage.setItem(KEY, pref);
  applyTheme(pref);
}

if (typeof window !== 'undefined' && window.matchMedia) {
  const mq = window.matchMedia('(prefers-color-scheme: dark)');
  const onChange = () => getTheme() === 'system' && applyTheme('system');
  if (mq.addEventListener) mq.addEventListener('change', onChange);
}
