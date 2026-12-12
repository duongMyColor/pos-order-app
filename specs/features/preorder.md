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
3. Tạo đơn → trạng thái "Đã đặt" (có cọc → "Đã cọc")

## Trạng thái đơn hẹn

Theo [DESIGN.md](../DESIGN.md) mục 3.5 (chủ dự án chốt 12/12/2026):

```
Đã đặt ──► Đã cọc ──► Sẵn sàng giao ──► Hoàn tất
   └──► Hủy (hoàn cọc nếu có)
```

| Trạng thái | Nghĩa | Ai chuyển | `Order.status` |
|-----------|-------|----------|----------------|
| Đã đặt | Đã ghi nhận, chưa cọc | Tự động khi tạo | `new`, `deposit` = 0 |
| Đã cọc | Đã thu cọc (hoặc trả trước toàn bộ) | Tự động khi thu cọc | `new`, `deposit` > 0 |
| Sẵn sàng giao | Đã chặt/đóng gói xong | NV | `ready` |
| Hoàn tất | Khách đã lấy + thanh toán phần còn lại | NV | `completed` |
| Hủy | Khách hủy | NV (cần PIN QL) | `void` |

"Đã đặt" có thể bỏ qua "Đã cọc" để đi thẳng "Sẵn sàng giao" (đơn không cọc).

**Phiếu bếp:** in khi NV bấm "Gửi bếp" trên đơn hẹn (thường lúc nhận nhắc 30 phút trước giờ hẹn). Đơn hẹn không trừ kho lúc tạo, **trừ kho khi Gửi bếp**.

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
- Badge màu: 🟢 Đã đặt / Đã cọc, 🔵 Sẵn sàng giao, ⚫ Quá giờ (quá giờ hẹn 15 phút chưa lấy)
- Bấm vào → xem chi tiết + nút chuyển trạng thái

## Trên bảng số (Customer Display)

Đơn hẹn sẵn sàng hiện trên bảng "GỌI KHÁCH LẤY":
```
Đơn hẹn 16:00 — Chị Lan
Sẵn sàng lấy!
```
