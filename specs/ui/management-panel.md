# Màn hình quản lý (Management Panel)

> Status: Draft | Priority: P1 | Depends on: features/shift-cashier.md, features/bookkeeping.md

## Truy cập

- QL và Chủ đăng nhập → thấy tab "Quản lý"
- NV order không thấy tab này

## Layout

```
┌──────────┬──────────────────────────────────┐
│ SIDEBAR  │           NỘI DUNG               │
│          │                                    │
│ Tổng quan│  [KPI Cards]                      │
│ Ca / Két │                                    │
│ Sổ sách  │  Doanh thu hôm nay: 12.5M        │
│ Kho      │  Đơn hàng: 87                     │
│ Thịt sống│  Trung bình/đơn: 143k            │
│ NL       │  Lệch két: 0                      │
│ Nhân viên│  Lệch kho: -2 phần               │
│ KM       │                                    │
│ Khách    │  [Biểu đồ doanh thu theo giờ]    │
│ Cài đặt  │                                    │
│ Gian lận*│  [Chờ duyệt: 2 yêu cầu]         │
└──────────┴──────────────────────────────────┘
* Chỉ Chủ thấy
```

## Tổng quan (Dashboard)

### KPI Cards (QL + Chủ):
- Doanh thu hôm nay (realtime)
- Số đơn hàng
- Trung bình / đơn
- Lệch két (ca hiện tại)
- Lệch kho (nếu đã chốt)

### KPI bổ sung (chỉ Chủ):
- Lãi ròng ước tính
- Giá vốn %
- Chi phí ngày
- So sánh vs hôm qua / tuần trước

### Cảnh báo:
- Badge đỏ: lệch két > 20k, lệch kho lớn, hủy HĐ nhiều
- Badge vàng: yêu cầu chờ duyệt, NV chưa nộp tiền
- Bấm cảnh báo → đi đến chi tiết

## Ca / Két

- Xem chi tiết ca hiện tại + các ca trước
- Bảng biên bản ca (xem shift-cashier.md)
- Nút: Mở ca, Chốt ca
- Lịch sử két: từng giao dịch trong ca

## Sổ sách

- Sổ thu (auto)
- Sổ chi (nhập + duyệt)
- Lãi lỗ (chỉ Chủ)
- Quỹ
- Xem theo: Ngày / Tuần / Tháng
- Xuất báo cáo (CSV)

## Kho (Thành phẩm)

- Tồn kho realtime (4 sản phẩm)
- Nhập lò
- Báo bỏ / hỏng
- Chốt kho
- Lịch sử kho

## Thịt sống

- Mua thịt sống (phiếu mua)
- Đếm tủ lạnh
- Đối chiếu farm (tuần)
- Lịch sử

## Nguyên liệu

- Mua nguyên liệu
- Kiểm kê tuần
- Nợ NCC
- Định mức

## Nhân viên

- Danh sách NV + vai trò
- Tạo / sửa / khóa TK
- Đặt lại PIN (chỉ Chủ)
- Lịch sử đăng nhập

## Khuyến mãi (chỉ Chủ)

- Danh sách KM
- Tạo / sửa / bật-tắt
- Báo cáo hiệu quả KM

## Khách hàng

- Danh sách thành viên
- Tìm theo SĐT / tên
- Xem lịch sử mua
- Điểm hiện tại
- Top VIP

## Cài đặt (chỉ Chủ)

- Menu & giá
- Phân quyền
- Tài khoản ngân hàng (QR)
- Chi phí cố định
- Phí nền tảng
- Máy in
- Giao diện (light/dark)

## Gian lận (chỉ Chủ)

- Dashboard 24 tình huống
- Cảnh báo tự động
- Xem chi tiết từng loại
- Nhật ký đáng ngờ
