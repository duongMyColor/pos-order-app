# Màn hình quản lý (Management Panel)

> Status: Draft | Priority: P1 | Depends on: features/shift-cashier.md, features/bookkeeping.md
> Giao diện chi tiết: [design-system/13-components-management.md](../design-system/13-components-management.md)

## Truy cập

- QL và Chủ đăng nhập → thấy tab "Quản lý"
- NV order không thấy tab này

## Layout

```
┌──────────────────────────────────────────────────────────┐
│ [Người đăng nhập · Vai trò]              Ca sáng · Két   │
├──────────────────────────────────────────────────────────┤
│ (Tổng quan)(Ca/Két)(Sổ sách*)(Kho)(Thịt sống)(NL)(NV)    │
│ (KM*)(Khách)(Cài đặt*)(Gian lận*)  ◄─ chip ngang, vuốt ─►│
├──────────────────────────────────────────────────────────┤
│                     NỘI DUNG                             │
│  [KPI Cards]                                             │
│  Doanh thu hôm nay: 12.5M · Đơn hàng: 87                 │
│  Trung bình/đơn: 143k · Lệch két: 0 · Lệch kho: -2 phần  │
│  [Biểu đồ doanh thu theo giờ]                            │
│  [Chờ duyệt: 2 yêu cầu]                                  │
└──────────────────────────────────────────────────────────┘
* Chỉ Chủ thấy
```

Điều hướng bằng **thanh chip ngang** cuộn được, có badge đếm việc cần xử lý. Bố cục này dùng tốt cả trên điện thoại của chủ/QL.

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
- Giao diện: Sáng / Tối / Theo máy (mặc định Sáng)

## Gian lận (chỉ Chủ)

- Dashboard 24 tình huống
- Cảnh báo tự động
- Xem chi tiết từng loại
- Nhật ký đáng ngờ
