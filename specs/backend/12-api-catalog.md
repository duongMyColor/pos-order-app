# 12 · Danh sách API

> Status: **Approved** | Version: 1.0 | Cập nhật: 13/12/2026 | Mục lục: [README](README.md)
> Mức tổng quan: mỗi API ghi mục đích, quyền và spec nghiệp vụ. Chi tiết request/response viết bằng Zod schema trong `packages/shared`, đặt cùng tên.
> Quyền: tên quyền lấy theo [features/auth-permissions.md](../features/auth-permissions.md). ✱ = cần `Idempotency-Key`.

## Xác thực & thiết bị — [04](04-auth-security.md)

| Mã | API | Quyền | Mục đích |
|----|-----|-------|----------|
| EP-01 | `POST /auth/pair` | mã ghép | Ghép thiết bị, nhận device token |
| EP-02 | `POST /auth/pin` | device token | Đăng nhập PIN |
| EP-02a | `POST /auth/manage-pin` | chỉ PIN (Chủ / QL); rate limit theo IP | Đăng nhập Quản lý không cần ghép thiết bị ([SEC-04](04-auth-security.md)) |
| EP-03 | `POST /auth/approve` | PIN QL/Chủ | Lấy approver token dùng 1 lần |
| EP-04 | `POST /auth/logout` | phiên | Đăng xuất / đổi người |
| EP-05 | `GET /me` | phiên | Thông tin người dùng, quyền, ca hiện tại |
| EP-06 | `GET/POST/PATCH /devices` | owner, manager | Danh sách, tạo mã ghép (`pos` · `display` · `print_bridge`), thu hồi thiết bị |
| EP-07 | `GET /auth/staff` | device token | Danh sách NV có PIN để chọn ở màn đăng nhập (không trả PIN/hash) |

## Bán hàng — [features/pos-order.md](../features/pos-order.md), [payment.md](../features/payment.md)

| Mã | API | Quyền | Mục đích |
|----|-----|-------|----------|
| EP-10 | `GET /bootstrap` | phiên; màn khách: device token `display` | 1 lần gọi lấy menu, giá, KM, NV, bàn, tồn kho để lưu offline (OFF-02). Màn khách chỉ nhận thông tin quán + hàng đợi số hôm nay (đang làm / đã xong) để hiện lại đúng sau khi nối lại mạng |
| EP-11 | `POST /orders` ✱ | pos.sell | Tạo đơn (kèm thanh toán tiền mặt nếu có). Đơn app (Grab/Shopee…) nhận thêm `phone`, `address` (tùy chọn) |
| EP-12 | `POST /orders/:id/items` ✱ | pos.sell | Thêm món vào bàn đang mở |
| EP-12a | `POST /orders/:id/move` | pos.sell | Chuyển bàn (bàn đích phải trống) |
| EP-12b | `POST /orders/:id/kitchen` | pos.sell | Gửi bếp đơn hẹn (in phiếu bếp, trừ kho) |
| EP-13 | `POST /orders/:id/payments` ✱ | pos.sell | Thanh toán: tiền mặt, mở QR, trả cọc. Cọc lớn hơn tổng đơn → trả lại phần dư theo `excess_refund` (`cash` / `ck`) |
| EP-14a | `POST /pos/cart-cleared` ✱ | pos.sell (từ lần 4 trong ngày NV cần PIN QL — `pos.clearCart`) | Ghi nhật ký xóa giỏ chưa thanh toán ([pos-order.md](../features/pos-order.md) "Xóa đơn") |
| EP-14 | `POST /orders/:id/void` ✱ | pos.voidNew / pos.itemVoid / pos.voidBill (theo loại hủy; NV cần PIN QL) | Hủy đơn / hủy món |
| EP-15 | `POST /orders/:id/ready` | pos.sell | Đánh dấu chặt xong |
| EP-15a | `POST /orders/:id/served` | pos.sell | Khách đã lấy hàng → gỡ số khỏi danh sách "đã xong" trên POS và màn khách |
| EP-16 | `POST /orders/:id/reprint` | pos.reprint | In lại |
| EP-17 | `GET /orders` | theo vai trò | Lịch sử đơn, lọc theo ngày/trạng thái |
| EP-18 | `GET /tables` | pos.sell | Sơ đồ bàn và trạng thái |
| EP-19 | `GET/POST/PATCH /preorders` ✱ | GET/POST: pos.sell; PATCH (sửa giờ hẹn, tên, SĐT, ghi chú): pos.preorder | Đơn đặt trước ([preorder.md](../features/preorder.md)) |

