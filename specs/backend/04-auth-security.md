# 04 · Xác thực, Phân quyền & Bảo mật

> Status: **Approved** | Version: 0.4 | Cập nhật: 13/12/2026 | Mục lục: [README](README.md)
> Nghiệp vụ: [features/auth-permissions.md](../features/auth-permissions.md) (PIN 5 số, 5 vai trò, 6 nhóm quyền).

## Hai lớp: Thiết bị + Người

**SEC-01 — Ghép thiết bị** (làm 1 lần cho mỗi máy):
Áp dụng cho POS, màn hình khách và Print Bridge. **Quản lý (`/manage`) không cần ghép** (SEC-04).

1. Chủ/QL vào Quản lý → "Thêm thiết bị" → chọn loại: `pos` · `display` · `print_bridge` → hệ thống hiện **mã ghép 6 số**, hết hạn sau 10 phút.
2. Máy mới mở app và nhập mã → server cấp **device token** (chuỗi ngẫu nhiên 32 byte), máy lưu lại.
3. Server chỉ lưu **mã băm SHA-256** của token. Chủ có thể thu hồi thiết bị bất cứ lúc nào.

Trên POS, màn khách, Print Bridge: không có device token hợp lệ thì không đăng nhập PIN được, kể cả khi biết PIN. Người ngoài lấy được PIN cũng không dùng được từ máy khác.

**SEC-02 — Đăng nhập PIN** (trên thiết bị `pos` đã ghép):
- **PIN gồm đúng 5 chữ số** (`^[0-9]{5}$`). Không cho đặt PIN dễ đoán: 5 số giống nhau (`11111`), dãy tăng/giảm (`12345`, `54321`), hoặc trùng PIN của NV khác trong quán.
- `POST /api/v1/auth/pin` gồm device token + `staff_id` + PIN → trả về **session token**, hạn **14 giờ** (1 ca dài).
- PIN băm bằng PBKDF2-SHA256, 100.000 vòng, salt riêng từng NV, cộng thêm `PIN_PEPPER` (secret).
- "Đổi người" = đăng nhập PIN mới; phiên cũ bị đóng.
- Tự khóa máy sau vài phút không dùng: nhập lại PIN, không cần ghép lại thiết bị.

**SEC-03 — Chống dò PIN:**
- Rate limit `RL_PIN`: tối đa 10 lần / phút / thiết bị.
- Sai 5 lần liên tiếp → khóa NV đó 5 phút, ghi `audit_log` và báo về Tổng quan ([features/auth-permissions.md](../features/auth-permissions.md): "Gõ sai PIN → ghi nhật ký").
- **Đăng nhập Quản lý chỉ bằng PIN** (SEC-04) không có lớp thiết bị, nên chặn thêm:
  - Rate limit `RL_PIN` theo **IP**: tối đa 10 lần / phút.
  - Toàn quán sai PIN Quản lý **20 lần trong 15 phút** → tạm khóa đăng nhập Quản lý 15 phút cho mọi người, ghi `audit_log` (báo về Tổng quan).
  - Mỗi lần sai ghi `audit_log` kèm IP. PIN đúng của NV không phải Chủ/QL cũng trả cùng thông báo "PIN không đúng" để không lộ PIN hợp lệ.

**SEC-04 — Quản lý (`/manage`, điện thoại / máy tính của Chủ, QL): chỉ cần PIN.**
- Mở trang là thấy ô nhập PIN 5 số (cùng PIN như ở quầy), **không ghép thiết bị, không chọn tên**. Server tìm người theo PIN (PIN là duy nhất trong quán, SEC-02).
- Chỉ vai trò gốc **Chủ hoặc Quản lý** đăng nhập được ([ui/management-panel.md](../ui/management-panel.md) "Truy cập").
- `POST /api/v1/auth/manage-pin` (chỉ PIN) → session token hạn 14 giờ, lưu trên máy (SEC-06). Các request sau chỉ gửi `Authorization: Bearer`, không cần `X-Device-Token`.
- Phiên và nhật ký gắn với 1 thiết bị chung của quán tên **"Web Quản lý"** (loại `manage`, server tự tạo, không có token để ghép). Thu hồi thiết bị này trong Quản lý → Thiết bị = đăng xuất mọi phiên Quản lý đang mở.
- Nhiều người đăng nhập Quản lý cùng lúc trên nhiều máy được; đăng nhập mới không đóng phiên của người khác.
- Quán chạy 1 quán / 1 database: server lấy quán duy nhất trong database (hoặc theo biến `STORE_ID` nếu đặt).

