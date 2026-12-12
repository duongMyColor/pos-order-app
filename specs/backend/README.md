# Backend — Mục lục

> Status: **Approved** | Version: 0.2 | Cập nhật: 12/12/2026
> Nền tảng triển khai: **Cloudflare** (Workers, D1, Durable Objects, R2). Cấu hình tham khảo dự án `aptis-exams` (Workers + Static Assets + D1, `wrangler.jsonc`).

Bộ spec này quy định kiến trúc, công nghệ và quy tắc phía server cho POS. Cách tổ chức giống [design-system](../design-system/README.md): mỗi file một chủ đề, mỗi quy tắc có mã riêng.

**Nguyên tắc:**
1. **Chạy hoàn toàn trên Cloudflare.** Không có máy chủ riêng, trừ Print Bridge đặt tại quán.
2. **Quầy không bao giờ dừng bán.** Mất mạng vẫn bán tiền mặt, có mạng lại tự đồng bộ ([06](06-offline-sync.md)).
3. **Tiền và kho phải đúng tuyệt đối.** Lưu số nguyên, ghi theo nhóm nguyên tử, chống ghi trùng, nhật ký không xóa được.
4. **Mọi kiểm tra quyền đều làm ở server.** Frontend ẩn nút chỉ để tiện dùng, không dùng để bảo mật.

## Danh sách file

| # | File | Nội dung | Mã quy tắc |
|---|------|----------|-----------|
| 1 | [01-architecture.md](01-architecture.md) | Sơ đồ, thành phần Cloudflare, các luồng chính | `ARC-xx` |
| 2 | [02-tech-stack.md](02-tech-stack.md) | Công nghệ, cấu trúc repo, `wrangler.jsonc`, lệnh npm | `BTECH-xx` |
| 3 | [03-api-conventions.md](03-api-conventions.md) | Quy ước REST, lỗi, tiền/khối lượng/thời gian, chống ghi trùng | `API-xx` |
| 4 | [04-auth-security.md](04-auth-security.md) | Ghép thiết bị, đăng nhập PIN, phiên, phân quyền, bảo mật | `SEC-xx` |
| 5 | [05-realtime.md](05-realtime.md) | WebSocket qua Durable Object, danh sách sự kiện | `RT-xx` |
| 6 | [06-offline-sync.md](06-offline-sync.md) | Bán khi mất mạng, hàng đợi đồng bộ, số thứ tự | `OFF-xx` |
| 7 | [07-payment-webhook.md](07-payment-webhook.md) | VietQR + webhook báo có | `PAY-xx` |
| 8 | [08-print-bridge.md](08-print-bridge.md) | In hóa đơn và phiếu bếp qua Print Bridge | `PRN-xx` |
| 9 | [09-database-local.md](09-database-local.md) | **Database trên máy** (IndexedDB/Dexie): bảng, làm mới, dọn dẹp, bảo mật | `LDB-xx` |
| 10 | [10-database-d1.md](10-database-d1.md) | **Database trên cloud** (D1): quy ước bảng, ghi nguyên tử, migration, sao lưu, D1 cục bộ khi dev | `DB-xx` |
| 11 | [11-deployment-ops.md](11-deployment-ops.md) | Môi trường, CI/CD, secret, giám sát, chi phí | `OPS-xx` |
| 12 | [12-api-catalog.md](12-api-catalog.md) | Danh sách API theo module | `EP-xx` |

## Quyết định đã chốt (12/12/2026)

| # | Câu hỏi | Quyết định ✅ | File |
|---|---------|---------|------|
| BE1 | Database: **D1** (SQLite của Cloudflare, như dự án mẫu) hay PostgreSQL ngoài + Hyperdrive | **D1**: không phải thuê DB riêng, dữ liệu 1 quán rất nhỏ so với giới hạn 10 GB, có khôi phục theo thời điểm 30 ngày | [10](10-database-d1.md) |
| BE2 | Framework API | **Hono**: nhẹ, viết riêng cho Workers. NestJS không chạy tốt trên Workers | [02](02-tech-stack.md) |
| BE3 | Cổng báo có chuyển khoản | **SePay**: webhook đơn giản, hỗ trợ nhiều ngân hàng | [07](07-payment-webhook.md) |
| BE4 | In khi quán mất internet | **Bản đầu:** in qua cloud; mất mạng thì lệnh in xếp hàng, có mạng in bù, phiếu bếp gọi miệng. **Bản sau:** in trực tiếp qua mạng LAN | [08](08-print-bridge.md) |
| BE5 | 1 quán hay nhiều chi nhánh | **Thiết kế sẵn nhiều chi nhánh** (mọi bảng có `store_id`), bản đầu dùng 1 | [10](10-database-d1.md) |
| BE6 | Gói Cloudflare | **Workers Paid ($5/tháng)**: gói Free chỉ cho 10 ms CPU mỗi request, không đủ khi chốt ca hay xuất báo cáo | [11](11-deployment-ops.md) |

## Thay đổi kéo theo ở spec khác (đã duyệt và đã sửa 12/12/2026)

| # | File | Trước | Đã đổi thành |
|---|------|----------|---------------|
| C1 | [DESIGN.md](../DESIGN.md) mục 5 | Node.js (NestJS) + Socket.IO, PostgreSQL, sơ đồ kiến trúc | Cloudflare Workers (Hono) + Durable Objects WebSocket, D1; vẽ lại sơ đồ theo [01](01-architecture.md) |
| C2 | [DESIGN.md](../DESIGN.md) mục 4.10 | "Máy in phiếu bếp dùng kết nối LAN, không phụ thuộc internet" | Theo BE4 |
| C3 | [design-system/02-tech-stack.md](../design-system/02-tech-stack.md) TECH-01 | Realtime: `socket.io-client` | `partysocket` (~3 KB, WebSocket tự kết nối lại) |
| C4 | [ui/customer-display.md](../ui/customer-display.md), [KDS.md](../KDS.md) | "qua Socket.IO" | "qua WebSocket (Durable Object)" |
| C5 | [data-model/entities.md](../data-model/entities.md) | Kiểu `UUID`, `decimal` | Theo quy ước D1 ở [10](10-database-d1.md): id `TEXT`, tiền `INTEGER` (đồng), khối lượng `INTEGER` (gram) |
| C6 | [ui/customer-display.md](../ui/customer-display.md) mục Thiết bị | URL `/customer-display`, "Không cần đăng nhập" | URL `/display`; không cần PIN, ghép thiết bị 1 lần (duyệt 12/12/2026, cùng đợt 12 v0.4) |

## Lịch sử thay đổi

| Version | Ngày | Nội dung |
|---------|------|----------|
| 0.1 | 12/12/2026 | Bản nháp đầu, thiết kế cho Cloudflare |
| 0.2 | 12/12/2026 | Chủ dự án duyệt BE1–BE6; tách database thành trên máy (09) và D1 (10) |
| 0.3 | 12/12/2026 | Chủ dự án duyệt: 12 v0.4 (quyền mở ca, thêm endpoint), 10 v0.3 (ngoại lệ DB-05), C6 (URL màn khách) |
