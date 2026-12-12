# 02 · Công nghệ Frontend

> Status: **Approved** | Version: 0.3 | Cập nhật: 12/12/2026 | Mục lục: [README](README.md)

Giữ đúng hướng [DESIGN.md](../DESIGN.md) mục 5: **React + TypeScript + Vite, PWA, 1 codebase**. File này chọn thư viện cụ thể theo tiêu chí nhẹ, nhanh và chạy tốt trên máy yếu.

## Công nghệ dùng

**TECH-01 — Danh sách thư viện:**

| Hạng mục | Chọn dùng | Gzip | Lý do |
|----------|-----------|------|-------|
| UI | **React 19 + TypeScript** | ~60 KB | Đã chốt trong DESIGN.md |
| Build | **Vite**, 3 entry: `pos`, `customer-display`, `manage` | — | POS không phải tải code Quản lý |
| Styling | **Tailwind CSS v3.4** + CSS variables (D5, xem TECH-13) | ~15–25 KB CSS | Biên dịch ra CSS tĩnh, không tốn xử lý lúc chạy; chỉ giữ class thực sự dùng |
| Ghép class | **clsx** | < 1 KB | Ghép class theo biến thể/trạng thái |
| Thành phần UI | **Tự xây** theo file 10–13 | — | Không dùng bộ UI có sẵn (nặng 100–300 KB) |
| State giỏ hàng / giao diện | **Zustand** | ~1 KB | Selector → chỉ phần thay đổi mới render lại |
| Dữ liệu server (Quản lý) | **TanStack Query** | ~13 KB | Cache, tự làm mới; chỉ dùng ở Quản lý |
| Offline | **Dexie** (IndexedDB) | ~27 KB | Hàng đợi đơn offline (DESIGN.md 4.10) |
| Realtime | **partysocket** | ~3 KB | WebSocket tự kết nối lại, nối tới Durable Object ([backend/05-realtime.md](../backend/05-realtime.md)) |
| Router | **wouter** | ~2 KB | Mỗi ứng dụng ít route |
| Danh sách dài | **@tanstack/react-virtual** | ~5 KB | Sổ sách, nhật ký, lịch sử đơn |
| Biểu đồ | **Vẽ bằng CSS** như prototype (`.bar-row`, `.hourly-wrap`, `.rp-bars`) | 0 KB | Prototype chỉ dùng biểu đồ cột/thanh, không cần thư viện |
| Mã QR | **qrcode-generator** | ~8 KB | VietQR, QR Zalo OA (vẽ canvas như prototype) |
| Icon | Emoji/ký tự như prototype; nếu cần icon thì **lucide-react** import từng cái | < 1 KB/icon | — |
| PWA | **vite-plugin-pwa** (Workbox) | — | Cache app + font, mở được khi mất mạng |
| Số / ngày | **Intl** của trình duyệt | 0 KB | — |

**TECH-02 — Build target** theo trình duyệt tối thiểu ở [PERF-01](01-devices-performance.md):

- Vite `build.target`: `['chrome87', 'edge88', 'safari14', 'firefox90']`.
- `browserslist` trong `package.json`: `chrome >= 87, edge >= 88, safari >= 14.5, ios_saf >= 14.5, samsung >= 14, firefox >= 90`. Autoprefixer dùng danh sách này để thêm tiền tố CSS.

**TECH-03 — Tính năng CSS cần tránh** vì trình duyệt tối thiểu chưa hỗ trợ:

| Tính năng | Cần | Prototype dùng ở | Thay bằng |
|-----------|-----|------------------|-----------|
| `color-mix()` | Chrome 111, Safari 16.2 | `.bk .muted` | Dùng `--muted` hoặc thêm token mới (D2) |
| `:has()` | Chrome 105, Safari 15.4 | — | Thêm class |
| CSS nesting | Chrome 112, Safari 16.5 | — | Viết phẳng |
| Tailwind **v4** | Chrome 111, Safari 16.4 | — | Dùng Tailwind **v3.4** (TECH-13) |
| `aspect-ratio` | Chrome 88, Safari 15 | — | Dùng chiều cao cố định |
| Đơn vị `dvh`, `svh` | Chrome 108, Safari 15.4 | — | Dùng `vh` |
| `:focus-visible` | Safari 15.4 | toàn trang | Được giữ: Safari cũ chỉ mất viền focus |
| `text-wrap: balance` | Chrome 114 | `h1, h2, h3` | Được giữ: trình duyệt cũ chỉ bỏ qua, không lỗi |