## Khách hàng & điểm — [customer-loyalty.md](../features/customer-loyalty.md)

| Mã | API | Quyền | Mục đích |
|----|-----|-------|----------|
| EP-20 | `GET /customers/lookup?phone=` | pos.sell | Tra khách theo SĐT |
| EP-21 | `POST /customers` ✱ | loyalty.create | Tạo khách mới bằng SĐT |
| EP-22 | `GET /customers` | manager, owner | Danh sách, top VIP |
| EP-22a | `GET /customers/search?q=` | manager, owner | Tìm khách theo tên / SĐT |
| EP-22b | `GET /customers/:id/history` | manager, owner | Lịch sử mua và biến động điểm của 1 khách |
| EP-22c | `GET /customers/report` | manager, owner | Báo cáo khách hàng theo số ngày: tỷ lệ đơn có SĐT, khách quay lại |
| EP-22d | `GET /customers/stats` | manager, owner | 4 thẻ số Khách hàng & tích điểm: thành viên, TB lần mua, điểm đã tích, điểm đã dùng |

## Kho — [inventory.md](../features/inventory.md), [raw-meat.md](../features/raw-meat.md), [ingredients.md](../features/ingredients.md)

| Mã | API | Quyền | Mục đích |
|----|-----|-------|----------|
| EP-30 | `POST /stock/in` ✱ | stock.in | Nhập lò |
| EP-31 | `POST /stock/discard` ✱ | stock.discard | Báo bỏ / hỏng (có thể cần duyệt) |
| EP-32 | `POST /stock/checks` ✱ | stock.close | Chốt kho: nhập tồn thực tế |
| EP-33 | `GET /stock` | theo vai trò | Tồn hiện tại; mỗi thành phẩm kèm `sold_out_at` (giờ bán hết gần nhất) |
| EP-33a | `GET /stock/history?type=in\|out\|count\|ingredient` | theo vai trò | Lịch sử nhập lò / bỏ-hỏng / chốt kho; `ingredient` = phiếu mua và kiểm kê nguyên liệu |
| EP-33b | `POST /stock/logs/:id/edit`, `POST /stock/logs/:id/void` | stock.edit / stock.void | Sửa / hủy phiếu kho: QL → tạo yêu cầu chờ Chủ duyệt (202), Chủ → áp dụng ngay; không tự duyệt cho mình |
| EP-33c | `GET /stock/shrink`, `GET /stock/suggest` | theo vai trò | Hao hụt; gợi ý số lượng nhập lò cho ngày mai; `suggest` trả thêm `sold_last_week` |
| EP-33d | `POST /stock/products`, `PATCH /stock/products/:id` | owner (thêm) / owner + manager (sửa) | Thêm / sửa / ngưng mặt hàng kho; QL không đổi giá vốn, số g/con, ngưng bán; ghi nhật ký `stock.product` |
| EP-34 | `POST /raw-meat/purchases` ✱ | stock.raw | Phiếu mua thịt sống (kèm ảnh → R2) |
| EP-34a | `GET /raw-meat`, `GET /raw-meat/purchases`, `GET /raw-meat/history`, `GET /raw-meat/alerts` | stock.raw | Tồn thịt sống, danh sách phiếu mua, lịch sử, cảnh báo |
| EP-34b | `POST /raw-meat/purchases/:id/void` | stock.raw | Hủy phiếu mua thịt sống (có lý do) |
| EP-34c | `GET/POST /raw-meat/losses` ✱, `POST /raw-meat/counts` ✱ | stock.raw | Báo hao hụt thịt sống; kiểm đếm tồn |
| EP-34d | `POST /raw-meat/farm-reconcile` ✱ | owner | Đối chiếu công nợ với trại |
| EP-35 | `POST /ingredients/purchases`, `/ingredients/checks` ✱ | manager, owner | Nguyên liệu: phiếu mua, kiểm kê |
| EP-35a | `GET/POST /ingredients`, `PATCH /ingredients/:id`, `POST /ingredients/defaults` | manager, owner | Danh mục nguyên liệu; tạo danh mục mặc định |
| EP-35b | `GET /ingredients/purchases`, `GET /ingredients/checks` | manager, owner | Danh sách phiếu mua / kiểm kê |
| EP-35c | `POST /ingredients/purchases/:batch/void`, `POST /ingredients/purchases/:batch/pay` ✱ | manager, owner | Hủy phiếu mua; trả nợ nhà cung cấp |
| EP-36 | `POST /uploads` | phiên | Tải ảnh lên R2 (thân request là ảnh) → trả `key` |
| EP-36a | `GET /files/:key` | phiên | Xem ảnh đã tải (chỉ ảnh của quán mình) |

