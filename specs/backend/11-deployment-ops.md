# 11 · Triển khai & Vận hành

> Status: **Approved** | Version: 0.2 | Cập nhật: 12/12/2026 | Mục lục: [README](README.md)

**OPS-01 — Môi trường:**

| Môi trường | Worker | D1 / R2 | Dùng cho |
|------------|--------|---------|----------|
| local | `wrangler dev` | Bản cục bộ (`--local`) | Phát triển |
| staging | `pos-app-staging` | `pos-db-staging`, `pos-files-staging` | Thử trước khi lên thật, dữ liệu giả |
| production | `pos-app` | `pos-db`, `pos-files` | Quán dùng thật |

**OPS-02 — Tên miền:** gắn tên miền riêng của quán qua Cloudflare (ví dụ `pos.<tên-miền>`). Staging dùng `staging.pos.<tên-miền>`.

**OPS-03 — Triển khai** (GitHub Actions):
1. Pull request: lint + typecheck + test (Vitest pool Workers) + kiểm tra dung lượng bundle ([PERF-04](../design-system/01-devices-performance.md)).
2. Merge vào `master`: tự triển khai **staging** (migrate remote staging → `wrangler deploy --env staging`).
3. Production: chạy **bằng tay** (workflow_dispatch). Thứ tự: migrate remote → deploy.
4. Không triển khai production vào giờ cao điểm (11h–13h, 17h–19h, [DESIGN.md](../DESIGN.md) 3.6).

**OPS-04 — Secret trong CI:** `CLOUDFLARE_API_TOKEN` (quyền tối thiểu: Workers, D1, R2 của 1 tài khoản) và `CLOUDFLARE_ACCOUNT_ID` lưu trong GitHub Secrets. Máy dev đặt trong `.env`, không commit, như dự án mẫu.

**OPS-05 — Quay lui:** `wrangler rollback` về bản trước. Vì migration chỉ thêm, không phá vỡ (DB-07), quay lui code không cần quay lui database.

**OPS-06 — Cập nhật PWA:** service worker báo "Có bản mới". POS **chỉ cập nhật khi giỏ hàng trống** và không đang thu tiền, không bao giờ tự tải lại giữa lúc bán.

**OPS-07 — Giám sát:**
- Workers Observability (`observability.enabled`): log có cấu trúc JSON gồm `request_id`, `store_id`, `route`, `ms`, `status`.
- Cảnh báo (Cloudflare Notifications): tỷ lệ lỗi 5xx > 1%, webhook SePay lỗi, Print Bridge mất kết nối > 5 phút trong giờ mở cửa.
- Không ghi PIN, token hay SĐT đầy đủ vào log.

**OPS-08 — Chi phí ước tính** (1 quán):

| Mục | Chi phí |
|-----|---------|
| Workers Paid (gồm Workers, DO, D1, Static Assets trong hạn mức) | **$5/tháng** (BE6) |
| R2 (< 10 GB ảnh + backup) | ~ $0–0,15/tháng |
| Tên miền | ~ 250–350k/năm |
| SePay | Theo gói SePay |

**OPS-09 — Giới hạn cần nhớ:** request Worker tối đa 30 giây CPU (gói Paid); D1 tối đa 10 GB/database; tin WebSocket ≤ 1 MB; R2 không giới hạn dung lượng. Báo cáo dài (xuất cả năm) chạy nền bằng cron, kết quả lưu vào R2.

## Lịch sử thay đổi

| Version | Ngày | Nội dung |
|---------|------|----------|
| 0.1 | 12/12/2026 | Bản nháp đầu |
| 0.2 | 12/12/2026 | Chủ dự án duyệt BE1–BE6; tách database thành trên máy (09) và D1 (10) |
