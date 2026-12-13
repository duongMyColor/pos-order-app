# Quy trình Chủ cửa hàng

> Status: Draft | Priority: P1 | Depends on: features/bookkeeping.md, features/fraud-detection.md

## Hàng ngày (5-10 phút)

### Kiểm tra sức khỏe quán:
1. Mở app → Quản lý → Tổng quan
2. Xem 6 chỉ số "Hôm nay quán có ổn không?":
   - Két tiền: lệch két bao nhiêu
   - Kho thịt: hao hụt %
   - Thịt sống: đếm tủ có thiếu con
   - Hủy/Xóa: số lần hủy HĐ + xóa đơn
   - Sổ chi: khoản chi bất thường
   - Chờ duyệt: yêu cầu chờ chủ
3. Cảnh báo đỏ → xử lý ngay
4. Cảnh báo vàng → ghi nhận, xử lý trong ngày

### Xác nhận tiền nộp:
1. QL nộp tiền → Chủ đếm lại
2. Bấm "Đã nhận" trên app
3. Nếu thiếu → ghi lý do

### Duyệt chi lớn:
- Chi > 2.000.000₫ chờ chủ duyệt
- Hàng bỏ + hoàn tiền mặt (waste+cash) → luôn cần chủ
- Xem lý do, ảnh hóa đơn → Duyệt / Từ chối

### Đối chiếu quỹ (mỗi tối):
1. Sổ sách > Sổ quỹ > Tiền mặt → nhập số đếm két → Đối chiếu
2. Sổ sách > Sổ quỹ > Ngân hàng → nhập số dư app NH → Đối chiếu
3. Lệch → dò nguyên nhân (xem hướng dẫn trong Sổ sách)

### Xác nhận cọc QR + đơn app:
- Đơn hẹn cọc QR → kiểm tra ngân hàng → xác nhận
- Đơn Grab/Shopee → đối chiếu với app → xác nhận

## Hàng tuần

### Đối chiếu thịt sống với farm:
1. Mở: Kho > Thịt sống > Đối chiếu
2. So sánh: Tổng mua trên POS vs Hóa đơn farm
3. Khớp → Trả tiền (CK cho trại)
4. Lệch → xem ảnh phiếu giao, hỏi quản lý

### Kiểm kê nguyên liệu:
1. Xem báo cáo: NL mua vs Tiêu hao giữa 2 lần kiểm kê (theo định mức: mở rộng sau)
2. Chênh lệch lớn → kiểm tra thực tế

### Thanh toán NCC:
1. Sổ sách > Công nợ
2. Xem nợ trại + nợ NL
3. Trả nợ → chọn CK/Két → máy ghi Sổ chi

### Review gian lận:
1. Tab Gian lận → xem cảnh báo tuần
2. Lệch két theo NV (trend)
3. Lệch kho theo ngày (trend)
4. Báo hỏng bất thường
5. Top SĐT tích điểm
6. Mua thử bí mật (nếu nghi ngờ)

## Hàng tháng

### Lãi lỗ tháng:
1. Sổ sách > Kết quả kinh doanh > Tháng này
2. Xem: Doanh thu, Giá vốn, Chi phí, Lãi sau thuế
3. So sánh với tháng trước (% tăng/giảm)
4. Xem Điểm hòa vốn: đang bán trên hay dưới mức cần

### Khóa sổ tháng:
1. Sổ sách > Khóa & xuất sổ
2. Khóa tháng vừa kết thúc → snapshot lãi lỗ
3. Xuất sổ CSV cho kế toán (S1a-HKD hoặc S2b/S2c-HKD)

### Chi phí cố định:
1. Cập nhật nếu thay đổi (tiền thuê, lương...)
2. Sổ sách > ⚙ Thiết lập

### Thuế:
1. Xem ước tính thuế tháng (4.5% doanh thu)
2. Theo dõi doanh thu năm vs ngưỡng 1 tỷ
3. Chuẩn bị tiền nộp thuế

### Khuyến mãi:
1. Review hiệu quả KM tháng qua
2. Tạo KM mới nếu cần
3. Tắt KM không hiệu quả

## Khi cần

### Sửa giá:
1. Cài đặt > Menu > chọn món
2. Sửa giá theo kênh
3. Lưu → có hiệu lực ngay

### Quản lý nhân sự:
- NV mới: Tạo TK, gán vai trò, ghi SĐT
- NV nghỉ: Khóa TK ngay + đổi PIN QL nếu cần
- Đổi PIN: chỉ chủ đặt lại PIN cho bất kỳ ai

### Phân quyền:
- Cài đặt > Phân quyền
- Tạo/sao chép/sửa vai trò
- Điều chỉnh hạn mức chi
- Bảng so sánh tất cả vai trò (kèm việc cố định, không chỉnh được) — 13/12/2026 theo prototype

### Tài sản:
- Sổ sách > ⚙ Thiết lập > Tài sản
- Thêm tài sản mới (lò, tủ, xe...)
- Xem khấu hao tháng này

## Nguyên tắc quản lý

1. **Tin nhưng kiểm tra** — phân quyền chặt, review hàng tuần
2. **Người mua ≠ Người dùng** — NV mua ≠ NV quay ≠ NV bán
3. **Hai người đếm** — NV đếm trước, QL đếm sau
4. **Không giảm giá tay** — mọi KM qua hệ thống
5. **Hóa đơn = bằng chứng** — NV bắt buộc chụp ảnh phiếu chi
6. **PIN là cá nhân** — không chia sẻ, không ghi giấy