## Ca, két, sổ chi — [shift-cashier.md](../features/shift-cashier.md), [expense.md](../features/expense.md)

| Mã | API | Quyền | Mục đích |
|----|-----|-------|----------|
| EP-40 | `POST /shifts/open` ✱ | cash.close (QL/Chủ) | Mở ca, tiền đầu ca ([shift-cashier.md](../features/shift-cashier.md): "Ai: Quản lý") |
| EP-41 | `POST /shifts/:id/close` ✱ | cash.close | Chốt ca (bị chặn nếu còn bàn mở hoặc outbox chưa gửi xong) |
| EP-42 | `POST /expenses` ✱ | cash.expense (theo hạn mức) | Ghi khoản chi |
| EP-43 | `GET /shifts`, `/expenses` | theo vai trò | Biên bản ca, sổ chi; mỗi khoản chi kèm `flags` (`near_limit`, `split`) — [expense.md](../features/expense.md) |
| EP-44 | `GET /shifts/current` | phiên | Ca đang mở (tab "Ca của tôi"); số két máy tính chỉ trả cho người có cash.close |
| EP-45 | `POST /shifts/:id/count` | pos.sell | NV gửi số đếm két (giao ca bước 1) |
| EP-46 | `POST /expenses/:id/delete` | cash.expDelete | Xóa khoản chi (có lý do, ghi nhật ký) |
| EP-47 | `POST /shifts/:id/received` | owner | Chủ xác nhận đã nhận tiền nộp của ca đã chốt |

## Duyệt, nhật ký, báo cáo — [approval-workflow.md](../features/approval-workflow.md), [audit-log.md](../features/audit-log.md), [bookkeeping.md](../features/bookkeeping.md), [fraud-detection.md](../features/fraud-detection.md)

