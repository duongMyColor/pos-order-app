# Quy trình NV Order

> Status: Draft | Priority: P1 | Depends on: features/pos-order.md, features/shift-cashier.md

## Đầu ca

1. Nhận bàn giao từ ca trước (nếu có)
2. Đăng nhập POS bằng PIN
3. Kiểm tra: ca đã mở chưa (QL mở)
4. Kiểm tra máy in hoạt động
5. Kiểm tra két tiền đầu ca

## Bán hàng (95% thời gian)

### Luồng chính (Quầy / Mang về):
1. Khách đến → "Anh/chị dùng gì ạ?"
2. Chọn món trên POS
3. "Có tích điểm không ạ?" → Nhập SĐT nếu có
4. Xác nhận đơn → In phiếu bếp tự động
5. Báo giá → "Tổng XX₫ ạ"
6. Thu tiền mặt hoặc chờ QR
7. Thối tiền (nếu mặt) → Hóa đơn in tự động
8. "Số XX, chờ chút ạ. Cảm ơn!"

### Lưu ý giờ cao điểm (11h-13h, 17h-19h):
- Ưu tiên tốc độ
- Ghi chú ngắn gọn
- Không ép tích điểm nếu đông

## Phục vụ bàn

1. Khách vào → chỉ bàn
2. Trên POS: chọn bàn → tạo đơn
3. Thêm món → gửi bếp
4. Khách gọi thêm → thêm món vào đơn bàn
5. Khách xin tính tiền → thu tiền → đóng bàn

## Đơn hẹn

1. Khách gọi/nhắn → NV tạo đơn hẹn trên POS
2. Nhập: tên, món, giờ hẹn, ghi chú
3. Thu cọc nếu khách muốn
4. 30 phút trước giờ → POS nhắc → báo bếp chuẩn bị
5. Khách đến lấy → thu tiền còn lại → đóng đơn

## Đơn Grab/Shopee

1. Nhận đơn trên tablet Grab/Shopee
2. Tạo đơn trên POS: chọn kênh Grab/Shopee
3. Nhập đúng món theo app
4. In phiếu bếp
5. Shipper đến → giao hàng → bấm "Đã giao"
6. Thanh toán: chọn "App payment"

## Chi từ két

1. Cần mua gì (túi, gas...) → bấm "Chi từ két"
2. Nhập: số tiền, danh mục, ghi chú
3. ≤ 200k → chi ngay. > 200k → gửi QL duyệt
4. Lấy tiền từ két, giữ hóa đơn mua

## Hủy / Sửa

| Tình huống | Cách xử lý |
|-----------|-----------|
| Khách đổi món (chưa gửi bếp) | Xóa + thêm lại. Tự do |
| Khách đổi món (đã gửi bếp) | PIN QL hủy món cũ + thêm mới |
| Khách hủy đơn (chưa thanh toán) | Xóa đơn (3 lần/ngày miễn phí) |
| Khách hủy (đã thanh toán) | PIN QL + lý do bắt buộc |

## Cuối ca

1. QL thông báo chốt ca
2. Đếm tất cả tiền trong két
3. Gõ "Tiền đếm được" (không thấy số máy tính)
4. Ghi chú nếu có
5. Bấm "Gửi kết quả đếm"
6. Chờ QL đối soát

## Những điều KHÔNG được làm

- ❌ Nhập lò (NV quay làm)
- ❌ Chốt kho (QL làm)
- ❌ Sửa phiếu kho
- ❌ Xem doanh thu trước chốt ca
- ❌ Tạo/sửa khuyến mãi
- ❌ Sửa giá menu
- ❌ Tích điểm vào SĐT nhân viên
