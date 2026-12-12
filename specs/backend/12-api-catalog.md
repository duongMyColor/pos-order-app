# 12 · Danh sách API

> Status: **Approved** | Version: 0.2 | Cập nhật: 12/12/2026 | Mục lục: [README](README.md)
> Mức tổng quan: mỗi API ghi mục đích, quyền và spec nghiệp vụ. Chi tiết request/response viết bằng Zod schema trong `packages/shared`, đặt cùng tên.
> Quyền: tên quyền lấy theo [features/auth-permissions.md](../features/auth-permissions.md). ✱ = cần `Idempotency-Key`.

## Xác thực & thiết bị — [04](04-auth-security.md)

| Mã | API | Quyền | Mục đích |
|----|-----|-------|----------|
| EP-01 | `POST /auth/pair` | mã ghép | Ghép thiết bị, nhận device token |
| EP-02 | `POST /auth/pin` | device token | Đăng nhập PIN |
| EP-03 | `POST /auth/approve` | PIN QL/Chủ | Lấy approver token dùng 1 lần |
| EP-04 | `POST /auth/logout` | phiên | Đăng xuất / đổi người |
| EP-05 | `GET /me` | phiên | Thông tin người dùng, quyền, ca hiện tại |
| EP-06 | `GET/POST/PATCH /devices` | owner, manager | Danh sách, tạo mã ghép, thu hồi thiết bị |

## Bán hàng — [features/pos-order.md](../features/pos-order.md), [payment.md](../features/payment.md)

| Mã | API | Quyền | Mục đích |
|----|-----|-------|----------|
| EP-10 | `GET /bootstrap` | phiên | 1 lần gọi lấy menu, giá, KM, NV, bàn, tồn kho để lưu offline (OFF-02) |
| EP-11 | `POST /orders` ✱ | pos.sell | Tạo đơn (kèm thanh toán tiền mặt nếu có) |
| EP-12 | `POST /orders/:id/items` ✱ | pos.sell | Thêm món vào bàn đang mở |
| EP-13 | `POST /orders/:id/payments` ✱ | pos.sell | Thanh toán: tiền mặt, mở QR, trả cọc |
| EP-14 | `POST /orders/:id/void` ✱ | pos.voidNew / pos.itemVoid / pos.voidBill (theo loại hủy; NV cần PIN QL) | Hủy đơn / hủy món |
| EP-15 | `POST /orders/:id/ready` | pos.sell | Đánh dấu chặt xong |
| EP-16 | `POST /orders/:id/reprint` | pos.reprint | In lại |
| EP-17 | `GET /orders` | theo vai trò | Lịch sử đơn, lọc theo ngày/trạng thái |
| EP-18 | `GET /tables` | pos.sell | Sơ đồ bàn và trạng thái |
| EP-19 | `GET/POST/PATCH /preorders` ✱ | pos.preorder | Đơn đặt trước ([preorder.md](../features/preorder.md)) |

## Khách hàng & điểm — [customer-loyalty.md](../features/customer-loyalty.md)

| Mã | API | Quyền | Mục đích |
|----|-----|-------|----------|
| EP-20 | `GET /customers/lookup?phone=` | pos.sell | Tra khách theo SĐT |
| EP-21 | `POST /customers` ✱ | loyalty.create | Tạo khách mới bằng SĐT |
| EP-22 | `GET /customers` | manager, owner | Danh sách, top VIP |

## Kho — [inventory.md](../features/inventory.md), [raw-meat.md](../features/raw-meat.md), [ingredients.md](../features/ingredients.md)

