# 09 · Database trên máy (IndexedDB / Dexie)

> Status: **Approved** | Version: 0.2 | Cập nhật: 12/12/2026 | Mục lục: [README](README.md)
> Database **nằm trên từng thiết bị** (POS, Quản lý, màn khách), dùng để bán khi mất mạng và mở app nhanh. Database trên cloud xem [10-database-d1.md](10-database-d1.md).

## Vai trò

**LDB-01 — Hai database, hai vai trò:**

| | Database trên máy (file này) | Database trên cloud ([10](10-database-d1.md)) |
|--|------------------------------|-----------------------------------------------|
| Công nghệ | IndexedDB qua **Dexie** | Cloudflare **D1** (SQLite) |
| Nằm ở | Trình duyệt của từng thiết bị | Cloudflare |
| Là nguồn sự thật? | **Không**: chỉ là bản sao + hàng đợi gửi | **Có** |
| Chứa | Bản sao menu/giá/NV/khách/tồn kho, đơn trong ngày, hàng đợi gửi (outbox) | Toàn bộ dữ liệu nghiệp vụ, nhật ký, sổ sách |
| Mất dữ liệu thì | Tải lại từ cloud (trừ outbox chưa gửi) | Khôi phục từ sao lưu |

**LDB-02 — Mỗi ứng dụng lưu gì:**

| Ứng dụng | Lưu trên máy |
|----------|--------------|
| **POS** | Đầy đủ các bảng ở LDB-03 |
| **Quản lý** | Chỉ `meta` (token, cài đặt) và cache đọc của TanStack Query. Không có outbox: Quản lý cần mạng |
| **Màn hình khách** | Chỉ `meta` (device token, thông tin quán, logo, QR Zalo OA) |
| **Print Bridge** | Không dùng IndexedDB. Lưu cấu hình + lệnh in chưa xong vào file JSON trên máy |

## Bảng trên POS

**LDB-03 — Danh sách bảng** (Dexie, database tên `pos-<store_id>`):

| Bảng | Khóa / index | Nội dung | Nguồn |
|------|--------------|----------|-------|
| `meta` | `key` | device token, session token, thông tin quán, `snapshot_version`, giờ đồng bộ gần nhất, bộ đếm số thứ tự | Server + máy |
| `categories`, `items`, `units`, `option_groups`, `options` | `id`; `items`: `category_id` | Menu và giá | `GET /bootstrap` |
| `promotions` | `id` | Khuyến mãi đang chạy | `GET /bootstrap` |
| `staff` | `id` | NV của quán + **mã băm PIN offline** (LDB-09) | `GET /bootstrap` |
| `permissions` | `role` | Bảng phân quyền | `GET /bootstrap` |
| `tables` | `id` | Sơ đồ bàn | `GET /bootstrap` |
| `stock` | `product_id` | Tồn kho gần nhất | `bootstrap` + sự kiện `stock.changed` |
| `customers` | `id`, `&phone` | Khách đã mua trong 90 ngày: SĐT, tên, điểm | `GET /bootstrap` + cập nhật khi bán |
| `orders` | `id`, `business_date`, `status` | Đơn **của ngày hôm nay và hôm qua**: để xem lịch sử, in lại, bàn đang mở | Máy tạo + server |
| `outbox` | `id`, `created_at`, `status` | Hàng đợi gửi lên server ([OFF-03](06-offline-sync.md)) | Máy tạo |

**LDB-04 — Cùng quy ước dữ liệu với server:** tiền là số nguyên đồng, khối lượng là gram, số lượng là phần nghìn, id là UUIDv7 ([API-03](03-api-conventions.md)). Kiểu dữ liệu lấy từ `packages/shared`, không tự định nghĩa lại.

## Làm mới dữ liệu

**LDB-05 — Bản chụp (snapshot):** `GET /bootstrap` trả toàn bộ dữ liệu tham chiếu kèm `snapshot_version`.
- Gọi khi mở app, khi nhận `menu.changed`, và mỗi 15 phút nếu có mạng.
- Gửi `If-None-Match: <snapshot_version>`. Không có gì đổi thì server trả `304`.
- Ghi đè các bảng tham chiếu trong **1 transaction Dexie**, để không bao giờ có lúc menu mới nhưng giá cũ.

**LDB-06 — Cập nhật lẻ:** các sự kiện realtime (`stock.changed`, `order.paid`…) cập nhật đúng bản ghi liên quan, không tải lại toàn bộ.

## Dung lượng & dọn dẹp

**LDB-07 — Dọn dẹp:**
- `orders`: xóa đơn cũ hơn 2 ngày kinh doanh, **chỉ khi** đơn đó đã đồng bộ xong.
- `outbox`: **không bao giờ tự xóa** mục chưa được server xác nhận.
- `customers`: chỉ giữ khách có giao dịch trong 90 ngày.
- Tổng dung lượng mục tiêu ≤ 50 MB.

**LDB-08 — Chống trình duyệt tự xóa dữ liệu:**
- Gọi `navigator.storage.persist()` khi mở app lần đầu.
- **iPad/iPhone:** Safari có thể xóa dữ liệu web sau 7 ngày không mở. App **phải được cài lên màn hình chính** (PWA) để tránh việc này. Màn hướng dẫn cài đặt nói rõ điều này ([TECH-16](../design-system/02-tech-stack.md)).
- Nếu outbox có mục chờ gửi quá 24 giờ, POS hiện cảnh báo đỏ.

## Bảo mật trên máy

**LDB-09 — PIN offline:** để đăng nhập được khi mất mạng, server gửi xuống **mã băm PIN riêng cho thiết bị đó**: PBKDF2 với salt riêng của máy, **không** dùng chung mã băm với server, không có pepper. Giới hạn:
- Chỉ NV đã từng đăng nhập online trên máy này trong 7 ngày gần nhất mới đăng nhập offline được.
- Sai 5 lần → khóa máy cho tới khi có mạng.
- Mọi lần đăng nhập offline đều được ghi vào nhật ký khi đồng bộ.

**LDB-10 — Thu hồi thiết bị:** khi server trả `401 DEVICE_REVOKED` hoặc người dùng bấm "Gỡ thiết bị", app **xóa toàn bộ database trên máy**. Nếu outbox còn mục chưa gửi thì phải gửi xong hoặc QL xác nhận bỏ.

**LDB-11 — Không lưu trên máy:** lãi lỗ, giá vốn, dữ liệu gian lận, danh sách khách đầy đủ, SĐT của khách quá 90 ngày.

## Nâng cấp cấu trúc

**LDB-12 — Phiên bản Dexie:** mỗi lần đổi bảng hoặc index thì tăng `db.version(n)` và viết hàm `upgrade`. Nâng cấp **không được làm mất outbox**. Bảng tham chiếu có thể xóa đi rồi tải lại từ `/bootstrap`.

## Lịch sử thay đổi

| Version | Ngày | Nội dung |
|---------|------|----------|
| 0.2 | 12/12/2026 | Tách từ file database cũ theo yêu cầu chủ dự án: database trên máy riêng, D1 riêng |
