# 06 · Bán khi mất mạng & Đồng bộ

> Status: **Approved** | Version: 0.2 | Cập nhật: 12/12/2026 | Mục lục: [README](README.md)
> Nghiệp vụ: [DESIGN.md](../DESIGN.md) mục 4.10 — mất mạng vẫn bán được (tiền mặt).

**OFF-01 — Những gì làm được khi mất mạng:**

| Được | Không được (cần mạng) |
|------|------------------------|
| Bán nhanh, thu **tiền mặt** | Thu QR (cần webhook ngân hàng) |
| Mở bàn, thêm món | Hủy hóa đơn đã thanh toán, các việc cần QL duyệt từ xa |
| Tích điểm cho khách **đã có trong máy** (cộng điểm sau) | Đổi điểm (tránh dùng điểm 2 lần) |
| Ghi sổ chi trong hạn mức NV | Chốt ca, chốt kho |
| Xem menu, giá, tồn kho (bản lưu gần nhất) | Sửa menu, giá, phân quyền |

**OFF-02 — Dữ liệu lưu sẵn trên POS** (chi tiết bảng, dọn dẹp, bảo mật: [09-database-local.md](09-database-local.md)): menu, giá, khuyến mãi đang chạy, NV + mã băm PIN của quán (để đăng nhập offline), danh sách khách đã từng mua (SĐT + tên + điểm), tồn kho gần nhất. Tải lại khi mở app và khi nhận `menu.changed` / `stock.changed`.

**OFF-03 — Hàng đợi gửi (outbox):**
- Mọi thao tác ghi đều vào bảng `outbox` trong IndexedDB **trước**, rồi mới gửi lên server, kể cả lúc đang có mạng. Như vậy chỉ có 1 đường xử lý.
- Mỗi mục có `id` (UUIDv7, dùng làm `Idempotency-Key`), `endpoint`, `body`, `created_at`, `tries`.
- Gửi **lần lượt theo thứ tự**. Thành công thì xóa khỏi hàng đợi. Lỗi mạng thì thử lại, chờ lâu dần. Lỗi 4xx thì đánh dấu "cần xử lý" và báo QL.

**OFF-04 — Số thứ tự đơn khi offline:** POS tiếp tục đếm từ số cuối cùng nhận từ server, thêm hậu tố máy nếu quán có nhiều POS (ví dụ `46`, hoặc `46B`). Lúc đồng bộ, server **giữ nguyên số đã in cho khách**, không đánh lại. StoreHub cập nhật bộ đếm thành số lớn nhất đã thấy.

**OFF-05 — Thời gian:** đơn offline giữ `created_at` theo giờ của POS. Server ghi thêm `synced_at`. Báo cáo dùng `created_at`. Nếu giờ POS lệch so với server quá 5 phút, server cảnh báo để chỉnh giờ máy.

**OFF-06 — Server tính lại khi nhận đơn offline:** tính lại tổng tiền và khuyến mãi theo bảng giá có hiệu lực **tại `created_at`**. Nếu lệch thì vẫn nhận đơn (vì tiền đã thu thật), nhưng gắn cờ `price_mismatch` và báo Chủ.

**OFF-07 — Báo trạng thái:** POS hiện `OfflineBanner` ([CMP-B, 10](../design-system/10-components-base.md)) cùng số mục đang chờ gửi. **Không cho chốt ca khi hàng đợi chưa gửi hết.**

## Lịch sử thay đổi

| Version | Ngày | Nội dung |
|---------|------|----------|
| 0.1 | 12/12/2026 | Bản nháp đầu |
| 0.2 | 12/12/2026 | Chủ dự án duyệt BE1–BE6; tách database thành trên máy (09) và D1 (10) |
