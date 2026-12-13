# Màn hình POS

> Status: Draft | Version: 0.2 | Cập nhật: 13/12/2026 | Priority: P0 | Depends on: features/pos-order.md, features/payment.md
> Giao diện chi tiết (màu, cỡ chữ, component): [design-system/11-components-pos.md](../design-system/11-components-pos.md)

## Layout tổng quan (tablet landscape)

```
┌─────────────────────────────────────────────────────────────────┐
│ [QQ] Tên quán            Máy in · Ca sáng · [Hà · Đổi người] ⚙ │
├─────────────────────────────────────────────────────────────────┤
│ (Bán mới)(Đơn hẹn 1)(Bàn đang mở 2)(Hóa đơn đã thu)(Ca của tôi) │
├──────────────────────────────────┬──────────────────────────────┤
│ 🔍 Tìm món… (rộng hết hàng)      │ Đơn mới · Bán nhanh          │
│ (Tất cả)(Quay nướng)(Cơm/Bún)…   │ LOẠI ĐƠN                     │
│                                  │ (Bán nhanh)(Mở bàn)          │
│ ┌──────────────┐ ┌──────────────┐│ (Đặt trước)(Giao hàng)       │
│ │Vịt quay [Còn │ │Gà quay [Còn  ││ ☐ Ăn tại chỗ (trả trước,…)   │
│ │      13,2 kg]│ │      5,6 kg] ││ ──────────────────────────── │
│ │Chặt/Đóng gói ││ │…             ││  Vịt quay 1/2    165.000     │
│ │· nhiều đơn vị││ │              ││  ─────────────────────────── │
│ │65.000–650.000││ │              ││  Tạm tính         216.000    │
│ └──────────────┘ └──────────────┘│  [🏷 Tích điểm?]             │
│                                  │  Tổng            194.400₫    │
│                                  │  [Xóa đơn]  [Thanh toán]     │
└──────────────────────────────────┴──────────────────────────────┘
```

Khi có đơn chặt xong, giữa lưới món và giỏ hàng hiện thêm **sidebar "Chặt xong"**: rộng 220px khi mở, thu gọn còn 48px (chỉ hiện số). Xem CMP-P-16.

## Header

| Phần tử | Mô tả |
|---------|-------|
| Logo + Tên quán | Brand: ô logo 32px chữ "QQ" + tên quán |
| Trạng thái máy in | Pill vàng khi máy in chưa sẵn sàng |
| Ca hiện tại | "Ca sáng" / "Ca chiều" |
| NV đang đăng nhập | Nút "Tên · Đổi người" |
| Cài đặt ⚙ | Menu: Sổ chi, Ca của tôi, Kho |

**Thanh màn hình** (dưới header, kiểu segmented): Bán mới · Đơn hẹn (n) · Bàn đang mở (n) · Hóa đơn đã thu · Ca của tôi. Số (n) là badge đếm.

## Menu Grid (bên trái, co giãn theo phần còn lại)

- Ô tìm món ở trên cùng (rộng hết hàng), dưới là **chip danh mục** (Tất cả, Quay nướng, Cơm/Bún, Món phụ, Đồ uống); chip đang chọn nền đậm
- Grid tự chia cột, mỗi ô rộng tối thiểu 150px (130px ở màn 700–900px)
- Mỗi ô: Tên + **pill tồn kho góc phải** + dòng phụ (trạm làm món, thêm "· nhiều đơn vị" nếu có nhiều đơn vị) + giá (khoảng giá nếu nhiều đơn vị). **Không có ảnh món**
- Pill tồn kho: xanh "Còn x kg" khi đủ bán · vàng "Còn x kg" khi sắp hết · đỏ "Hết" khi hết. Món không trừ kho thì không có pill
- Món "Hết" → mờ, không bấm được
- Vuốt ngang chuyển danh mục
- Thanh tìm kiếm: bỏ dấu, tìm mờ

### Khi bấm món:
- Món không có tùy chọn → thêm vào giỏ luôn (đơn vị mặc định)
- Món có nhiều đơn vị / tùy chọn → popup chọn:
  - Đơn vị: 1/2 con / 1/4 con / nguyên con / 100g
  - Tùy chọn: đầu, chân, nước chấm
  - Ghi chú: "Chặt nhỏ", "Để riêng nước"
  - Số lượng: +/−
  - [Thêm vào giỏ]

## Giỏ hàng (bên phải, rộng cố định 360px)

- Tiêu đề: "Đơn mới · <loại đơn>" (số thứ tự đơn cấp khi thu tiền)
- Nhãn "LOẠI ĐƠN" + pill chọn loại: **Bán nhanh / Mở bàn / Đặt trước / Giao hàng**; Bán nhanh có ô tích "Ăn tại chỗ (trả trước, tự đến quầy nhận)"
- Danh sách món: tên, đơn vị, tùy chọn, giá
- Vuốt trái xóa món (chưa gửi bếp)
- Bấm giữ → sửa ghi chú / số lượng
- Tạm tính → KM → Điểm → Thành tiền
- Nút tích điểm (nhập SĐT)
- Hàng nút cuối: [Xóa đơn] (viền, chữ đỏ) và [Thanh toán] (primary, nổi bật) chia đôi hàng

## Chuyển màn hình

- Dùng thanh màn hình dưới header (xem Header): Bán mới, Đơn hẹn (badge đếm), Bàn đang mở (badge đếm), Hóa đơn đã thu, Ca của tôi
- Bấm → chuyển view

## Responsive

| Thiết bị | Layout |
|----------|--------|
| Màn ≥ 901px (tablet 10"+ ngang) | Menu + [sidebar Chặt xong] + Giỏ 360px |
| Màn 700–900px | Menu + Giỏ 300px; sidebar Chặt xong thành hàng ngang |
| Màn < 700px (tablet dọc) | Menu trên, Giỏ dưới (scroll) |
| Điện thoại | Không khuyến khích, nhưng hoạt động 1 cột |

## Dark mode

- Mặc định: Light
- Cài đặt có 3 lựa chọn: Sáng / Tối / Theo máy
- Màu lấy từ CSS variables, dùng qua Tailwind. Xem [design-system/03-colors.md](../design-system/03-colors.md)

## Lịch sử thay đổi

| Version | Ngày | Nội dung |
|---------|------|----------|
| 0.1 | 12/12/2026 | Bản đầu |
| 0.2 | 13/12/2026 | Chủ dự án duyệt làm giống prototype: thanh màn hình dưới header, chip danh mục dưới ô tìm, pill tồn kho trên từng ô món, loại đơn "Bán nhanh / Mở bàn / Đặt trước / Giao hàng", nút "Thanh toán" cạnh "Xóa đơn" |
