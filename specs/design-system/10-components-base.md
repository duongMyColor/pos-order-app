# 10 · Thành phần cơ bản

> Status: **Approved** | Version: 0.2 | Cập nhật: 12/12/2026 | Mục lục: [README](README.md)
> Dùng chung cho cả 3 ứng dụng. Cột "Prototype" là class gốc dùng để đối chiếu.

**CMP-B-00 — Yêu cầu chung:** mỗi component có đủ trạng thái thường / hover / bấm / vô hiệu (`:disabled`, `opacity .45–.5`) / focus (`:focus-visible` viền 2px `--accent`), ở cả Light và Dark.

| Mã | Component | Prototype | Biến thể & quy định |
|----|-----------|-----------|---------------------|
| CMP-B-01 | `Button` | `.btn` | `default` (nền surface, viền line) · `primary` (nền accent) · `ghost` (trong suốt) · `danger` (chữ đỏ) · `block` (rộng hết) · `sm` (36px, chỉ Quản lý). Bo `8px`, chữ 600 |
| CMP-B-02 | `Tabs` | `.tabs`, `.tab` | Nền `--surface-2`, tab chọn nền surface + bóng. Có badge đếm đỏ (`.cnt`). Cuộn ngang khi chật |
| CMP-B-03 | `SegmentedControl` | `.seg` | Chọn 1 trong vài lựa chọn (`aria-pressed`). Cao ≥ 42px trên POS |
| CMP-B-04 | `Chip` | `.chip` | Bộ lọc, điều hướng Quản lý. Đang chọn: nền `--fg`, chữ `--bg` |
| CMP-B-05 | `Pill` | `.pill` | Nhãn trạng thái theo [CLR-03](03-colors.md): `new` · `cooking` · `ready` · `served` · `danger` · `low` · `stock` |
| CMP-B-06 | `CountBadge` | `.cnt`, `.n`, `.rh-badge` | Số đếm tròn, nền `--danger`, chữ trắng 11px |
| CMP-B-07 | `Field` (TextField, Select, Textarea) | `.field` | Nhãn trên, ô bo 8px. Ô số (`input.num`) căn phải |
| CMP-B-08 | `QtyStepper` | `.qty` | Nút −/+ ; trong giỏ hàng 40×40px |
| CMP-B-09 | `Switch` | `.switch` | 40×22px, bật = nền accent. Dùng cho Bật/Tắt (hết món, tự in…) |
| CMP-B-10 | `Modal` | `.overlay`, `.modal` | Rộng 440px (`.wide` 680px), cao tối đa 90vh. Gồm 3 phần header/body/footer. Nền mờ `--overlay`, **không dùng blur** |
| CMP-B-11 | `Toast` | `.toasts`, `.toast` | Góc dưới phải, nền `--fg` chữ `--bg`. Tự ẩn |
| CMP-B-12 | `EmptyState` | `.empty` | Chữ muted căn giữa |
| CMP-B-13 | `WhyHint` | `details.why`, `.why-i` | Nút "Vì sao?" mở giải thích, nền `--info-soft`. Dùng `<details>` (không cần JS) |
| CMP-B-14 | `UndoBar` | `.undo-bar` | Dải vàng "Đã xóa … [Hoàn tác]" |
| CMP-B-15 | `InfoBox` | `.infobox`, `.k-help`, `.lg-hint` | Hộp ghi chú nền `--surface-2` hoặc `--info-soft` |
| CMP-B-16 | `Checklist` | `.qt-chk`, `.ock-i` | Ô tích 20–22px; mục đã xong gạch ngang + muted |
| CMP-B-17 | `Appbar` | `.appbar`, `.brand`, `.logo` | Dính trên cùng, logo 32px nền accent, tên quán 17px |

**CMP-B-18 — Truy cập bàn phím & đọc màn hình:** dùng đúng thẻ HTML (`button`, `details`) và `aria-pressed` / `aria-selected` / `aria-checked`, như prototype.

## Lịch sử thay đổi

| Version | Ngày | Nội dung |
|---------|------|----------|
| 0.1 | 12/12/2026 | Lấy từ prototype |
| 0.2 | 12/12/2026 | Chủ dự án duyệt: theo đề xuất D1–D4, X1–X5; D5 đổi sang Tailwind CSS |