| Mã | API | Quyền | Mục đích |
|----|-----|-------|----------|
| EP-50 | `GET /approvals`, `POST /approvals/:id/resolve` ✱ | manager, owner | Duyệt từ xa |
| EP-51 | `GET /audit-log` | manager, owner | Nhật ký (chỉ đọc) |
| EP-52 | `GET /reports/dashboard` | report.revenue | KPI Tổng quan; kèm `channels` (doanh thu theo loại đơn), `funds` (mặt / QR / app), `top_items` (món bán chạy) cho thẻ Loại đơn & thanh toán + Món bán chạy của QL; `revenue_yesterday` để so với hôm qua — chỉ doanh thu, không có lãi / giá vốn |
| EP-52a | `GET /reports/owner-kpis` | owner | Tổng quan của Chủ trong ngày: doanh thu theo kênh/app, quỹ tiền mặt/ngân hàng/app, theo giờ, món bán chạy, chờ duyệt, bàn đang mở, đơn hẹn; `profit.pl` = các dòng thẻ Lãi lỗ hôm nay (doanh thu, phí app, giá vốn thịt / nguyên liệu / hàng bỏ, chi vận hành, chi phí cố định, thuế, lãi ròng) |
| EP-53 | `GET /reports/books/*` | report.profit (owner) | Sổ sách: `summary` (kèm `revenue_month`, `setup.assets`), `pl` (kèm `cogs_breakdown{meat[], ingredients[], waste{discard, meal, shrink}}`, `tax_rate`; món chưa có giá vốn → `cost` null; `days[]` chỉ ngày có số liệu, kèm `cogs`, `gross`), `ledger` (nhóm dạng danh sách cách dấu phẩy, `photo`, `ref_type`, `shift_id`, `compensated`, `can_adjust`), `fund`, `debts` (kèm `last_app_paid`), `tax` (kèm `data_from`, `avg_per_day`, `forecast`, `forecast_over`), `export`, `assets`, `opening`, `locks` (kèm `months[]`, `day_locks{count, last}`); riêng `day-close` cho người được chốt ngày |
| EP-53a | `POST /books/entries`, `/books/entries/:id/edit`, `/books/entries/:id/delete` ✱ | owner | Ghi / sửa / xóa bút toán thủ công; `comp_shift` = ghi NV bồi thường cho dòng thiếu quỹ của ca (mỗi ca 1 lần) |
| EP-53b | `POST /books/transfers`, `/books/fund-checks` ✱ | owner | Chuyển quỹ; kiểm quỹ |
| EP-53c | `POST /books/debts/pay`, `/books/app-settle`, `/books/app-settle-all` ✱ | owner | Trả nợ NCC; đối soát tiền app giao hàng |
| EP-53d | `POST /books/assets` ✱, `/books/assets/:id/deactivate` | owner | Tài sản cố định |
| EP-53e | `POST /books/setup/assets-ok` | owner | Thiết lập lần đầu: "✓ Danh sách đã đủ" cho mục Tài sản; ghi nhật ký `books.edit` (`assets_ok`) |
| EP-54 | `POST /books/lock` ✱ | Khóa ngày: owner hoặc QL có cash.close; khóa tháng: owner | Khóa sổ |
| EP-54a | `POST /books/unlock` ✱ | owner | Mở khóa sổ (có lý do) |
| EP-55 | `GET /reports/fraud` | report.fraud (owner) | 24 tình huống gian lận; mỗi tình huống kèm `money` (ước tính); `owner_findings` (đơn app chủ báo Không có, mua thử không thấy đơn) |
| EP-55a | `GET /reports/fraud/mystery` | report.fraud | Tra đơn theo ngày, giờ, số tiền (khách bí mật đối chiếu hóa đơn) |
| EP-55b | `GET /owner-checks` | report.fraud | Đơn GrabFood / ShopeeFood hôm nay + hôm qua chưa so với app; 5 lần mua thử gần nhất |
| EP-55c | `POST /owner-checks/app-orders/:id`, `POST /owner-checks/app-orders-all-ok` | report.fraud | Chủ đánh dấu đơn app Có / Không có (ghi nhật ký `owner.app_check`) |
| EP-55d | `POST /owner-checks/mystery` | report.fraud | Lưu lần mua thử (giờ, số tiền, ghi chú); tìm đơn trong ±10 phút, lệch ≤ 1.000đ (ghi nhật ký `fraud.mystery`) |
| EP-55e | `GET /owner-findings/resolutions`, `POST /owner-findings/resolve`, `POST /owner-findings/resolutions/:id/reopen` | report.fraud | Đã xử lý (Không sao / Có sai phạm + ghi chú ≥ 3 ký tự), danh sách, Mở lại (ghi nhật ký `owner.finding_done` / `owner.finding_reopen`) |
| EP-56 | `GET /bank-transactions`, `POST /bank-transactions/:id/assign` ✱ | cash.approve | Giao dịch ngân hàng chưa khớp, gán vào đơn (PAY-04) |

## Cài đặt (Chủ) — [menu-pricing.md](../features/menu-pricing.md), [promotions.md](../features/promotions.md)

| Mã | API | Quyền | Mục đích |
|----|-----|-------|----------|
| EP-60 | `GET/POST/PATCH/DELETE /menu/*` | menu.price (owner) | `/menu`, `/menu/categories`, `/menu/items`, `/menu/items/:id/units`, `/menu/units/:id`, `/menu/option-groups`, `/menu/option-groups/:id/options`, `/menu/options/:id`: danh mục, món, đơn vị, giá, nhóm tùy chọn |
| EP-60a | `PATCH /menu/items/:id/availability` | pos.soldOut | Bật/tắt hết món |
| EP-60b | `DELETE /menu/items/:id?reason=` | menu.price | Xóa mềm món (hóa đơn cũ giữ tên); chặn khi món trong đơn chưa xong, trong KM, hoặc là quà mốc 20 lần; ghi nhật ký |
| EP-61 | `GET/POST/PATCH /promotions`, `GET /promotions/report` | promo.edit (owner) | Khuyến mãi; báo cáo hiệu quả KM |
| EP-62 | `GET/POST/PATCH /staff` | xem: manager, owner; tạo/sửa: staff.create | Nhân viên |
| EP-62a | `GET /staff/:id/logins` | manager, owner | Lịch sử đăng nhập của NV |
| EP-62b | `POST /staff/:id/reset-pin` | owner + staff.resetPin | Đặt lại PIN |
| EP-63 | `GET/PATCH /settings/permissions` | owner | Bảng phân quyền |
| EP-63a | `POST /settings/roles`, `PATCH/DELETE /settings/roles/:id`, `GET /settings/roles/compare` | owner | Tạo / sao chép / sửa / xóa vai trò; bảng so sánh quyền tất cả vai trò |
| EP-64 | `GET/PATCH /settings/store` | owner | Thông tin quán, tài khoản ngân hàng QR, máy in, `cash_diff_limit` (mức lệch két chấp nhận); GET kèm `bank_feed_last_at` (lần báo có tự động cuối) |
| EP-64a | `PATCH /settings/opening` | owner | Số dư đầu kỳ (bắt buộc lý do, ghi nhật ký) |

