# 08 · In qua Print Bridge

> Status: **Approved** | Version: 0.2 | Cập nhật: 12/12/2026 | Mục lục: [README](README.md)
> Nghiệp vụ: [ui/printing.md](../ui/printing.md).

**PRN-01 — Print Bridge là gì:** một chương trình Node.js nhỏ chạy trên **1 máy luôn bật tại quán**: máy POS Windows, mini PC, hoặc Raspberry Pi. Nó nối với máy in 80mm qua LAN/WiFi hoặc USB.

**PRN-02 — Kết nối ra ngoài:** Print Bridge chủ động mở WebSocket **tới** StoreHub, xác thực bằng device token loại `print_bridge` ([SEC-01](04-auth-security.md)). Kết nối đi ra nên **không cần mở port hay cấu hình router** ở quán.

**PRN-03 — Luồng in:**
1. Đơn đã thanh toán → Worker tạo bản ghi `print_jobs` (`receipt` + `kitchen`) trong cùng batch với đơn.
2. StoreHub đẩy `print.job` (nội dung đã dựng sẵn theo khổ 80mm) tới Print Bridge.
3. Print Bridge in xong → gửi `print.ack` (`done` / `error` + lý do) → server cập nhật `print_jobs` → POS cập nhật `PrintCard` ([CMP-P-15](../design-system/11-components-pos.md)).
4. Sau 10 giây chưa có ack → gửi lại. Print Bridge bỏ qua lệnh đã in (chống trùng theo `job_id`).

**PRN-04 — Dựng nội dung in ở server:** server tạo nội dung theo mẫu ở [ui/printing.md](../ui/printing.md), xuất dạng lệnh ESC/POS (base64) để Print Bridge chỉ việc gửi ra máy in. In lại thì có dòng "BẢN IN LẠI (lần n)".

**PRN-05 — Khi mất internet (BE4, đã duyệt):**
- **Bản đầu:** lệnh in nằm trong outbox của POS ([OFF-03](06-offline-sync.md)), có mạng lại thì in bù. Phiếu bếp thì thu ngân **gọi miệng** cho NV chặt, đúng như DESIGN.md mục 4.10.
- **Bản sau:** Print Bridge mở thêm cổng HTTPS trong mạng LAN, có tên miền riêng trỏ về IP nội bộ và chứng chỉ thật, để POS in trực tiếp không qua internet. Trình duyệt chặn trang HTTPS gọi tới địa chỉ HTTP nội bộ, nên bắt buộc phải dùng HTTPS.

**PRN-06 — Theo dõi:** StoreHub biết Print Bridge đang kết nối hay không. Mất kết nối quá 1 phút → POS hiện cảnh báo "Máy in chưa sẵn sàng" và Quản lý nhận thông báo.

**PRN-07 — Cài đặt:** Print Bridge đóng gói thành 1 file chạy được (Windows `.exe` qua `pkg` hoặc Node SEA), tự chạy khi bật máy, tự cập nhật. Có trang cấu hình tại `http://localhost:9100` để chọn máy in và in thử.

## Lịch sử thay đổi

| Version | Ngày | Nội dung |
|---------|------|----------|
| 0.1 | 12/12/2026 | Bản nháp đầu |
| 0.2 | 12/12/2026 | Chủ dự án duyệt BE1–BE6; tách database thành trên máy (09) và D1 (10) |
