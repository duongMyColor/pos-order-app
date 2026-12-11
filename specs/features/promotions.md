# Khuyến mãi (Promotions)

> Status: Draft | Priority: P2 | Depends on: pos-order.md, customer-loyalty.md

## Nguyên tắc

- **Chỉ chủ tạo khuyến mãi** — không ai khác
- **Không có giảm giá thủ công** — NV không nhập được số giảm
- Hệ thống tự áp dụng KM tốt nhất cho khách
- Không cộng dồn nhiều KM — chọn cái có lợi nhất

## Loại khuyến mãi

### 1. Giảm % đơn hàng
- VD: Giảm 10% tổng đơn
- Có thể giới hạn: giảm tối đa 50.000₫

### 2. Giảm tiền cố định
- VD: Giảm 20.000₫ đơn từ 200.000₫

### 3. Tặng món
- VD: Mua 1 con vịt tặng 1 cơm
- Món tặng = 0₫ trên HĐ, nhưng vẫn gửi bếp

### 4. Combo
- VD: 1/2 vịt + cơm + nước = 150.000₫ (thay vì 170.000₫)
- Hiện riêng trên menu

### 5. Flash sale
- Giảm giá theo khung giờ
- VD: 14h-16h giảm 15% (giờ vắng)

### 6. Mốc thưởng thành viên
- Mua lần 5 → giảm 10%
- Mua lần 10 → giảm 15%
- Mua lần 20 → tặng 1 phần cơm
- (Xem chi tiết ở customer-loyalty.md)

## Tạo khuyến mãi (Chủ)

| Trường | Mô tả |
|--------|-------|
| Tên | VD: "Flash sale chiều" |
| Loại | % / Tiền / Tặng món / Combo |
| Giá trị | 10%, 20.000₫, món X... |
| Điều kiện | Đơn tối thiểu, kênh, giờ, ngày |
| Thời gian | Từ → Đến (hoặc không giới hạn) |
| Giới hạn | Tổng lượt dùng, lượt/khách |
| Trạng thái | Bật / Tắt |

## Áp dụng tự động

1. Khách chọn món xong
2. POS kiểm tra tất cả KM đang bật
3. Lọc KM khách đủ điều kiện
4. Chọn KM có lợi nhất cho khách
5. Hiện trên hóa đơn: "KM: Flash sale chiều −15%"
6. NV không can thiệp được

## Trên hóa đơn

```
1/2 Vịt quay         165.000
Cơm trắng              8.000
Nước ngọt             15.000
─────────────────────────────
Tạm tính             188.000
KM: Flash sale chiều  −28.200
Điểm thành viên       −10.000
─────────────────────────────
Thành tiền            149.800
```

## Báo cáo KM

Chủ xem ở Quản lý > Khuyến mãi:
- Tổng lượt dùng mỗi KM
- Tổng giá trị giảm
- Doanh thu đơn có KM vs không KM
- Chi phí KM thực tế / ngày
