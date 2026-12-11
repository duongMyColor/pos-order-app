# Quán Quay POS — Specs Index

> Hệ thống POS cho quán vịt quay, gà quay, heo quay.
> Source: Prototype artifact "Quán Quay POS" — 4151 dòng HTML/CSS/JS.

## Tổng quan hệ thống

- **Loại hình:** Quán thịt quay nướng (vịt, gà, heo). 80% mang đi, 20% ăn tại chỗ.
- **Nhân sự:** 2 người cùng đứng quầy (NV thu ngân + NV chặt) + Quản lý + Chủ
- **Tech:** Web app (PWA), React + TypeScript + Vite, NestJS backend, PostgreSQL
- **Thanh toán:** Tiền mặt + VietQR (không nhận thẻ)
- **Đặc thù:** Bán theo con/nửa con/lạng/ký, hao hụt chặt thịt, quay theo lô

## Cấu trúc specs

### Thiết kế hệ thống
- [DESIGN.md](DESIGN.md) — Kiến trúc, tech stack, mô hình vận hành, luồng nghiệp vụ, lộ trình
- [KDS.md](KDS.md) — Màn hình bếp (phiên bản mở rộng, chưa triển khai v1)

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
- [features/bookkeeping.md](features/bookkeeping.md) — Sổ sách: lãi lỗ, sổ quỹ, công nợ, thuế, khóa sổ
- [features/fraud-detection.md](features/fraud-detection.md) — 24 tình huống gian lận, dấu hiệu, cách kiểm tra
- [features/delivery.md](features/delivery.md) — Giao hàng: Grab/Shopee/điện thoại, phí app, COD
- [features/preorder.md](features/preorder.md) — Đặt trước: cọc, giờ hẹn, nhắc chuẩn bị

### UI / Screens
- [ui/pos-screen.md](ui/pos-screen.md) — Màn POS: layout, lưới món, giỏ hàng, sidebar bếp
- [ui/customer-display.md](ui/customer-display.md) — Màn hình khách: mirror + bảng gọi số
- [ui/management-panel.md](ui/management-panel.md) — Tab Quản lý: Tổng quan, Tiền & Két, Kho, Cài đặt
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
| Ngưỡng thuế | 1 tỷ/năm (dưới dùng S1a, trên dùng S2b/S2c) |
| Mức lệch két | 20.000₫ |
| Hao hụt bình thường | < 5% |
| Hao hụt cảnh báo | 5–10% |
| Hao hụt nguy hiểm | > 10% |
| Phí app giao hàng | ~25% |
| Thuế ước tính | GTGT 3% + TNCN 1.5% = 4.5% |
| Điểm hết hạn | 12 tháng không giao dịch |
| Xóa đơn tự do | 3 lần/ngày, sau đó cần PIN QL |
| Bàn cảnh báo | Mở quá 90 phút |
