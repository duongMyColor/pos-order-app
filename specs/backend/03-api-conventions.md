# 03 · Quy ước API

> Status: **Approved** | Version: 0.2 | Cập nhật: 12/12/2026 | Mục lục: [README](README.md)

**API-01 — Đường dẫn:** `/api/v1/<module>/<tài nguyên>`, danh từ số nhiều, chữ thường, gạch ngang. Ví dụ: `/api/v1/orders`, `/api/v1/stock/checks`. Thay đổi phá vỡ tương thích → `/api/v2`, giữ v1 tới khi mọi POS đã cập nhật.

**API-02 — Phương thức:** `GET` đọc · `POST` tạo hoặc hành động (`/orders/:id/void`) · `PATCH` sửa một phần. **Không có `DELETE`** cho dữ liệu tiền, kho, nhật ký: chỉ có hủy, có ghi lý do ([features/audit-log.md](../features/audit-log.md)).

**API-03 — Đơn vị dữ liệu:**

| Loại | Kiểu JSON | Đơn vị | Ví dụ |
|------|-----------|--------|-------|
| Tiền | số nguyên | **đồng** | `165000` |
| Khối lượng | số nguyên | **gram** | 3,5 kg → `3500` |
| Số lượng con/phần | số nguyên | **phần nghìn** | nửa con → `500`, 1 con → `1000` |
| Phần trăm | số nguyên | **phần nghìn** (‰) | 2,5% → `25` |
| Thời gian | chuỗi | ISO 8601 UTC | `"2026-12-12T07:30:00.000Z"` |
| Ngày kinh doanh | chuỗi | `YYYY-MM-DD` theo giờ VN | `"2026-12-12"` |
| ID | chuỗi | UUIDv7 | — |

Không bao giờ dùng số thực (float) cho tiền, kho hay điểm.

**API-04 — Định dạng lỗi** (mọi lỗi đều trả về dạng này):

```json
{ "error": { "code": "STOCK_NOT_ENOUGH", "message": "Vịt quay chỉ còn 0,5 con", "details": { } } }
```

| HTTP | Khi nào |
|------|---------|
| 400 | Dữ liệu sai (lỗi Zod: `details` ghi từng trường) |
| 401 | Chưa đăng nhập hoặc phiên hết hạn |
| 403 | Không đủ quyền; `code` ghi quyền thiếu, ví dụ `PERM_REQUIRED:stock.discard` |
| 409 | Xung đột: đã chốt ca, bàn đã thanh toán, trùng khóa |
| 422 | Sai quy tắc nghiệp vụ: vượt hạn mức chi, tổng tiền lệch với server |
| 429 | Gọi quá nhiều (nhập PIN sai liên tục) |

`code` là hằng số tiếng Anh viết HOA, khai báo trong `packages/shared/errors.ts`. `message` là tiếng Việt, hiển thị được ngay cho NV.

**API-05 — Chống ghi trùng (bắt buộc với mọi `POST` ghi tiền/kho):**
- Client gửi header `Idempotency-Key` (UUIDv7, chính là id đơn/phiếu do client tạo).
- Server lưu khóa vào bảng `idempotency_keys` (giữ 7 ngày). Gặp lại khóa cũ thì **trả lại đúng kết quả lần trước**, không ghi lần hai.
- Nhờ vậy POS gửi lại bao nhiêu lần cũng an toàn: mạng chập chờn, hay đồng bộ offline ([06](06-offline-sync.md)).

**API-06 — Phân trang:** dùng con trỏ `?cursor=<id>&limit=50` (tối đa 200). Phản hồi: `{ "items": [], "next_cursor": "…" | null }`.

**API-07 — Bối cảnh mỗi request:** middleware gắn `store_id`, `staff_id`, `device_id`, `role` lấy từ phiên ([04](04-auth-security.md)). Không nhận `store_id` hay `staff_id` từ body.

**API-08 — Ghi nhật ký:** mọi hành động ghi tiền, kho, quyền, hủy đều ghi `audit_log` **trong cùng batch** với thay đổi ([DB-05](10-database-d1.md)).

**API-09 — Phản hồi nhanh:** request trên đường bán hàng (tạo đơn, thanh toán) phải trả về ≤ 300 ms ở p95. Việc phụ (phát realtime, đẩy in, cập nhật thống kê) chạy sau bằng `ctx.waitUntil()`.

## Lịch sử thay đổi

| Version | Ngày | Nội dung |
|---------|------|----------|
| 0.1 | 12/12/2026 | Bản nháp đầu |
| 0.2 | 12/12/2026 | Chủ dự án duyệt BE1–BE6; tách database thành trên máy (09) và D1 (10) |
