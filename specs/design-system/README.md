# Design System — Mục lục

> Status: **Approved** | Version: 0.3 | Cập nhật: 12/12/2026
> Nguồn thiết kế: Prototype artifact **"Quán Quay POS"** (https://claude.ai/artifact/8hq95768yxmMvRZFiK57oE)

Bộ spec này quy định **giao diện dùng chung** và **công nghệ frontend** cho 3 ứng dụng: POS (quầy), Màn hình khách, Quản lý.

**Nguyên tắc số 1:** máy POS cấu hình thấp vẫn phải chạy mượt cả ca 8–10 tiếng. Giao diện lấy theo prototype. Chỗ nào prototype tốn tài nguyên trên máy yếu thì được ghi là **"⚠ Điều chỉnh so với prototype"**. Các điều chỉnh này đã được chủ dự án duyệt ngày 12/12/2026.

## Danh sách file

| # | File | Nội dung | Mã quy tắc |
|---|------|----------|-----------|
| 1 | [01-devices-performance.md](01-devices-performance.md) | Thiết bị tối thiểu, ngân sách hiệu năng, checklist nghiệm thu | `PERF-xx` |
| 2 | [02-tech-stack.md](02-tech-stack.md) | Công nghệ dùng / cấm dùng, cấu trúc thư mục, quy tắc code cho máy yếu | `TECH-xx` |
| 3 | [03-colors.md](03-colors.md) | Bảng màu light/dark, màu trạng thái, quy tắc tương phản | `CLR-xx` |
| 4 | [04-typography.md](04-typography.md) | Font, cỡ chữ, định dạng tiền/số | `TYP-xx` |
| 5 | [05-layout-spacing.md](05-layout-spacing.md) | Khoảng cách, bo góc, bóng, kích thước chạm, điểm ngắt, chuyển động | `LAY-xx` |
| 6 | [10-components-base.md](10-components-base.md) | Thành phần cơ bản: nút, tab, chip, pill, ô nhập, popup, toast | `CMP-B-xx` |
| 7 | [11-components-pos.md](11-components-pos.md) | Thành phần màn POS: ô món, giỏ hàng, thanh toán, thẻ in, sidebar Chặt xong | `CMP-P-xx` |
| 8 | [12-components-customer-display.md](12-components-customer-display.md) | Màn hình khách: mirror, bảng gọi số, QR | `CMP-C-xx` |
| 9 | [13-components-management.md](13-components-management.md) | Màn Quản lý: KPI, cảnh báo, duyệt, kho, bảng, biểu đồ, đăng nhập | `CMP-M-xx` |

## Cách kiểm soát

- **Mỗi quy tắc có mã riêng** (ví dụ `CLR-03`, `CMP-P-02`). Code review, commit và PR ghi mã quy tắc liên quan. Ví dụ: `feat(pos): ô món theo CMP-P-01`.
- **Mỗi file có header** gồm Status, Version, ngày cập nhật. Khi sửa file: tăng version và ghi vào mục *Lịch sử thay đổi* ở cuối file đó.
- **Tên token giữ theo prototype** (`--accent`, `--surface-2`…), Tailwind dùng cùng tên (`bg-accent`, `bg-surface-2`). Bảng component có cột "Prototype" ghi class gốc (`.mi`, `.pill`…) để đối chiếu.
- Sửa spec phải theo quy tắc trong [CLAUDE.md](../../CLAUDE.md): đề xuất trước, chủ dự án duyệt rồi mới sửa.

## Quyết định đã chốt (12/12/2026)

| # | Câu hỏi | Quyết định | File |
|---|---------|-----------|------|
| D1 | Font Be Vietnam Pro + Lexend đang tải từ Google Fonts | ✅ **Tự host**, chỉ lấy bộ chữ tiếng Việt, 5 file woff2 (~110 KB, tải 1 lần rồi cache) | [04](04-typography.md) |
| D2 | Prototype dùng `color-mix()` (cần Chrome ≥ 111) | ✅ Bỏ `color-mix()`, thay bằng token có sẵn | [02](02-tech-stack.md) |
| D3 | Hiệu ứng màn khách: chữ gradient, ô số nhấp nháy liên tục, hiệu ứng nảy | ✅ Đơn giản hóa theo CMP-C-08 | [12](12-components-customer-display.md) |
| D4 | Giao diện mặc định sáng hay tối | ✅ Mặc định **Light**; Cài đặt có Sáng / Tối / Theo máy | [03](03-colors.md) |
| D5 | Styling: CSS Modules hay Tailwind | ✅ **Tailwind CSS v3.4** + CSS variables (v3.4 vì v4 cần Chrome ≥ 111) | [02](02-tech-stack.md) |
| D6 | Máy POS thực tế quán sẽ dùng | ✅ **Chưa chốt máy → phải tương thích mọi thiết bị phổ biến** (Android, iPad, Windows, máy POS liền khối, điện thoại, TV) | [01](01-devices-performance.md) |

## Chỗ prototype khác spec cũ (đã chốt theo prototype)

| # | Spec cũ | Đã chốt | Đã cập nhật |
|---|---------|---------|-------------|
| X1 | Ô món có **Hình** + Tên + Giá | Ô món **không có ảnh**: Tên + Giá + dòng tồn kho | [ui/pos-screen.md](../ui/pos-screen.md) |
| X2 | Lưới món ~60% · Giỏ ~40% | Giỏ **cố định 360px** (300px ở 700–900px) + sidebar "Chặt xong" 220px / thu gọn 48px | [ui/pos-screen.md](../ui/pos-screen.md) |
| X3 | Quản lý có **sidebar dọc** bên trái | Thanh **chip ngang** cuộn được | [ui/management-panel.md](../ui/management-panel.md) |
| X4 | Dark mode | Theo D4 | [ui/pos-screen.md](../ui/pos-screen.md), [ui/management-panel.md](../ui/management-panel.md) |
| X5 | Bảng công nghệ chưa có thư viện frontend | Bổ sung theo [02-tech-stack.md](02-tech-stack.md) | [DESIGN.md](../DESIGN.md) mục 5 |

## Lịch sử thay đổi

| Version | Ngày | Nội dung |
|---------|------|----------|
| 0.1 | 12/12/2026 | Bản nháp đầu, lấy token và thành phần từ prototype |
| 0.2 | 12/12/2026 | Chủ dự án duyệt: theo đề xuất D1–D4, X1–X5; D5 đổi sang Tailwind CSS |
| 0.3 | 12/12/2026 | D6: chưa chốt thiết bị → phải tương thích mọi thiết bị phổ biến |