**SEC-05 — Màn hình khách:** thiết bị `display` chỉ có quyền **nghe** sự kiện của quán, không gọi được API ghi. Không cần đăng nhập PIN ([DESIGN.md](../DESIGN.md) mục 4.9).

**SEC-06 — Lưu token:** gửi bằng header `Authorization: Bearer <token>`. Phía client lưu trong IndexedDB. **Không dùng cookie**, để tránh CSRF và không vướng giới hạn cookie của Safari trong PWA.

## Phân quyền

**SEC-07 — Kiểm tra ở server:** mỗi route khai báo quyền cần có, ví dụ `requirePerm('stock.discard')`. Middleware đọc vai trò và bảng quyền của quán (Chủ cấu hình trong Cài đặt > Phân quyền) rồi trả về một trong 3 kết quả:
- **Được:** cho làm.
- **Cần duyệt:** trả `403 APPROVAL_REQUIRED` → POS mở `ConfirmDialog` để QL nhập PIN → gửi lại kèm `X-Approver-Token`.
- **Không:** trả `403`.

**SEC-08 — Duyệt bằng PIN quản lý:** `POST /api/v1/auth/approve` (PIN QL + hành động) → trả **approver token dùng 1 lần**, hạn 2 phút, chỉ dùng được cho đúng hành động đó. Không ai được tự duyệt cho mình.

**SEC-09 — Hạn mức số** (chi tiền NV 200k/lần, 400k/ngày…) kiểm tra ở server, tính trong cùng batch với lệnh ghi.

**SEC-10 — Dữ liệu chỉ Chủ xem** (lãi lỗ, giá vốn, gian lận): server **không trả** các trường này cho vai trò khác. Không chỉ dựa vào việc frontend ẩn đi.

## Bảo mật chung

**SEC-11 — Header:** HTTPS bắt buộc (Cloudflare lo). API trả `Cache-Control: no-store`. Frontend có `Content-Security-Policy` chặt, không tải script ngoài (font đã tự host).

**SEC-12 — CORS:** frontend và API cùng domain (1 Worker), nên **tắt CORS**. Chỉ `/webhooks/*` nhận request từ ngoài, và phải xác minh chữ ký ([07](07-payment-webhook.md)).

**SEC-13 — Secret:** không commit `.env`, `.dev.vars`, token Cloudflare. Mọi secret đặt bằng `wrangler secret put`. Xoay vòng `PIN_PEPPER` cần quy trình riêng (băm lại PIN khi NV đăng nhập lần sau).

**SEC-14 — Dữ liệu cá nhân khách** (SĐT): chỉ hiện đầy đủ cho NV khi đang tích điểm cho đúng khách đó. Danh sách khách và báo cáo hiện dạng `0947***456`.

## Lịch sử thay đổi

| Version | Ngày | Nội dung |
|---------|------|----------|
| 0.1 | 12/12/2026 | Bản nháp đầu |
| 0.2 | 12/12/2026 | Chủ dự án duyệt BE1–BE6; tách database thành trên máy (09) và D1 (10) |
| 0.3 | 12/12/2026 | PIN đổi thành 5 số (theo yêu cầu chủ dự án) |
| 0.4 | 13/12/2026 | Chủ dự án duyệt: Quản lý chỉ đăng nhập bằng PIN, không ghép thiết bị (SEC-04); thêm chặn dò PIN theo IP + khóa chung (SEC-03); SEC-01 chỉ áp dụng POS / màn khách / Print Bridge |