**TECH-16 — API JavaScript cần tránh hoặc kiểm tra trước khi dùng:**

| API | Cần | Cách làm |
|-----|-----|----------|
| `Array.prototype.at()`, `Object.hasOwn()` | Chrome 92–93, Safari 15.4 | Không dùng; viết `arr[arr.length - 1]`, `Object.prototype.hasOwnProperty.call` |
| `structuredClone()` | Chrome 98, Safari 15.4 | Không dùng |
| Web Bluetooth, WebUSB | Không có trên Safari/iPad, Firefox | **Không dùng để in.** In qua Print Bridge mạng LAN như [DESIGN.md](../DESIGN.md) mục 5 |
| Wake Lock (giữ màn hình sáng) | Chrome 84, Safari 16.4 | Dùng nếu có; không có thì hướng dẫn tắt khóa màn hình trong cài đặt máy |
| Cài PWA (Add to Home Screen) | iPad/iPhone phải thêm bằng tay qua nút Chia sẻ | Có trang hướng dẫn cài cho từng loại máy |

## Không được dùng

**TECH-04 — Danh sách cấm:**

- Bộ UI lớn: MUI, Ant Design, Chakra, Bootstrap JS.
- CSS-in-JS chạy lúc runtime: styled-components, Emotion.
- moment.js, lodash đầy đủ, jQuery, Chart.js, Recharts.
- `backdrop-filter`, `filter: blur()`, animation chạy liên tục trên POS và màn khách (xem [05](05-layout-spacing.md)).
- Video, GIF, Lottie trên POS.
- Thêm thư viện > 10 KB gzip: phải ghi lý do và được duyệt.

## Cấu trúc thư mục

**TECH-05:**

```
src/
  design-system/
    tokens.css          # Toàn bộ biến CSS (light + dark), đúng tên prototype
    base.css            # @tailwind base/components/utilities; body, focus-visible, reduced-motion
    fonts/              # woff2 tự host (TYP-01)
    components/         # Button, Pill, Modal, MenuItem, CartLine, ...
    format.ts           # formatMoney, formatWeight, formatDate
  apps/
    pos/                # entry POS
    customer-display/   # entry màn khách
    manage/             # entry Quản lý
  shared/               # store, offline (Dexie), socket, api
tailwind.config.ts      # Ánh xạ token → class Tailwind (TECH-13)
```

## Quy tắc code cho máy yếu

**TECH-06 — Tách re-render:** thêm món chỉ làm giỏ hàng render lại, không render lại lưới món. Dùng selector Zustand và `memo` cho ô món.

**TECH-07 — Không tính nặng khi render:** tổng tiền, khuyến mãi, điểm được tính trong store bằng hàm thuần.

**TECH-08 — Danh sách > 100 dòng phải ảo hóa** (`react-virtual`).

**TECH-09 — Không rò rỉ bộ nhớ:** gỡ listener socket, timer và subscription khi rời màn. Chỉ giữ đơn của ca hiện tại trong bộ nhớ; đơn cũ lưu ở IndexedDB.

**TECH-10 — Không chặn luồng chính:** in, đồng bộ offline và ghi IndexedDB chạy bất đồng bộ. POS không bao giờ chờ các việc này xong mới cho bán tiếp.

**TECH-11 — Tải lười:** màn ít dùng (Lịch sử, Sổ chi, Kho trong POS, các tab Quản lý) chỉ tải khi mở.

**TECH-12 — Dùng token, không viết mã màu cứng:** component chỉ dùng class token (`bg-surface`, `text-accent`…). Ngoại lệ là màu thẻ trong tab Hướng dẫn của prototype (`.gc-*`): chuyển thành token khi làm.

