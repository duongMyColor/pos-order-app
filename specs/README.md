# Quán Quay POS — Specs Index

> Hệ thống POS cho quán vịt quay, gà quay, heo quay.
> Source: Prototype artifact "Quán Quay POS" — 4151 dòng HTML/CSS/JS.

## Tổng quan hệ thống

- **Loại hình:** Quán thịt quay nướng (vịt, gà, heo). 80% mang đi, 20% ăn tại chỗ.
- **Nhân sự:** 2 người cùng đứng quầy (NV thu ngân + NV chặt) + Quản lý + Chủ
- **Tech:** Web app (PWA), React + TypeScript + Vite + Tailwind CSS; backend trên Cloudflare (Workers + Hono, D1, Durable Objects, R2)
- **Thanh toán:** Tiền mặt + VietQR (không nhận thẻ)
- **Đặc thù:** Bán theo con/nửa con/lạng/ký, hao hụt chặt thịt, quay theo lô

## Cấu trúc specs

### Thiết kế hệ thống
- [DESIGN.md](DESIGN.md) — Kiến trúc, tech stack, mô hình vận hành, luồng nghiệp vụ, lộ trình
- [KDS.md](KDS.md) — Màn hình bếp (phiên bản mở rộng, chưa triển khai v1)

### Design System (giao diện & công nghệ frontend)
- [design-system/README.md](design-system/README.md) — Mục lục, cách kiểm soát, quyết định đã chốt
- [design-system/01-devices-performance.md](design-system/01-devices-performance.md) — Thiết bị tối thiểu, ngân sách hiệu năng
- [design-system/02-tech-stack.md](design-system/02-tech-stack.md) — Công nghệ frontend, Tailwind, quy tắc code cho máy yếu
- [design-system/03-colors.md](design-system/03-colors.md) — Màu sắc light/dark, màu trạng thái
- [design-system/04-typography.md](design-system/04-typography.md) — Font, cỡ chữ, định dạng tiền
- [design-system/05-layout-spacing.md](design-system/05-layout-spacing.md) — Khoảng cách, kích thước chạm, điểm ngắt, chuyển động
- [design-system/10-components-base.md](design-system/10-components-base.md) — Component cơ bản
- [design-system/11-components-pos.md](design-system/11-components-pos.md) — Component màn POS
- [design-system/12-components-customer-display.md](design-system/12-components-customer-display.md) — Component màn hình khách
- [design-system/13-components-management.md](design-system/13-components-management.md) — Component màn Quản lý

### Backend (Cloudflare)
- [backend/README.md](backend/README.md) — Mục lục, nguyên tắc, quyết định đã chốt (BE1–BE6), thay đổi kéo theo (C1–C5)
- [backend/01-architecture.md](backend/01-architecture.md) — Kiến trúc trên Cloudflare, luồng chính
- [backend/02-tech-stack.md](backend/02-tech-stack.md) — Hono, D1, Durable Objects, Drizzle, cấu trúc repo, `wrangler.jsonc`
- [backend/03-api-conventions.md](backend/03-api-conventions.md) — Quy ước API, đơn vị dữ liệu, chống ghi trùng
- [backend/04-auth-security.md](backend/04-auth-security.md) — Ghép thiết bị, PIN, phân quyền, bảo mật
- [backend/05-realtime.md](backend/05-realtime.md) — WebSocket StoreHub, sự kiện
- [backend/06-offline-sync.md](backend/06-offline-sync.md) — Bán khi mất mạng, đồng bộ
- [backend/07-payment-webhook.md](backend/07-payment-webhook.md) — VietQR + webhook SePay
- [backend/08-print-bridge.md](backend/08-print-bridge.md) — In qua Print Bridge
- [backend/09-database-local.md](backend/09-database-local.md) — Database trên máy (IndexedDB/Dexie): bảng, làm mới, dọn dẹp, bảo mật
- [backend/10-database-d1.md](backend/10-database-d1.md) — Database trên cloud (D1): kiểu dữ liệu, migration, sao lưu, D1 cục bộ khi dev
- [backend/11-deployment-ops.md](backend/11-deployment-ops.md) — Môi trường, CI/CD, giám sát, chi phí
- [backend/12-api-catalog.md](backend/12-api-catalog.md) — Danh sách API theo module

### Data Model
- [data-model/entities.md](data-model/entities.md) — Tất cả entities, fields, constraints, quan hệ

