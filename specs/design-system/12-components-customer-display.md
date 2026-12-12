# 12 · Thành phần Màn hình khách

> Status: **Approved** | Version: 0.2 | Cập nhật: 12/12/2026 | Mục lục: [README](README.md)
> Liên quan: [ui/customer-display.md](../ui/customer-display.md). Chạy trên tablet cũ RAM 2GB ([PERF-01](01-devices-performance.md)).

| Mã | Component | Prototype | Quy định |
|----|-----------|-----------|----------|
| CMP-C-01 | `CustomerMirror` | `.cm`, `.cm-brand`, `.cm-order` | Logo 52px + tên quán 26px. Danh sách món rộng tối đa 520px |
| CMP-C-02 | `MirrorLine` | `.cm-item` | Số lượng (18px accent) · tên (17px) · giá (17px Lexend) |
| CMP-C-03 | `MirrorTotal` | `.cm-summary`, `.cm-total` | Kẻ trên 2px `--fg`; giảm giá 15px muted; **tổng 36px accent** |
| CMP-C-04 | `QRBlock` | `.cm-qr` | QR 160px nền trắng + chú thích 13px. Dùng cho VietQR và Zalo OA |
| CMP-C-05 | `QueueBoard` | `.qb`, `.qb-col`, `.qb-tile` | 2 cột: **Đang chuẩn bị** (warn) / **Mời nhận món** (accent). Tiêu đề 22px, đếm 40px. Ô số 28px, rộng ≥ 110px, viền trái 4px theo màu cột. ≤ 520px thành 1 cột |
| CMP-C-06 | `WelcomeScreen` | `.cm-welcome` | Lời chào 36px + mô tả 18px muted |
| CMP-C-07 | `ThankYouScreen` | — | Theo [ui/customer-display.md](../ui/customer-display.md): cảm ơn, +điểm, số thứ tự; khách mới hiện QR Zalo to |

## ⚠ Điều chỉnh so với prototype (D3 — đã duyệt)

**CMP-C-08 — Bỏ hiệu ứng tốn tài nguyên** trên tablet cũ:

| Prototype | Vấn đề | Cách làm |
|-----------|--------|---------|
| `.qb-tile.pulse`: bóng nhấp nháy **lặp vô hạn** (`qbPulse 2s infinite`) | Vẽ lại liên tục cả ngày → nóng máy, giật | Nhấp nháy **3 lần rồi dừng**, sau đó giữ viền accent 3px tĩnh |
| `.qb-tile`: hiệu ứng nảy `cubic-bezier(.34,1.56,.64,1)` | Nhẹ, chấp nhận được | Giữ, đổi thành `ease-out` `.2s` |
| `.cm-welcome h2`: chữ gradient (`background-clip: text`) | Tốn vẽ, chữ kém rõ trên màn cũ | Chữ màu `--accent` đơn sắc |
| `.cm`, `.qb-col`: nền gradient | Vẽ 1 lần, không đáng kể | Giữ |
| `.cm-item`: hiệu ứng trượt mỗi dòng mới | Chỉ chạy khi thêm món | Giữ, chỉ dùng `transform`/`opacity` |

**CMP-C-09 — Kết nối:** tự kết nối lại khi mất mạng. Khi đang mất kết nối, hiện chấm trạng thái nhỏ ở góc (không che nội dung).

## Lịch sử thay đổi

| Version | Ngày | Nội dung |
|---------|------|----------|
| 0.1 | 12/12/2026 | Lấy từ prototype; đề xuất giảm hiệu ứng |
| 0.2 | 12/12/2026 | Chủ dự án duyệt: theo đề xuất D1–D4, X1–X5; D5 đổi sang Tailwind CSS |