## Tailwind CSS

**TECH-13 — Phiên bản và cấu hình:**

- Dùng **Tailwind CSS v3.4**, không dùng v4. Lý do: v4 cần Chrome ≥ 111 / Safari ≥ 16.4, còn dự án phải chạy từ Chrome 87 / Safari 14.5 ([PERF-01](01-devices-performance.md)).
- Màu, font, bo góc, bóng lấy từ **CSS variables** trong `tokens.css` ([03](03-colors.md), [04](04-typography.md), [05](05-layout-spacing.md)). Tailwind chỉ ánh xạ tên token sang class, không chứa mã màu.
- Đổi Sáng/Tối bằng cách đổi biến trên `<html data-theme>` ([CLR-06](03-colors.md)). **Không cần** viết `dark:` trong component.

```ts
// tailwind.config.ts (rút gọn)
export default {
  content: ['./src/**/*.{ts,tsx}'],
  future: { hoverOnlyWhenSupported: true }, // hover chỉ áp dụng khi có chuột, tránh "dính hover" trên màn cảm ứng
  darkMode: ['selector', '[data-theme="dark"]'],
  theme: {
    extend: {
      colors: {
        bg: 'var(--bg)', surface: 'var(--surface)', 'surface-2': 'var(--surface-2)',
        line: 'var(--line)', fg: 'var(--fg)', muted: 'var(--muted)',
        accent: { DEFAULT: 'var(--accent)', fg: 'var(--accent-fg)', soft: 'var(--accent-soft)' },
        warn:   { DEFAULT: 'var(--warn)',   soft: 'var(--warn-soft)' },
        danger: { DEFAULT: 'var(--danger)', soft: 'var(--danger-soft)' },
        info:   { DEFAULT: 'var(--info)',   soft: 'var(--info-soft)' },
      },
      fontFamily: { body: 'var(--f-body)', display: 'var(--f-display)' },
      borderRadius: { sm: '6px', btn: '8px', DEFAULT: '10px', lg: '14px' },
      boxShadow: { DEFAULT: 'var(--shadow)' },
      fontSize: { label: ['11px', { letterSpacing: '.06em' }], sm: '12.5px', base: '14px', md: '15px' },
    },
  },
}
```

**TECH-14 — Cách viết class:**

| Quy tắc | Ví dụ đúng | Không được |
|---------|-----------|-----------|
| Chỉ dùng class token cho màu | `bg-accent text-accent-fg` | `bg-[#1D7349]`, `bg-green-700` |
| Khoảng cách theo thang mặc định của Tailwind (4px), khớp [LAY-01](05-layout-spacing.md) | `p-3 gap-2.5` (12px, 10px) | `p-[13px]` |
| Không dùng hệ số mờ trên màu token (không hoạt động với biến hex) | `bg-accent-soft` | `bg-accent/20` |
| Biến thể của component gom trong 1 object, ghép bằng `clsx` | `variants.primary` | Lặp lại chuỗi class dài ở nhiều nơi |
| Hạn chế `@apply`: chỉ dùng cho style nền (body, bảng, `.paper` hóa đơn) | — | `@apply` để dựng cả component |
| Giá trị tùy ý `[...]` chỉ khi không có token, và ghi chú lý do | `grid-cols-[minmax(0,1fr)_360px]` (khung POS) | — |

**TECH-15 — Đối chiếu với prototype:** cột "Prototype" trong các file 10–13 ghi class gốc (`.mi`, `.pill`…) để so sánh giao diện. Khi code, chuyển CSS của class đó thành class Tailwind tương ứng trong component.

## Lịch sử thay đổi

| Version | Ngày | Nội dung |
|---------|------|----------|
| 0.1 | 12/12/2026 | Bản nháp đầu |
| 0.2 | 12/12/2026 | Chủ dự án duyệt: theo đề xuất D1–D4, X1–X5; D5 đổi sang Tailwind CSS |
| 0.3 | 12/12/2026 | D6: chưa chốt thiết bị → phải tương thích mọi thiết bị phổ biến |
