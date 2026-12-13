# Sổ chi & Két tiền

> Status: Draft | Priority: P1 | Depends on: shift-cashier.md, auth-permissions.md
> 13/12/2026 — Chủ dự án duyệt làm giống prototype: thêm nhãn "Sát hạn mức" / "Có thể chia nhỏ".

## Chi từ két

### Luồng NV order:
1. Bấm "Chi từ két" tại tab Sổ chi & Két
2. Nhập: số tiền, chọn danh mục, ghi chú
3. Ảnh hóa đơn (**bắt buộc** cho NV — không có ảnh thì không chi được)
4. ≤ 200.000₫/lần và chưa quá 400.000₫/ngày → chi ngay
5. Vượt → gửi yêu cầu QL duyệt

### Luồng QL:
1. Chi trực tiếp ≤ 2.000.000₫/lần, ≤ 5.000.000₫/ngày
2. Vượt → gửi yêu cầu Chủ duyệt
3. Ảnh hóa đơn khuyến khích (không bắt buộc)

### 7 Danh mục chi (EXP_CAT):

| Mã | Danh mục | Ví dụ |
|----|----------|-------|
| nhapthit | Nhập thịt | Mua vịt sống, gà sống |
| nhapphu | Nhập phụ | Gia vị, rau, đồ ăn kèm |
| than | Than, gas | Nhiên liệu quay |
| da | Đá | Đá cây, đá viên |
| dien | Điện nước | Hóa đơn điện, nước |
| luong | Lương | Trả lương, thưởng |
| khac | Khác | Sửa chữa, bao bì, ship |

*Thịt sống và nguyên liệu chính ghi ở module riêng (raw-meat.md, ingredients.md) → tự ghi Sổ chi*

## Chi chuyển khoản

QL / Chủ nhập khi chi qua ngân hàng:
- Số tiền, danh mục, ghi chú
- Người nhận
- Quỹ = bank (không ảnh hưởng két tiền mặt)

## Két tiền mặt realtime

Hiện trên POS (tab Sổ chi & Két):
```
Tiền đầu ca:     1.000.000₫
+ Thu mặt:       3.450.000₫
+ Cọc nhận:        200.000₫
− Chi từ két:      380.000₫
− Hoàn tiền mặt:         0₫
─────────────────────────────
= Két hiện tại:  4.270.000₫
```

## Danh sách phiếu chi

Bảng hiện tất cả chi trong ca / ngày:

| Giờ | Người chi | Danh mục | Số tiền | Nguồn | Ảnh | Trạng thái |
|-----|----------|---------|--------|-------|-----|-----------|
| 10:30 | Hà | Đá | 85.000 | Két | 📷 | Đã chi |
| 11:15 | Hà | Khác | 350.000 | Két | — | Chờ duyệt |

Trạng thái: Đã chi | Chờ duyệt | Đã duyệt | Từ chối

### Nhãn cần xem (flags)

Máy gắn nhãn đỏ cho khoản chi **từ két** (tiền mặt) của người không phải Chủ:
- **Sát hạn mức** (`near_limit`): số tiền ≥ 95% hạn mức chi/lần của người ghi và ≤ hạn mức.
- **Có thể chia nhỏ** (`split`): cùng người + cùng loại chi trong 60 phút, cộng lại > hạn mức chi/lần.

Ở Quản lý › Tiền & Két › Sổ chi hôm nay: nhãn hiện trên từng khoản, thẻ "Chi theo người ghi" ghi "N khoản cần xem".

## Xóa phiếu chi

- QL/Chủ có quyền xóa (cash.expDelete)
- Xóa ghi nhật ký: ai xóa, khoản nào, số tiền
- NV order không xóa được

## Tổng hợp cuối ngày

Trong báo cáo chốt ca:
- Tổng chi mặt trong ca
- Tổng chi CK trong ngày
- Chi theo danh mục
- Phiếu chi chờ duyệt (nếu còn → không chốt ca được)