### Features (theo module)
- [features/pos-order.md](features/pos-order.md) — POS bán hàng: 4 loại đơn, giỏ hàng, luồng bán
- [features/payment.md](features/payment.md) — Thanh toán: tiền mặt, QR, mix, COD, app
- [features/menu-pricing.md](features/menu-pricing.md) — Menu, đơn vị bán, giá, nhóm tùy chọn
- [features/inventory.md](features/inventory.md) — Kho thành phẩm: nhập lò, trừ kho, chốt kho, hao hụt
- [features/raw-meat.md](features/raw-meat.md) — Thịt sống: mua vào, nhập lò, đếm tủ, đối chiếu trại
- [features/ingredients.md](features/ingredients.md) — Nguyên liệu: nhập, xuất theo bán, kiểm kê, định mức
- [features/customer-loyalty.md](features/customer-loyalty.md) — Khách hàng, tích điểm, mốc thưởng, Zalo OA
- [features/promotions.md](features/promotions.md) — Khuyến mãi: chỉ chủ cài, máy tự áp, không giảm tay
- [features/shift-cashier.md](features/shift-cashier.md) — Ca làm việc, đối soát két, chốt ca, biên bản
- [features/expense.md](features/expense.md) — Sổ chi, hạn mức chi, phiếu nhập, trả nợ NCC
- [features/auth-permissions.md](features/auth-permissions.md) — Đăng nhập PIN, 5 vai trò, phân quyền chi tiết
- [features/approval-workflow.md](features/approval-workflow.md) — Luồng duyệt: hủy món, hủy HĐ, chi lớn, hàng bỏ
- [features/audit-log.md](features/audit-log.md) — Nhật ký kiểm soát: không ai xóa, 7 loại sự kiện
- [features/bookkeeping.md](features/bookkeeping.md) — Sổ sách: P&L (giảm trừ DT đúng vị trí), giá vốn BQGQ, food cost %, báo cáo chi NVL hàng ngày, tổng hợp mua hàng NCC, sổ quỹ (hạn mức), công nợ (tuổi nợ), thuế (miễn dưới 1 tỷ), tài sản (thanh lý), khóa sổ, số chứng từ
- [features/fraud-detection.md](features/fraud-detection.md) — 24 tình huống gian lận, dấu hiệu, cách kiểm tra
- [features/delivery.md](features/delivery.md) — Giao hàng: Grab/Shopee/điện thoại, phí app, COD
- [features/preorder.md](features/preorder.md) — Đặt trước: cọc, giờ hẹn, nhắc chuẩn bị
- [features/attendance.md](features/attendance.md) — Chấm công + Bảng lương: vào/ra ca, bảng giờ công, cài đặt lương NV, bảng lương tháng từ chấm công, ghi sổ sách

### UI / Screens
- [ui/pos-screen.md](ui/pos-screen.md) — Màn POS: layout, lưới món, giỏ hàng, sidebar bếp
- [ui/customer-display.md](ui/customer-display.md) — Màn hình khách: mirror + bảng gọi số
- [ui/management-panel.md](ui/management-panel.md) — Tab Quản lý: Tổng quan, Tiền & Két, Kho, Cài đặt (+ tab Sổ sách, nhóm Tài liệu)
- [ui/docs.md](ui/docs.md) — Trang Tài liệu trong app Quản lý: Bắt đầu, Hướng dẫn, Quy trình, Hiểu Sổ sách, Gian lận
- [ui/printing.md](ui/printing.md) — In hóa đơn + phiếu bếp, khổ 80mm, in ngầm

### Quy trình vận hành
- [procedures/staff.md](procedures/staff.md) — NV order: quy trình ca, 15+ tình huống
- [procedures/manager.md](procedures/manager.md) — Quản lý: nhập kho, duyệt, chốt kho, chốt ca
- [procedures/owner.md](procedures/owner.md) — Chủ: cài đặt, kiểm tra tối, đối chiếu tuần

## Business Rules tóm tắt

| Rule | Giá trị |
|------|---------|
| Tích điểm | 10.000₫ = 1 điểm |
| Đổi điểm | 100 điểm = 10.000₫ |
| Mốc thưởng | Lần 5: giảm 10%, Lần 10: giảm 15%, Lần 20: tặng cơm |
| Hạn mức chi NV | 200.000₫/lần, 400.000₫/ngày |
| Hạn mức chi QL | 2.000.000₫/lần, 5.000.000₫/ngày |
| Ngưỡng thuế | 1 tỷ/năm (dưới miễn thuế + dùng S1a, trên nộp 4.5% + dùng S2b/S2c) |
| Mức lệch két | 20.000₫ (mặc định, Chủ đổi ở Cài đặt › Hạn mức) |
| Hao hụt bình thường | < 5% |
| Hao hụt cảnh báo | 5–10% |
| Hao hụt nguy hiểm | > 10% |
| Phí app giao hàng | ~25% |
| Thuế ước tính | GTGT 3% + TNCN 1.5% = 4.5% |
| Điểm hết hạn | 12 tháng không giao dịch |
| Xóa đơn tự do | 3 lần/ngày, sau đó cần PIN QL |
| Bàn cảnh báo | Mở quá 90 phút |