## Chấm công — [attendance.md](../features/attendance.md)

| Mã | API | Quyền | Mục đích |
|----|-----|-------|----------|
| EP-65 | `GET /attendance?month=` | staff.clock | Bảng giờ công tháng / lượt hôm nay; kèm số đơn · doanh thu theo NV (khi người xem có `report.revenue`) |
| EP-66 | `POST /attendance/clock` ✱ | staff.clock | Vào ca / Ra ca cho 1 NV (không tự chấm cho mình) |
| EP-67 | `PATCH /attendance/:id` | staff.clock | Sửa giờ (hôm nay / hôm qua, có lý do) |

## Ngoài

| Mã | API | Xác thực | Mục đích |
|----|-----|----------|----------|
| EP-90 | `POST /webhooks/sepay` | API key SePay | Nhận giao dịch ngân hàng để đối soát ([07](07-payment-webhook.md)) |
| EP-91 | `GET /ws` | token | WebSocket StoreHub ([05](05-realtime.md)) |

## Lịch sử thay đổi

| Version | Ngày | Nội dung |
|---------|------|----------|
| 0.1 | 12/12/2026 | Bản nháp đầu |
| 0.2 | 12/12/2026 | Chủ dự án duyệt BE1–BE6; tách database thành trên máy (09) và D1 (10) |
| 0.3 | 12/12/2026 | Chủ dự án chốt: NV bấm "Đã nhận đủ" để xác nhận QR; webhook dùng để đối soát |
| 0.4 | 12/12/2026 | Chủ dự án duyệt: EP-40 mở ca đổi quyền `pos.sell` → `cash.close` (QL/Chủ); thêm EP-07, EP-14a, EP-15a, EP-44, EP-45; EP-10 thêm phần cho màn khách |
| 0.5 | 12/12/2026 | Chủ dự án duyệt chấm công: thêm EP-65, EP-66, EP-67 ([attendance.md](../features/attendance.md)) |
| 0.6 | 12/12/2026 | Chủ dự án duyệt: bổ sung các endpoint đã triển khai — EP-12a/12b, EP-22a–c, EP-33a–c, EP-34a–d, EP-35a–c, EP-36a, EP-46, EP-47, EP-52a, EP-53a–d, EP-54a, EP-55a, EP-60a, EP-62a/b, EP-63a, EP-64a; ghi rõ quyền EP-19, EP-54, EP-62; EP-11 thêm SĐT/địa chỉ đơn app; EP-13 trả lại cọc dư; EP-36 tải ảnh trực tiếp |
| 0.7 | 13/12/2026 | Chủ dự án duyệt: thêm EP-02a đăng nhập Quản lý chỉ bằng PIN; EP-06 không còn tạo mã ghép cho Quản lý |
| 0.8 | 13/12/2026 | EP-52a thêm `profit.pl` cho thẻ Lãi lỗ hôm nay (management-panel.md v0.2) |
| 0.9 | 13/12/2026 | EP-52 thêm `channels`, `funds`, `top_items` để QL thấy Loại đơn & thanh toán + Món bán chạy (management-panel.md › Tổng quan Quản lý) |
| 1.0 | 13/12/2026 | Chủ dự án duyệt làm giống prototype: thêm EP-22d, EP-33d, EP-53e, EP-55b–e, EP-60b; mở rộng EP-33, EP-33c, EP-43, EP-52, EP-53, EP-53a, EP-55, EP-64, EP-65 |
