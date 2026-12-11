# Đơn hẹn (Pre-order)

> Status: Draft | Priority: P2 | Depends on: pos-order.md, payment.md

## Mục đích

Khách đặt trước (gọi điện / Zalo / tại quầy), hẹn giờ lấy.
VD: "Đặt 2 con vịt, 16h chiều lấy"

## Tạo đơn hẹn

1. NV bấm "Đơn hẹn" trên POS
2. Nhập:
   - Tên khách (hoặc SĐT → tra thành viên)
   - Món + số lượng
   - Giờ hẹn lấy
   - Ghi chú (VD: "Chặt sẵn, để riêng 2 hộp")
   - Đặt cọc (tùy chọn): tiền mặt hoặc QR
3. Tạo đơn → trạng thái "Chờ"

## Trạng thái đơn hẹn

```
Chờ → Đang chuẩn bị → Sẵn sàng → Đã lấy
                                  → Hủy
```

| Trạng thái | Nghĩa | Ai chuyển |
|-----------|-------|----------|
| Chờ | Đã ghi nhận, chưa tới giờ | Tự động |
| Đang chuẩn bị | Gần tới giờ, bếp bắt đầu | NV / Tự động |
| Sẵn sàng | Đã chuẩn bị xong | NV |
| Đã lấy | Khách đã lấy + thanh toán | NV |
| Hủy | Khách hủy | NV (cần PIN QL) |

## Nhắc nhở

- 30 phút trước giờ hẹn → POS hiện nhắc "Chuẩn bị đơn hẹn #XX"
- Quá giờ 15 phút khách chưa lấy → nhắc gọi khách

## Thanh toán đơn hẹn

### Không cọc:
- Khách lấy → thu tiền bình thường (mặt / QR)

### Có cọc:
- Khi tạo: thu cọc (ghi vào sổ thu + két)
- Khi lấy: thu phần còn lại = Tổng − Cọc
- Hóa đơn ghi rõ: "Đã cọc: XX₫"

### Hủy đơn có cọc:
- Cần PIN QL duyệt
- Hoàn cọc: ghi bút toán chi "Hoàn cọc đơn #XX"
- Không hoàn: cọc giữ lại (theo thỏa thuận)
- Ghi nhật ký

## Trên POS

- Sidebar phải hiện danh sách đơn hẹn trong ngày
- Sắp xếp theo giờ hẹn
- Badge màu: 🟢 Chờ, 🟡 Đang chuẩn bị, 🔵 Sẵn sàng, ⚫ Quá giờ
- Bấm vào → xem chi tiết + nút chuyển trạng thái

## Trên bảng số (Customer Display)

Đơn hẹn sẵn sàng hiện trên bảng "GỌI KHÁCH LẤY":
```
Đơn hẹn 16:00 — Chị Lan
Sẵn sàng lấy!
```
