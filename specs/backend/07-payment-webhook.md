# 07 · Thanh toán QR & Webhook

> Status: **Approved** | Version: 0.3 | Cập nhật: 12/12/2026 | Mục lục: [README](README.md)
> Nghiệp vụ: [features/payment.md](../features/payment.md), [features/fraud-detection.md](../features/fraud-detection.md) (chống giả xác nhận QR).

**PAY-01 — Tạo VietQR:** server tạo chuỗi VietQR (chuẩn NAPAS) gồm số tài khoản của quán, số tiền và **nội dung chuyển khoản = mã thanh toán** dạng `QQ<mã đơn 8 ký tự>`. POS gửi chuỗi này sang màn khách (`payment.qr_shown`).

**PAY-02 — Nhận webhook SePay (BE3):** `POST /webhooks/sepay`
1. Kiểm tra header `Authorization: Apikey <SEPAY_API_KEY>`. Sai thì trả `401` và ghi log.
2. Rate limit `RL_HOOK`.
3. Chống trùng theo **mã giao dịch ngân hàng** (`bank_ref`, UNIQUE trong D1). Đã xử lý rồi thì trả `200` và bỏ qua.
4. Lưu giao dịch vào bảng `bank_transactions` (mã giao dịch, số tiền, nội dung, thời gian).
5. Tìm mã `QQxxxxxxxx` trong nội dung → gắn giao dịch với khoản thanh toán QR của đơn đó (`matched`).
6. Phát `bank.received` tới POS và Quản lý để NV thấy "Ngân hàng đã báo có X₫" (hỗ trợ NV bấm xác nhận, không tự xác nhận thay NV).
7. Luôn trả `200` nhanh, để SePay không gửi lại nhiều lần.

**PAY-03 — NV xác nhận QR** (theo [features/payment.md](../features/payment.md), chủ dự án chốt 12/12/2026): NV bấm **"Đã nhận đủ"** khi loa/app ngân hàng báo. Không nhận ảnh chụp màn hình. Webhook **không** tự hoàn tất đơn, chỉ dùng để đối soát (PAY-06).

**PAY-03b — Đối soát tự động sau xác nhận:** khoản QR do NV xác nhận mà sau 30 phút **chưa có giao dịch ngân hàng khớp** (cùng mã `QQ…` và đúng số tiền) → gắn cờ `qr_unmatched`, báo Quản lý và đưa vào báo cáo gian lận (tình huống 13, [fraud-detection.md](../features/fraud-detection.md)).

**PAY-04 — Tiền vào không khớp đơn nào** (khách chuyển sai nội dung, hoặc sai số tiền): giữ trong `bank_transactions` trạng thái `unmatched` để QL gán vào đơn trong Quản lý (có ghi nhật ký).

**PAY-05 — Hủy chờ QR:** NV có thể quay lại chọn phương thức khác trước khi bấm "Đã nhận đủ". Tiền vào cho đơn đã chuyển sang tiền mặt được xử lý như PAY-04.

**PAY-06 — Đối soát:** cron mỗi 5 phút chạy PAY-03b; cron hằng đêm tổng hợp tiền QR do NV xác nhận theo ngày, so với tổng giao dịch ngân hàng nhận qua webhook, phục vụ đối soát sao kê ([features/payment.md](../features/payment.md)).

## Lịch sử thay đổi

| Version | Ngày | Nội dung |
|---------|------|----------|
| 0.1 | 12/12/2026 | Bản nháp đầu |
| 0.2 | 12/12/2026 | Chủ dự án duyệt BE1–BE6; tách database thành trên máy (09) và D1 (10) |
| 0.3 | 12/12/2026 | Chủ dự án chốt: NV bấm "Đã nhận đủ" để xác nhận QR; webhook dùng để đối soát |
