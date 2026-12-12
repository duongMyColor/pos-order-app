# Khách hàng & Tích điểm

> Status: Draft | Priority: P1 | Depends on: pos-order.md

## Mục tiêu

Tích điểm giảm giá → thu SĐT → follow Zalo OA → vào nhóm Zalo → chăm sóc lâu dài.

## Quy tắc tích điểm

| Hạng mục | Chi tiết |
|----------|---------|
| Tích | 10.000₫ = 1 điểm, tính trên **số tiền khách thực trả** (sau KM và điểm), làm tròn xuống. Cộng tự động sau thu tiền |
| Đổi | 100 điểm = 10.000₫. **Mỗi đơn chỉ dùng 100 điểm**. Máy tự trừ khi đủ |
| Hết hạn | 12 tháng không giao dịch |

## Mốc thưởng

| Lần mua | Thưởng |
|---------|--------|
| 5 | Giảm 10% đơn |
| 10 | Giảm 15% đơn |
| 20 | Tặng 1 phần cơm |

## Luồng khách cũ (đã có SĐT)

1. Chọn món xong → "Có tích điểm không?"
2. Nhập SĐT 10 số → POS hiện tên + điểm + gợi ý giảm
3. Đủ 100 điểm → máy tự trừ (không có nút giảm tay)
4. Thu tiền số mới (sau giảm)

## Luồng khách mới

1. "Chưa có" → "Cho em SĐT, tạo thẻ miễn phí!"
2. Tạo tài khoản bằng SĐT. Cộng điểm đơn đầu.
3. Thu tiền bình thường (lần đầu chưa có điểm)
4. Sau thanh toán → màn hình khách hiện QR Zalo OA to (1-3 phút chờ chặt)

## Chống gian lận tích điểm

- Chặn tích điểm vào SĐT nhân viên (ghi trong tài khoản NV)
- Mỗi lần thử → ghi nhật ký "Tích điểm SĐT nhân viên"
- Chủ có thể tắt quyền "Tạo thành viên" của từng vai trò

## Zalo OA + Nhóm Zalo

### Zalo OA (nhắn riêng)
- Tin chào tự động khi follow
- Link nhóm Zalo
- Hỏi sinh nhật
- Thông báo điểm, ưu đãi riêng

### Nhóm Zalo (cộng đồng)
- Chủ đăng bài: menu hàng ngày, flash sale, món mới
- Miễn phí

### Tích hợp
- Giai đoạn đầu (OA miễn phí): POS nhắc, chủ gõ tay gửi
- 200+ khách: nâng gói Tăng trưởng (~208k/tháng) → API tự động

## Chăm sóc sau bán

| Sự kiện | POS | Zalo OA |
|---------|-----|---------|
| Sinh nhật | Hiện nhắc tại quầy | Gửi chúc mừng + giảm 20% |
| 30 ngày không mua | Hiện nhắc | Gửi nhắc + giảm 15% |
| Đạt mốc thưởng | Hiện khi mua | Gửi chúc mừng |

## Báo cáo khách hàng

| Chỉ số | Mục tiêu |
|--------|----------|
| Tỷ lệ tích điểm (% đơn có SĐT) | > 40% |
| Khách quay lại (mua lần 2+ trong 30 ngày) | > 25% |
| Top khách VIP | 10 khách chi nhiều nhất |
| Điểm đã đổi | = chi phí KM thực tế |

## Màn hình khách sau thanh toán

### Khách cũ:
```
Cảm ơn chị Lan!
+48 điểm
Tổng: 568 điểm · Lần thứ 12
Số thứ tự: 45
```

### Khách mới:
```
Chào mừng thành viên mới!
+45 điểm
Tích đủ 100 điểm = giảm 10.000₫!
[QR Zalo OA to]
Quét nhận ưu đãi thành viên!
```
