/** TECH-13: Tailwind v3.4, chỉ ánh xạ token (CSS variables) sang class — không chứa mã màu. */
import type { Config } from 'tailwindcss';

export default {
  content: ['./index.html', './pos/index.html', './display/index.html', './manage/index.html', './src/**/*.{ts,tsx}'],
  future: { hoverOnlyWhenSupported: true },
  darkMode: ['selector', '[data-theme="dark"]'],
  theme: {
    extend: {
      colors: {
        bg: 'var(--bg)',
        surface: 'var(--surface)',
        'surface-2': 'var(--surface-2)',
        line: 'var(--line)',
        fg: 'var(--fg)',
        muted: 'var(--muted)',
        accent: { DEFAULT: 'var(--accent)', fg: 'var(--accent-fg)', soft: 'var(--accent-soft)' },
        warn: { DEFAULT: 'var(--warn)', soft: 'var(--warn-soft)' },
        danger: { DEFAULT: 'var(--danger)', soft: 'var(--danger-soft)' },
        info: { DEFAULT: 'var(--info)', soft: 'var(--info-soft)' },
        paper: { DEFAULT: 'var(--paper)', fg: 'var(--paper-fg)', muted: 'var(--paper-muted)' },
        overlay: 'var(--overlay)',
      },
      fontFamily: { body: 'var(--f-body)', display: 'var(--f-display)', mono: 'var(--f-mono)' },
      borderRadius: { sm: '6px', btn: '8px', DEFAULT: '10px', lg: '14px' },
      boxShadow: { DEFAULT: 'var(--shadow)' },
      fontSize: {
        label: ['11px', { letterSpacing: '.06em' }],
        xs: '12px',
        sm: '12.5px',
        base: '14px',
        md: '15px',
        lg: '17px',
        xl: '20px',
        '2xl': '24px',
        '3xl': '28px',
        '4xl': '36px',
        '5xl': '40px',
      },
    },
  },
  plugins: [],
} satisfies Config;