| Mã | API | Quyền | Mục đích |
|----|-----|-------|----------|
| EP-30 | `POST /stock/in` ✱ | stock.in | Nhập lò |
| EP-31 | `POST /stock/discard` ✱ | stock.discard | Báo bỏ / hỏng (có thể cần duyệt) |
| EP-32 | `POST /stock/checks` ✱ | stock.close | Chốt kho: nhập tồn thực tế |
| EP-33 | `GET /stock` | theo vai trò | Tồn hiện tại, lịch sử, hao hụt |
| EP-34 | `POST /raw-meat/purchases` ✱ | stock.raw | Phiếu mua thịt sống (kèm ảnh → R2) |
| EP-35 | `POST /ingredients/purchases`, `/ingredients/checks` ✱ | manager | Nguyên liệu |
| EP-36 | `POST /uploads` | phiên | Lấy URL tải ảnh lên R2 |

## Ca, két, sổ chi — [shift-cashier.md](../features/shift-cashier.md), [expense.md](../features/expense.md)

| Mã | API | Quyền | Mục đích |
|----|-----|-------|----------|
| EP-40 | `POST /shifts/open` ✱ | pos.sell | Mở ca, tiền đầu ca |
| EP-41 | `POST /shifts/:id/close` ✱ | cash.close | Chốt ca (bị chặn nếu còn bàn mở hoặc outbox chưa gửi xong) |
| EP-42 | `POST /expenses` ✱ | cash.expense (theo hạn mức) | Ghi khoản chi |
| EP-43 | `GET /shifts`, `/expenses` | theo vai trò | Biên bản ca, sổ chi |

## Duyệt, nhật ký, báo cáo — [approval-workflow.md](../features/approval-workflow.md), [audit-log.md](../features/audit-log.md), [bookkeeping.md](../features/bookkeeping.md), [fraud-detection.md](../features/fraud-detection.md)

| Mã | API | Quyền | Mục đích |
|----|-----|-------|----------|
| EP-50 | `GET /approvals`, `POST /approvals/:id/resolve` ✱ | manager, owner | Duyệt từ xa |
| EP-51 | `GET /audit-log` | manager, owner | Nhật ký (chỉ đọc) |
| EP-52 | `GET /reports/dashboard` | report.revenue | KPI Tổng quan |
| EP-53 | `GET /reports/books/*` | report.profit (owner) | Sổ sách, lãi lỗ, thuế |
| EP-54 | `POST /books/lock` ✱ | owner | Khóa sổ |
| EP-55 | `GET /reports/fraud` | report.fraud (owner) | 24 tình huống gian lận |
| EP-56 | `GET/POST /payment-exceptions` ✱ | manager | Tiền QR không khớp (PAY-04) |

## Cài đặt (Chủ) — [menu-pricing.md](../features/menu-pricing.md), [promotions.md](../features/promotions.md)

| Mã | API | Quyền | Mục đích |
|----|-----|-------|----------|
| EP-60 | `GET/POST/PATCH /menu/*` | menu.price (owner) | Danh mục, món, đơn vị, giá, nhóm tùy chọn, bật/tắt hết món |
| EP-61 | `GET/POST/PATCH /promotions` | promo.edit (owner) | Khuyến mãi |
| EP-62 | `GET/POST/PATCH /staff` | staff.create | NV, vai trò, đặt lại PIN |
| EP-63 | `GET/PATCH /settings/permissions` | owner | Bảng phân quyền |
| EP-64 | `GET/PATCH /settings/store` | owner | Thông tin quán, tài khoản ngân hàng QR, máy in |

## Ngoài

| Mã | API | Xác thực | Mục đích |
|----|-----|----------|----------|
| EP-90 | `POST /webhooks/sepay` | API key SePay | Báo có ([07](07-payment-webhook.md)) |
| EP-91 | `GET /ws` | token | WebSocket StoreHub ([05](05-realtime.md)) |

## Lịch sử thay đổi

| Version | Ngày | Nội dung |
|---------|------|----------|
| 0.1 | 12/12/2026 | Bản nháp đầu |
| 0.2 | 12/12/2026 | Chủ dự án duyệt BE1–BE6; tách database thành trên máy (09) và D1 (10) |
