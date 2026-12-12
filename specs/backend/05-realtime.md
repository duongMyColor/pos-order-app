# 05 · Realtime (Durable Object StoreHub)

> Status: **Approved** | Version: 0.4 | Cập nhật: 12/12/2026 | Mục lục: [README](README.md)

**RT-01 — Một StoreHub cho mỗi quán:** Durable Object tên `StoreHub`, id = `idFromName(store_id)`. Mọi thiết bị của quán (POS, màn khách, Quản lý, Print Bridge) đều nối vào cùng 1 object này.

**RT-02 — Kết nối:** `GET /ws?token=<session|device token>` → Worker kiểm tra token → chuyển tiếp sang StoreHub. Dùng **WebSocket Hibernation API** (`ctx.acceptWebSocket`, có gắn tag vai trò), để object được "ngủ" khi quán vắng và không tốn tiền CPU.

**RT-03 — StoreHub còn làm 2 việc cần tuần tự:**
- **Cấp số thứ tự đơn** trong ngày (`queue_no`): tăng dần, về 1 lúc 0:00 giờ VN. Lưu trong storage SQLite của DO.
- **Hàng đợi lệnh in:** giữ lệnh chưa in, đẩy tới Print Bridge, chờ xác nhận ([08](08-print-bridge.md)).

**RT-04 — Định dạng tin nhắn:** JSON `{ "type": "order.paid", "id": "<uuidv7>", "at": "<ISO>", "data": { } }`. Kiểu dữ liệu khai báo trong `packages/shared/events.ts`.

**RT-05 — Danh sách sự kiện:**

| Sự kiện | Từ → Tới | Dữ liệu | Dùng cho |
|---------|----------|---------|----------|
| `cart.updated` | POS → màn khách | Món, tổng, giảm giá | Mirror trên màn khách ([ui/customer-display.md](../ui/customer-display.md)) |
| `cart.cleared` | POS → màn khách | — | Về bảng gọi số |
| `payment.qr_shown` | POS → màn khách | Chuỗi VietQR, số tiền | Hiện QR |
| `bank.received` | Server → POS, Quản lý | Số tiền, mã `QQ…`, đơn khớp (nếu có) | Báo "Ngân hàng đã báo có" để NV đối chiếu trước khi bấm "Đã nhận đủ" |
| `payment.qr_unmatched` | Server → Quản lý | order_id, số tiền | QR đã xác nhận nhưng chưa thấy tiền về (PAY-03b) |
| `order.paid` | Server → tất cả | Tóm tắt đơn, `queue_no`, điểm | Màn cảm ơn, Quản lý cập nhật doanh thu |
| `order.ready` | POS → màn khách | `queue_no` | Chuyển sang cột "Mời nhận món" + âm báo |
| `order.voided` | Server → Quản lý, POS, màn khách | order_id, lý do, người làm | Quản lý: cảnh báo; POS: gỡ đơn khỏi danh sách; màn khách: gỡ số khỏi "Đang làm / Mời nhận món" |
| `order.updated` | Server → POS, Quản lý | order_id, `type` (table/preorder/delivery…) | Đơn bàn/đơn hẹn/đơn app thay đổi (tạo, thêm món, chuyển bàn, gửi bếp, sửa/huỷ món, thanh toán) → POS & Quản lý tải lại danh sách bàn/đơn hẹn |
| `stock.changed` | Server → POS | product_id, tồn mới | Cập nhật "Còn x kg", tự bật "Hết" |
| `menu.changed` | Server → POS | — | POS tải lại menu |
| `approval.requested` / `approval.resolved` | Server → Quản lý / POS | request_id | Luồng duyệt |
| `print.job` / `print.ack` | Server ↔ Print Bridge | Nội dung in / kết quả | [08](08-print-bridge.md) |
| `preorder.reminder` | Cron → POS | Đơn hẹn sắp tới / quá giờ | Nhắc 30 phút trước giờ hẹn; quá giờ 15 phút |

**RT-06 — Tin realtime chỉ để báo.** Dữ liệu gốc luôn nằm ở D1. Client kết nối lại thì gọi API để lấy trạng thái mới nhất, không dựa vào việc đã nhận đủ tin.

**RT-07 — Kết nối lại:** client dùng `partysocket` (tự nối lại, chờ lâu dần 1s → 30s). Server gửi `ping` mỗi 30 giây.

**RT-08 — Mirror không qua D1:** `cart.updated` đi thẳng POS → StoreHub → màn khách, không ghi DB. Gửi tối đa 5 lần/giây để không gây tải.

## Lịch sử thay đổi

| Version | Ngày | Nội dung |
|---------|------|----------|
| 0.1 | 12/12/2026 | Bản nháp đầu |
| 0.2 | 12/12/2026 | Chủ dự án duyệt BE1–BE6; tách database thành trên máy (09) và D1 (10) |
| 0.3 | 12/12/2026 | Chủ dự án chốt: NV bấm "Đã nhận đủ" để xác nhận QR; webhook dùng để đối soát |
| 0.4 | 12/12/2026 | Chủ dự án duyệt: thêm sự kiện `order.updated` (Server → POS, Quản lý); `order.voided` gửi thêm tới POS và màn khách |
