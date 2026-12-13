# 11 · Thành phần màn POS

> Status: **Approved** | Version: 0.4 | Cập nhật: 13/12/2026 | Mục lục: [README](README.md)
> Liên quan: [ui/pos-screen.md](../ui/pos-screen.md), [features/pos-order.md](../features/pos-order.md), [features/payment.md](../features/payment.md), [ui/printing.md](../ui/printing.md)

## Bố cục

**CMP-P-01 — Khung POS** (`.pos`): `lưới món (co giãn) · [sidebar Chặt xong] · giỏ hàng 360px`, cách nhau 16px. Giỏ hàng và sidebar dính khi cuộn (`position: sticky`). Điểm ngắt theo [LAY-06](05-layout-spacing.md).

## Thành phần

| Mã | Component | Prototype | Quy định |
|----|-----------|-----------|----------|
| CMP-P-02 | `PosToolbar` | `.pos-tools`, `.search`, `.chips`, `.chip` | Ô tìm kiếm (42px, rộng hết hàng, 15px) ở trên; dưới là **chip danh mục** (`.chip`, bo tròn, đang chọn nền `--fg` chữ `--bg`). Tìm không dấu. Thanh màn hình POS (Bán mới, Đơn hẹn…) là Seg nằm dưới header |
| CMP-P-03 | `MenuItem` (ô món) | `.mi`, `.pill.stock`, `.pill.low` | Hàng đầu: tên (600) + **pill tồn kho góc phải** (`stock` xanh "Còn x kg" · `low` vàng · `danger` "Hết"). Dòng phụ `.st` 11px muted: trạm làm món (+ "· nhiều đơn vị"). Giá (700, màu accent, dính đáy; khoảng giá khi nhiều đơn vị). Cao tối thiểu 104px. **Không có ảnh** (X1). Hết: vô hiệu, mờ .5. Bấm: viền accent |
| CMP-P-04 | `MenuGrid` | `.menu-grid` | `repeat(auto-fill, minmax(150px, 1fr))`, gap 10px. **Bọc `memo`** (TECH-06) |
| CMP-P-05 | `ItemPickerModal` | `.modal` + `.unit-grid` + `.opt-g` | Popup chọn món: đơn vị → tùy chọn → ghi chú → số lượng → [Thêm vào giỏ] |
| CMP-P-06 | `UnitPicker` | `.unit-btn` | Lưới nút ≥ 120px, viền 2px. Tên đơn vị 15px + giá 13px accent. Đang chọn: viền accent, nền `--accent-soft`. Chạm 1 lần là chọn |
| CMP-P-07 | `OptionRow` | `.opt` | Checkbox/radio + tên + giá cộng thêm |
| CMP-P-08 | `Cart` | `.cart`, `.cart-h`, `.cart-lines`, `.cart-f` | 3 phần: đầu (số đơn, kênh bán), danh sách món (cuộn), chân (tổng + nút). Cao tối đa `100vh − 100px` |
| CMP-P-09 | `OrderTypePills` | `.ch-pill` | Nhãn "LOẠI ĐƠN" + pill bo tròn viền 1.5px: **Bán nhanh / Mở bàn / Đặt trước / Giao hàng**, xuống dòng khi hẹp. Cao ≥ 42px. Đang chọn: nền accent |
| CMP-P-10 | `DineInCheck` | `.dinein-check` | 1 ô tích "Ăn tại chỗ (trả trước, tự đến quầy nhận)" 12.5px muted, dưới hàng loại đơn |
| CMP-P-11 | `CartLine` | `.line` | Tên (600) + tùy chọn/ghi chú (12.5px muted) + thành tiền căn phải + `QtyStepper`. Nút hủy món nhỏ (34px) |
| CMP-P-12 | `CartTotals` | `.tot`, `.tot.big` | Tạm tính → KM → Điểm → **Tổng** (20px, Lexend 700). Dưới cùng 2 nút chia đôi: [Xóa đơn] (`.btn.danger`) · [Thanh toán] (`.btn.primary`) |
| CMP-P-13 | `PaymentModal` | `.paym`, `.quick`, `.qr` | 3 nút phương thức; tiền mặt có nút mệnh giá nhanh và tiền thừa; QR 180×180 |
| CMP-P-14 | `PinPad` | `.lg-pin`, `.lg-dots`, `.lg-pad` | 5 chấm PIN 14px (PIN 5 số); tự gửi khi nhập đủ 5 số; phím 3 cột 76×54px, chữ 19px. Dùng cho đăng nhập và PIN QL duyệt |
| CMP-P-15 | `PrintCard` | `.print-card`, `.rc-prog` | Thẻ góc trên phải, rộng 300px: "Đang in… / Đã in xong" + [Xem hóa đơn] [In lại]. Lỗi: thẻ đỏ + [Thử lại]. Tự ẩn 5s ([payment.md](../features/payment.md)). Thanh tiến trình dùng `scaleX` (LAY-09) |
| CMP-P-16 | `ReadySidebar` | `.ready-sidebar`, `.ri`, `.rc-dot` | Danh sách "Chặt xong": mở 220px (số đơn, món, nút [Đã giao]) / thu gọn 48px (chỉ ô số 32px). Badge đếm đỏ. Dưới 900px chuyển thành hàng ngang cuộn được |
| CMP-P-17 | `ReceiptPreview` | `.paper` | Xem trước hóa đơn 300px, font monospace, nền `--paper`. Số thứ tự 32px |
| CMP-P-18 | `CustomerMiniPreview` | `.cust-float` | Xem trước màn khách thu nhỏ 200px góc dưới trái, mờ .85. Ẩn dưới 900px |
| CMP-P-19 | `PreorderCard`, `TableCard` | `.pre-card`, `.tb-card` | Thẻ đơn hẹn / bàn: tiêu đề Lexend 700 + pill trạng thái |
| CMP-P-20 | `TableGrid` | `.table-grid`, `.table-btn` | Ô bàn ≥ 80px, viền 2px. Trống · đang dùng (accent) · có món chờ giao (warn) |
| CMP-P-21 | `ReadyNotice` | `.notif` | Dải báo "Số XX chặt xong" nền `--accent-soft` + âm báo |

## Quy định hành vi

**CMP-P-22 — Không chặn bán:** sau khi xác nhận thu tiền, giỏ hàng trống ngay và POS sẵn sàng cho đơn mới. In và đồng bộ chạy ngầm (TECH-10).

**CMP-P-23 — Âm báo:** 1 file ≤ 20 KB, tải sẵn bằng Web Audio API. Bật/tắt trong Cài đặt.

## Lịch sử thay đổi

| Version | Ngày | Nội dung |
|---------|------|----------|
| 0.1 | 12/12/2026 | Lấy từ prototype |
| 0.2 | 12/12/2026 | Chủ dự án duyệt: theo đề xuất D1–D4, X1–X5; D5 đổi sang Tailwind CSS |
| 0.3 | 12/12/2026 | PIN đổi thành 5 số (theo yêu cầu chủ dự án) |
| 0.4 | 13/12/2026 | Chủ dự án duyệt làm giống prototype: chip danh mục, pill tồn kho trên ô món, tên loại đơn, nút Thanh toán |
