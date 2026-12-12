# 10 · Database trên cloud (Cloudflare D1)

> Status: **Approved** | Version: 0.3 | Cập nhật: 12/12/2026 | Mục lục: [README](README.md)
> Bảng nghiệp vụ: [data-model/entities.md](../data-model/entities.md). File này chỉ quy định **cách lưu** trên D1, nguồn sự thật của hệ thống.
> Database trên từng thiết bị (IndexedDB): xem [09-database-local.md](09-database-local.md).

**DB-01 — D1 (BE1):** 1 database `pos-db` cho production, 1 cho staging, và bản cục bộ khi dev. Dữ liệu 1 quán (vài trăm đơn/ngày, khoảng 100 MB/năm) rất nhỏ so với giới hạn 10 GB của D1.

**DB-02 — Quy ước kiểu dữ liệu** (SQLite):

| Dữ liệu | Kiểu D1 | Ghi chú |
|---------|---------|---------|
| ID | `TEXT` | UUIDv7, client hoặc server tạo |
| Tiền | `INTEGER` | Đồng ([API-03](03-api-conventions.md)) |
| Khối lượng | `INTEGER` | Gram |
| Số lượng con/phần, hệ số quy đổi | `INTEGER` | Phần nghìn (nửa con = 500) |
| Thời gian | `INTEGER` | Unix milliseconds UTC |
| Ngày kinh doanh | `TEXT` | `YYYY-MM-DD` giờ VN, có index |
| Trạng thái / enum | `TEXT` + `CHECK (... IN (...))` | — |
| Boolean | `INTEGER` 0/1 | — |
| JSON (tùy chọn món đã chụp lại) | `TEXT` | `options_json` |

**DB-03 — Cột bắt buộc trên mọi bảng nghiệp vụ:** `id`, `store_id` (BE5: sẵn sàng nhiều chi nhánh), `created_at`, `updated_at`. Bảng có thao tác hủy có thêm `voided_at`, `voided_by`, `void_reason`. Mọi truy vấn đều lọc theo `store_id`.

**DB-04 — Ghi nguyên tử:** D1 không hỗ trợ transaction kiểu `BEGIN … COMMIT` qua nhiều request. Mọi thao tác nhiều bảng (đơn + món + thanh toán + kho + điểm + nhật ký) dùng **`db.batch([...])`**: tất cả thành công hoặc tất cả hủy. Không ghi rời rạc từng câu.

**DB-05 — Nhật ký không xóa được:** bảng `audit_log` có trigger SQLite chặn sửa/xóa:

```sql
CREATE TRIGGER audit_log_no_update BEFORE UPDATE ON audit_log
BEGIN SELECT RAISE(ABORT, 'audit_log is append-only'); END;
CREATE TRIGGER audit_log_no_delete BEFORE DELETE ON audit_log
BEGIN SELECT RAISE(ABORT, 'audit_log is append-only'); END;
```

Áp dụng tương tự cho `payments`, `stock_logs`, `point_logs`: chỉ thêm dòng, sửa sai bằng dòng điều chỉnh ([features/audit-log.md](../features/audit-log.md)).

Ngoại lệ duy nhất (trigger chỉ cho sửa đúng các cột này, mọi cột khác vẫn bị chặn):
- `stock_logs`: cột hủy phiếu (`void`, `void_reason`, người hủy, thời điểm hủy), **chỉ 1 lần**, để phiếu đã hủy vẫn hiện gạch ngang kèm người hủy và lý do ([inventory.md](../features/inventory.md) "Sửa / Hủy phiếu kho"). Số lượng, mặt hàng không sửa được, nên "số cũ vẫn lưu".
- `payments`: `bank_ref` và `qr_unmatched`, để khớp tiền QR với giao dịch ngân hàng sau khi đã ghi thanh toán ([07](07-payment-webhook.md), PAY-04).

**DB-06 — Bảng kỹ thuật thêm** (ngoài entities.md): `devices`, `sessions`, `pairing_codes`, `idempotency_keys`, `print_jobs`, `bank_transactions`, `daily_summaries` (số liệu tổng hợp sẵn mỗi đêm cho báo cáo nhanh).

**DB-07 — Migration:**
- Sửa `apps/worker/src/db/schema.ts` → `npm run db:generate` → file SQL mới `NNNN_<tên>.sql` trong `migrations/` (đánh số như dự án mẫu).
- Áp dụng: `db:migrate:local` khi dev; `db:migrate:remote` trên staging trước, rồi production.
- **Không sửa file migration đã chạy.** Chỉ thêm file mới. Thay đổi phá vỡ (xóa cột, đổi tên) làm qua 2 bước: thêm cột mới → chuyển dữ liệu → bản sau mới xóa cột cũ.

**DB-08 — Index:** mọi truy vấn trên đường bán hàng phải có index. Tối thiểu: `(store_id, business_date)` trên orders, payments, stock_logs; `(store_id, phone)` UNIQUE trên customers; `bank_ref` UNIQUE trên payments.

**DB-09 — Sao lưu:**
- D1 **Time Travel**: khôi phục về bất kỳ thời điểm nào trong 30 ngày (gói Paid).
- Thêm: cron 0:00 giờ VN xuất toàn bộ DB (`wrangler d1 export` qua API) vào R2 `backups/YYYY-MM-DD.sql`, giữ 90 ngày.
- Mỗi quý thử khôi phục bản sao lưu vào staging một lần.

**DB-10 — Khóa sổ:** dữ liệu của ngày đã khóa sổ ([features/bookkeeping.md](../features/bookkeeping.md)) không sửa được. Server kiểm tra `business_date` so với ngày đã khóa trước mọi lệnh ghi.

**DB-11 — D1 chạy cục bộ khi phát triển** (giống dự án mẫu):
- `wrangler dev` dùng bản D1 cục bộ, dữ liệu lưu trong `.wrangler/state/` (gitignore).
- `npm run db:migrate:local` áp dụng migration vào bản cục bộ.
- `npm run db:seed:local` nạp dữ liệu mẫu từ `apps/worker/seed/*.sql`: quán mẫu, menu vịt/gà/heo, NV với PIN mẫu.
- `npm run db:reset:local` xóa `.wrangler/state/` rồi migrate + seed lại.
- **Không bao giờ** dùng dữ liệu thật của quán trong bản cục bộ hoặc staging.

## Lịch sử thay đổi

| Version | Ngày | Nội dung |
|---------|------|----------|
| 0.1 | 12/12/2026 | Bản nháp đầu |
| 0.2 | 12/12/2026 | Chủ dự án duyệt BE1–BE6; tách database thành trên máy (09) và D1 (10) |
| 0.3 | 12/12/2026 | Chủ dự án duyệt: DB-05 ghi rõ ngoại lệ cột được sửa của `stock_logs` (hủy phiếu, 1 lần) và `payments` (`bank_ref`, `qr_unmatched`) |
