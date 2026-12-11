# Quy trình Quản lý

> Status: Draft | Priority: P1 | Depends on: features/shift-cashier.md, features/inventory.md

## Đầu ngày

1. Đến sớm trước NV 15-30 phút
2. Đăng nhập POS
3. Mở ca: chọn NV order, nhập tiền đầu ca
4. Kiểm tra máy in, WiFi, tablet khách
5. Kiểm tra kho: đủ hàng cho buổi sáng?

## Trong ngày

### Duyệt yêu cầu:
- Kiểm tra "Chờ duyệt" thường xuyên (badge nhắc)
- Phiếu chi > 200k: xem lý do, duyệt/từ chối
- Hủy món đã gửi bếp: ra quầy xem, nhập PIN
- Hủy HĐ đã thu: hỏi lý do, nhập PIN
- In lại HĐ: xem lý do, nhập PIN

### Nhập kho:
- NV quay báo xong mẻ → QL kiểm tra → Nhập lò trên POS
- Hoặc NV quay tự nhập (nếu có quyền)
- Kiểm tra số lượng hợp lý

### Mua nguyên liệu:
- NV đi mua → QL nhập phiếu mua NL
- Kiểm tra giá có hợp lý
- Ảnh hóa đơn (khuyến khích)

### Báo bỏ / hỏng:
- NV báo thịt hỏng → QL ra xem tận mắt
- Nhập PIN duyệt báo bỏ
- Ghi lý do chi tiết

## Giao ca

1. Thông báo NV order chốt ca
2. NV đếm két → gửi kết quả
3. QL tự đếm lại
4. Đối soát: Két phải có vs Đếm thực
5. Lệch → ghi lý do bắt buộc
6. Gõ "Để lại trong két" → "Nộp chủ"
7. Cất riêng tiền nộp
8. Mở ca mới cho NV tiếp theo

## Chốt kho (cuối ngày)

1. Đếm thực tế từng sản phẩm:
   - Vịt quay: bao nhiêu phần?
   - Gà quay: bao nhiêu phần?
   - Heo quay: cân lại (kg)
   - Sườn quay: bao nhiêu phần?
2. Nhập số đếm vào POS
3. Máy so sánh: Đầu ngày + Nhập lò − Bán − Bỏ = Phải còn
4. Chênh lệch:
   - OK: lệch ≤ ngưỡng
   - Cảnh báo: ghi lý do
   - Nghiêm trọng: báo chủ tự động
5. Bấm "Xác nhận chốt kho"

## Đếm thịt sống (tủ lạnh)

1. Mở tủ, đếm từng loại (con)
2. Nhập số vào POS
3. Máy so sánh: Mua − Quay = Phải còn
4. Lệch → ghi lý do

## Chốt ngày

Điều kiện (checklist):
- ✅ Không còn bàn mở
- ✅ Đã duyệt hết yêu cầu chờ
- ✅ Đã chốt ca cuối
- ✅ Đã chốt kho
- ✅ Đã đếm thịt sống
- ✅ NV nộp hết tiền
- ✅ Chủ nhận tiền (hoặc chờ chủ xác nhận)

Bấm "Chốt ngày" → khóa sổ.

## Những điều KHÔNG được làm

- ❌ Xem lãi lỗ, giá vốn
- ❌ Sửa giá menu
- ❌ Cài đặt tài khoản ngân hàng
- ❌ Xem tab Gian lận
- ❌ Tạo/sửa khuyến mãi
- ❌ Tự duyệt chi cho bản thân (SELF_BLOCK → chủ duyệt)
- ❌ Đặt lại PIN người khác (chỉ chủ)
- ❌ Xem Sổ sách (chỉ chủ)
- ❌ Chi > 2.000.000₫/lần hoặc > 5.000.000₫/ngày (cần chủ duyệt)
