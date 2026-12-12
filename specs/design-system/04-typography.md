# 04 · Chữ & Định dạng số

> Status: **Approved** | Version: 0.2 | Cập nhật: 12/12/2026 | Mục lục: [README](README.md)
> Nguồn: `--f-display`, `--f-body` và cỡ chữ trong prototype.

## Font

**TYP-01 — Hai font:**

| Token | Font | Độ đậm dùng | Dùng cho |
|-------|------|-------------|----------|
| `--f-body` | **Be Vietnam Pro**, dự phòng `system-ui, -apple-system, "Segoe UI", sans-serif` | 400 · 500 · 600 · 700 | Chữ thường, nút, bảng |
| `--f-display` | **Lexend**, dự phòng Be Vietnam Pro | 600 · 700 | Tiêu đề, số lớn (tổng tiền, KPI, số thứ tự) |
| *(in)* | `ui-monospace, "Cascadia Mono", Consolas, "Courier New", monospace` | — | Xem trước hóa đơn (`.paper`) |

> ⚠ **Điều chỉnh so với prototype (D1, đã duyệt):** prototype tải font từ Google Fonts. Bản thật **tự host** trong `src/design-system/fonts/`:
> - Chỉ lấy bộ ký tự `latin` + `vietnamese`, định dạng woff2.
> - Chỉ lấy các độ đậm đang dùng: Be Vietnam Pro 400/600/700, Lexend 600/700. Độ đậm 500 thay bằng 400 hoặc 600. Tổng ~110 KB.
> - `font-display: swap`, cache vĩnh viễn bằng service worker. Không phụ thuộc mạng ngoài, mất mạng vẫn đúng font.

**TYP-02 — Số thẳng cột:** `font-variant-numeric: tabular-nums` cho toàn trang, như prototype.

## Cỡ chữ

**TYP-03 — Thang cỡ chữ** (lấy từ prototype; cỡ chữ cơ bản của body là **14px**, line-height 1.45):

| Token *(mới)* | Cỡ | Font / Đậm | Dùng cho (class prototype) |
|---------------|-----|-----------|----------------------------|
| `--fs-label` | 11px, chữ HOA, giãn .06em | body 600 | Nhãn nhóm, tiêu đề cột bảng (`.label`, `th`) |
| `--fs-xs` | 12px | body | Pill, chú thích (`.pill`, `.sm`) |
| `--fs-sm` | 12.5–13px | body | Dòng phụ: tùy chọn món, ghi chú (`.line .op`) |
| `--fs-base` | 14px | body | Chữ thường |
| `--fs-md` | 15px | body 600 | Ô tìm kiếm, nút đơn vị, tiêu đề thẻ (`.search`, `.unit-btn .up`) |
| `--fs-lg` | 17px | display 700 | Tên quán, tiêu đề popup (`.brand h1`, `.modal-h h3`) |
| `--fs-xl` | 20px | display 700 | Thành tiền giỏ hàng (`.tot.big`) |
| `--fs-2xl` | 22–24px | display 700 | Số KPI, tồn kho (`.kpi .v`, `.sk-qty`) |
| `--fs-3xl` | 28px | display 700 | Ô số trên bảng gọi số (`.qb-tile`) |
| `--fs-4xl` | 36–40px | display 700 | Tổng tiền màn khách, đếm số (`.cm-total`, `.qb-count`) |

**TYP-04 — Cỡ chữ tối thiểu:**
- POS và màn khách: **≥ 12px**. Chữ 10.5–11px trong prototype (`.rc-dot` bên cạnh…) chỉ dùng cho nhãn chữ HOA.
- Màn khách nhìn từ xa 1–2 m: tên món ≥ 17px, tổng tiền ≥ 36px (như prototype).

## Định dạng tiền & số

**TYP-05 — Định dạng:**

| Vị trí | Định dạng | Ví dụ |
|--------|-----------|-------|
| Ô món, giỏ hàng, màn khách | Đầy đủ, dấu chấm phân cách | `165.000` |
| Tổng tiền, tiền thừa, hóa đơn in | Đầy đủ + `₫` | `194.400₫` |
| KPI Quản lý (số lớn) | Rút gọn | `12,5tr` · `143k` |
| Khối lượng | Tối đa 1 chữ số thập phân, dấu phẩy | `3,5 kg` · `3 lạng` |

**TYP-06 — Một hàm dùng chung:** `formatMoney()` và `formatWeight()` trong `format.ts`. Đối tượng `Intl.NumberFormat('vi-VN')` chỉ tạo **1 lần** và dùng lại.

## Lịch sử thay đổi

| Version | Ngày | Nội dung |
|---------|------|----------|
| 0.1 | 12/12/2026 | Lấy từ prototype; đề xuất tự host font |
| 0.2 | 12/12/2026 | Chủ dự án duyệt: theo đề xuất D1–D4, X1–X5; D5 đổi sang Tailwind CSS |
