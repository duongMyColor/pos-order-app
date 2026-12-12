# Màn hình POS

> Status: Draft | Priority: P0 | Depends on: features/pos-order.md, features/payment.md
> Giao diện chi tiết (màu, cỡ chữ, component): [design-system/11-components-pos.md](../design-system/11-components-pos.md)

## Layout tổng quan (tablet landscape)

```
┌─────────────────────────────────────────────────────────────────┐
│ Header: Logo │ Tên quán │ [NV: Hoa] │ Ca sáng │ Két: 4.2M │ ⚙ │
├──────────────────────────────────┬──────────────────────────────┤
│          MENU GRID               │        GIỎ HÀNG              │
│                                  │                              │
│  [Tab: Vịt] [Gà] [Heo] [Phụ]   │  #45 — Quầy / Mang về       │
│                                  │                              │
│  ┌─────┐ ┌─────┐ ┌─────┐       │  Vịt quay 1/2    165.000    │
│  │ Vịt │ │ Gà  │ │ Heo │       │   + Đầu vịt       20.000    │
│  │ 1/2 │ │ 1/2 │ │100g │       │  Cơm trắng x2     16.000    │
│  │165k │ │130k │ │ 32k │       │  Nước ngọt         15.000    │
│  └─────┘ └─────┘ └─────┘       │  ─────────────────────────── │
│  ┌─────┐ ┌─────┐ ┌─────┐       │  Tạm tính         216.000    │
│  │ Cơm │ │Nước │ │Nước │       │  KM: -10%         -21.600    │
│  │  8k │ │ 15k │ │ 10k │       │  Thành tiền       194.400    │
│  └─────┘ └─────┘ └─────┘       │                              │
│                                  │  [Tích điểm: 0947...] 568đ │
│  🔍 Tìm món...                  │                              │
│                                  │  [THU TIỀN]  [XÓA ĐƠN]     │
├──────────────────────────────────┴──────────────────────────────┤
│ Footer: [Đơn hẹn (3)] [Bàn (2/8)] [Giao hàng (1)]            │
└─────────────────────────────────────────────────────────────────┘
```

Khi có đơn chặt xong, giữa lưới món và giỏ hàng hiện thêm **sidebar "Chặt xong"**: rộng 220px khi mở, thu gọn còn 48px (chỉ hiện số). Xem CMP-P-16.

## Header

| Phần tử | Mô tả |
|---------|-------|
| Logo + Tên quán | Brand |
| NV đang đăng nhập | Tên + nút "Đổi người" |
| Ca hiện tại | "Ca sáng" / "Ca chiều" |
| Két hiện tại | Realtime, chỉ NV thấy trong ca |
| Cài đặt ⚙ | Menu: Sổ chi, Ca của tôi, Kho |

## Menu Grid (bên trái, co giãn theo phần còn lại)

- Tab danh mục ở trên
- Grid tự chia cột, mỗi ô rộng tối thiểu 150px (130px ở màn 700–900px)
- Mỗi ô: Tên + Giá mặc định + dòng tồn kho. **Không có ảnh món**
- Món sắp hết → pill vàng "Còn x kg"
- Món "Hết" → xám + badge "HẾT"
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

- Số thứ tự đơn (auto-increment trong ngày)
- Loại đơn: Quầy / Bàn X / Hẹn / Grab
- Danh sách món: tên, đơn vị, tùy chọn, giá
- Vuốt trái xóa món (chưa gửi bếp)
- Bấm giữ → sửa ghi chú / số lượng
- Tạm tính → KM → Điểm → Thành tiền
- Nút tích điểm (nhập SĐT)
- Nút [THU TIỀN] (nổi bật, to)
- Nút [XÓA ĐƠN] (nhỏ, xám)

## Footer

- Tab nhanh: Đơn hẹn (badge đếm), Bàn (đang phục vụ/tổng), Giao hàng
- Bấm tab → chuyển view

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
