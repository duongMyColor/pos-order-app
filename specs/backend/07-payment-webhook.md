# 07 · Thanh toán QR & Webhook

> Status: **Approved** | Version: 0.2 | Cập nhật: 12/12/2026 | Mục lục: [README](README.md)
> Nghiệp vụ: [features/payment.md](../features/payment.md), [features/fraud-detection.md](../features/fraud-detection.md) (chống giả xác nhận QR).

**PAY-01 — Tạo VietQR:** server tạo chuỗi VietQR (chuẩn NAPAS) gồm số tài khoản của quán, số tiền và **nội dung chuyển khoản = mã thanh toán** dạng `QQ<mã đơn 8 ký tự>`. POS gửi chuỗi này sang màn khách (`payment.qr_shown`).

**PAY-02 — Nhận webhook SePay (BE3):** `POST /webhooks/sepay`
1. Kiểm tra header `Authorization: Apikey <SEPAY_API_KEY>`. Sai thì trả `401` và ghi log.
2. Rate limit `RL_HOOK`.
3. Chống trùng theo **mã giao dịch ngân hàng** (`bank_ref`, UNIQUE trong D1). Đã xử lý rồi thì trả `200` và bỏ qua.
4. Tìm mã `QQxxxxxxxx` trong nội dung chuyển khoản → tìm đơn đang chờ QR.
5. **Số tiền phải đúng bằng** số tiền cần thu thì mới xác nhận. Thiếu hoặc thừa → ghi `payment_exceptions`, báo Quản lý, **không** tự xác nhận.
6. Ghi thanh toán + đổi trạng thái đơn + nhật ký trong 1 batch → phát `payment.confirmed`.
7. Luôn trả `200` nhanh, để SePay không gửi lại nhiều lần.

**PAY-03 — Không xác nhận QR bằng tay ở POS.** Chỉ webhook mới đánh dấu đã nhận tiền. Trường hợp webhook trễ: QL dùng chức năng "Xác nhận thủ công" có ghi lý do và ảnh chụp giao dịch. Trường hợp này luôn hiện trong báo cáo gian lận.

**PAY-04 — Tiền vào không khớp đơn nào** (khách chuyển sai nội dung): lưu vào `payment_exceptions` để QL gán vào đơn trong Quản lý (có ghi nhật ký).

**PAY-05 — Hết hạn chờ QR:** đơn chờ QR quá 15 phút chuyển về trạng thái "chưa thanh toán". Tiền vào sau đó được xử lý như PAY-04.

**PAY-06 — Đối soát:** cron hằng đêm tổng hợp tiền QR theo ngày, so với tổng webhook đã nhận, phục vụ đối soát sao kê ([features/payment.md](../features/payment.md)).

## Lịch sử thay đổi

| Version | Ngày | Nội dung |
|---------|------|----------|
| 0.1 | 12/12/2026 | Bản nháp đầu |
| 0.2 | 12/12/2026 | Chủ dự án duyệt BE1–BE6; tách database thành trên máy (09) và D1 (10) |
