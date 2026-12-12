# POS Bán hàng

> Status: Draft | Priority: P0 | Depends on: data-model/entities.md, menu-pricing.md

## Tổng quan

POS là màn hình chính NV order dùng suốt ca. Gộp 4 loại đơn vào 1 giao diện: Bán nhanh (95%), Mở bàn, Đặt trước, Giao hàng.

## 4 Loại đơn

### 1. Bán nhanh (counter / dine_in) — ~85% đơn
- Mặc định khi mở POS
- Trả trước luôn — mang đi hoặc ăn tại chỗ
- Checkbox "Ăn tại chỗ" để phân biệt (ảnh hưởng gọi số)
- Luồng: Chọn món → Tích điểm? → Thanh toán → In HĐ + phiếu bếp → Trừ kho → Quay về màn bán

### 2. Mở bàn (table) — ~5%
- Chỉ dùng khi khách ngồi uống bia gọi thêm nhiều lần
- Không mở bàn khi đông khách
- Luồng: Chọn món → Chọn bàn → Gửi bếp (chưa thanh toán)
- Thêm món: Chọn bàn → Thêm → Gửi bếp
- Thanh toán: Chọn bàn → Thu tiền → Đóng bàn
- Cảnh báo: bàn mở > 90 phút
- Chặn chốt ca khi còn bàn chưa thanh toán

### 3. Đặt trước (preorder) — ~5%
- Thông tin: tên khách, SĐT, ngày giờ lấy, tiền cọc
- Cọc: tiền mặt (vào két) hoặc QR
- Danh sách "Đơn hẹn hôm nay" sắp theo giờ lấy
- Nhắc 30 phút trước giờ hẹn; quá giờ 15 phút chưa lấy → nhắc gọi khách ([preorder.md](preorder.md))
- Hủy đơn hẹn: cần PIN quản lý, hoàn cọc (ưu tiên chuyển khoản)

### 4. Giao hàng (delivery) — ~5%
- Thông tin: tên khách, SĐT, địa chỉ, nguồn đơn
- Nguồn: GrabFood, ShopeeFood (giao tự ship qua điện thoại + COD: mở rộng sau, xem [delivery.md](delivery.md))
- Mã đơn trên app: bắt buộc nếu Grab/Shopee
- Phí app: ~25% tự trừ khi tính lãi
- App: tiền về tài khoản quán, không thu tài xế

## Giỏ hàng

### Thêm món
1. Bấm món trên lưới → Modal chọn đơn vị + tùy chọn + ghi chú
2. Nếu món có nhiều đơn vị: hiện grid chọn (con, nửa con, 1/4 con, lạng, ký)
3. Tùy chọn: nước chấm, topping, thêm cơm
4. Ghi chú bếp: "chặt miếng nhỏ", "không da"
5. Nút +/- số lượng
6. Cùng món + cùng đơn vị + cùng options + cùng ghi chú → gộp dòng

### Xóa đơn
- Nút "Xóa đơn" khi giỏ có món
- Ghi nhật ký: ai, lúc nào, món gì, bao nhiêu tiền
- Tự do 3 lần/ngày, từ lần 4 cần PIN quản lý
- Có nút "Hoàn tác" trong 20 giây sau khi xóa

### Tích điểm (trước thanh toán)
1. Nút "Tích điểm?" ở footer giỏ hàng
2. Input SĐT 10 số → Tìm → Hiện tên + điểm khả dụng
3. Đủ 100 điểm → máy tự trừ (không có nút giảm tay)
4. Khách mới → "Tạo thành viên" ngay
5. Chặn SĐT nhân viên + ghi log nếu thử

## Lưới món
- Grid responsive, nhóm theo Category
- Chips lọc: Tất cả / Quay nướng / Cơm Bún / Món phụ / Đồ uống
- Ô tìm kiếm: hỗ trợ gõ không dấu ("com vit" → "Cơm vịt")
- Mỗi ô hiện: tên, trạm bếp, khoảng giá, tồn kho
- Món hết: hiện pill "Hết", disabled
- Món sắp hết: hiện pill vàng "Còn x kg"
- Tự động tắt khi tồn = 0, tự mở khi nhập thêm

## Tabs POS
1. **Bán mới** — lưới món + giỏ hàng
2. **Đơn hẹn (n)** — danh sách đặt trước chưa lấy
3. **Bàn đang mở (n)** — bàn chưa thanh toán
4. **Bếp (n)** — danh sách phiếu chặt/nấu
5. **Hóa đơn đã thu** — lịch sử đơn, nút "Xin hủy"

## Bếp (Kitchen sidebar)
- Danh sách phiếu: Chờ làm → Đang làm → Xong → Đã giao
- Nút "Xong" cho từng phiếu
- Nút "Khách đã nhận" cho phiếu xong
- Sidebar thu gọn hiện badge số phiếu xong chờ giao
- Âm báo khi có phiếu xong

## Hóa đơn đã thu
- Danh sách đơn đã thanh toán trong ngày
- Nút "Xin hủy hóa đơn": gửi yêu cầu cho quản lý duyệt
- Khi duyệt hủy, chọn 2 quyết định:
  - **Hàng**: "Cộng lại kho" (back) hoặc "Ghi hàng bỏ" (waste)
  - **Tiền**: Trả tiền mặt (cash) / Chuyển khoản (ck) / Mix / Trả qua app / Không hoàn
  - **Hàng bỏ + Trả tiền mặt → cần Chủ duyệt** (rủi ro gian lận)

## Số thứ tự
- Tự tăng trong ngày
- Hiện to trên hóa đơn (đơn tại quầy + ăn tại chỗ)
- Hiện trên Bảng gọi số
- Đơn bàn không hiện trên Bảng gọi số

## Giờ cao điểm (11h-13h, 17h-19h)
- Không nhận đơn Grab/Shopee (để sau)
- Không mở bàn trả sau
- Không nhập kho, xem báo cáo
- 100% bán hàng
- Tích điểm nhanh: hỏi → SĐT → xong
- Năng suất mục tiêu: 80 giây/đơn (cả chặt)
