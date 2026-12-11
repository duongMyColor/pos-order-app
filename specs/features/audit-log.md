# Nhật ký kiểm soát (Audit Log)

> Status: Draft | Priority: P0 | Depends on: auth-permissions.md

## Nguyên tắc

- **Không ai xóa được**, kể cả chủ
- Mọi hành động nhạy cảm đều ghi
- Ghi tự động, không phụ thuộc người dùng
- Giữ ít nhất 365 ngày

## Các sự kiện ghi nhật ký

### Đơn hàng
- Tạo đơn mới
- Hủy món (đã gửi bếp)
- Hủy hóa đơn (đã thu tiền) + lý do
- Xóa đơn chưa thanh toán + lý do (từ lần 4)
- Sửa đơn sau gửi bếp
- In lại hóa đơn

### Thanh toán
- Thu tiền thành công (kênh, số tiền)
- Hoàn tiền
- Chênh lệch QR (bank vs POS)

### Kho
- Nhập lò (ai, bao nhiêu, lúc nào)
- Báo bỏ / hỏng / NV ăn
- Chỉnh sửa / void phiếu kho
- Chốt kho cuối ngày + chênh lệch
- Mua thịt sống + ảnh phiếu giao
- Đếm tủ lạnh thịt sống

### Tài chính
- Tạo phiếu chi
- Duyệt / từ chối phiếu chi
- Chốt ca + số lệch két
- Nộp tiền chủ
- Chủ xác nhận nhận tiền

### Hệ thống
- Đăng nhập / đăng xuất
- Đăng nhập sai PIN
- Thay đổi giá menu (chủ)
- Thay đổi phân quyền (chủ)
- Tạo / khóa tài khoản NV
- Tạo / sửa / tắt khuyến mãi
- Duyệt yêu cầu (ai duyệt, duyệt gì)

### Khách hàng
- Tạo thành viên mới
- Đổi điểm
- Thử tích điểm vào SĐT nhân viên

## Cấu trúc bản ghi

```
{
  id: uuid
  timestamp: ISO datetime
  staff_id: ai thao tác
  action: mã hành động (VD: "order.cancel", "stock.adjust")
  target_type: đối tượng (order, stock_move, expense...)
  target_id: ID đối tượng
  details: JSON (nội dung thay đổi, lý do, số tiền...)
  approved_by: ai duyệt (nếu có)
  ip_address: thiết bị
}
```

## Xem nhật ký

### Chủ cửa hàng
- Xem tất cả
- Lọc theo: nhân viên, loại hành động, khoảng thời gian
- Tìm kiếm theo nội dung
- Tab "Gian lận" highlight các bản ghi đáng ngờ

### Quản lý
- Xem tất cả trừ: tab Gian lận, thay đổi phân quyền
- Lọc tương tự chủ

### NV order
- Chỉ xem nhật ký của chính mình trong ca

## Cảnh báo tự động

Hệ thống tự phát hiện và báo chủ:
- Hủy đơn > 3 lần/ngày/NV
- Lệch két > 20.000₫
- Lệch kho > ngưỡng (xem inventory.md)
- Đăng nhập sai > 5 lần liên tiếp
- Tích điểm SĐT nhân viên
- NV order tự đóng bàn không thu tiền (nếu có)
