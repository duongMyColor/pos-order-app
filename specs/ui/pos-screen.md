# Màn hình POS

> Status: Draft | Priority: P0 | Depends on: features/pos-order.md, features/payment.md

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

## Header

| Phần tử | Mô tả |
|---------|-------|
| Logo + Tên quán | Brand |
| NV đang đăng nhập | Tên + nút "Đổi người" |
| Ca hiện tại | "Ca sáng" / "Ca chiều" |
| Két hiện tại | Realtime, chỉ NV thấy trong ca |
| Cài đặt ⚙ | Menu: Sổ chi, Ca của tôi, Kho |

## Menu Grid (bên trái, ~60%)

- Tab danh mục ở trên
- Grid 3-4 cột (tùy màn hình)
- Mỗi ô: Hình + Tên + Giá mặc định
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

## Giỏ hàng (bên phải, ~40%)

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
| Tablet 10"+ landscape | 2 cột: Menu + Giỏ |
| Tablet portrait | Menu trên, Giỏ dưới (scroll) |
| Điện thoại | Không khuyến khích, nhưng hoạt động 1 cột |

## Dark mode

- Mặc định: Light
- Toggle ở Cài đặt
- CSS variables cho toàn bộ màu
