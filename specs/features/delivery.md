# Giao hàng (Delivery)

> Status: Draft | Priority: P2 | Depends on: pos-order.md, payment.md

## Kênh giao hàng

### 1. GrabFood
- Đơn từ app Grab → NV nhập vào POS
- Thanh toán: Grab thu (App payment)
- Phí nền tảng: ~25% (cài ở Cài đặt)
- Doanh thu ghi: Thực nhận = Giá bán − Phí NTT

### 2. ShopeeFood
- Tương tự GrabFood
- Phí nền tảng: ~25%

### 3. Giao tự ship (tương lai)
- Khách gọi/nhắn Zalo → NV tạo đơn giao
- COD: NV giao thu tiền mặt → nộp về két
- Chuyển khoản: Khách CK trước

## Luồng đơn Grab/Shopee

1. Nhận đơn trên tablet Grab/Shopee
2. NV order tạo đơn trên POS:
   - Chọn kênh: GrabFood / ShopeeFood
   - Nhập món theo đơn app
   - Hệ thống tự áp giá kênh (cao hơn giá quầy)
3. In phiếu bếp
4. Chờ shipper đến lấy
5. Giao shipper → NV bấm "Đã giao shipper"
6. Thanh toán: chọn "App payment" (Grab/Shopee trả sau)

## Phí nền tảng

| Nền tảng | Phí mặc định | Ghi nhận |
|----------|-------------|---------|
| GrabFood | 25% | Trừ vào doanh thu thực nhận |
| ShopeeFood | 25% | Trừ vào doanh thu thực nhận |

Chủ cài % phí ở Cài đặt. Hệ thống tự tính.

## Đối soát Grab/Shopee

- Mỗi tuần Grab/Shopee chuyển tiền về TK
- Chủ đối chiếu: Tổng đơn trên POS × (1 − phí%) ≈ Số tiền nhận
- POS cung cấp: danh sách đơn theo kênh, tổng doanh thu, phí ước tính, thực nhận ước tính
- Ghi nhận công nợ: "Grab phải trả" cho đến khi thực nhận

## Trên hóa đơn (không in cho Grab/Shopee)

Đơn Grab/Shopee không in hóa đơn cho khách (Grab in).
Chỉ in phiếu bếp bình thường.

## Báo cáo

| Chỉ số | Mô tả |
|--------|-------|
| Đơn theo kênh | Grab vs Shopee vs Quầy |
| Doanh thu theo kênh | Trước và sau phí |
| Phí NTT tổng | Chi phí kênh thực tế |
| Thời gian trung bình | Từ nhận đơn → giao shipper |
