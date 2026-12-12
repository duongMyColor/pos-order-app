# In phiếu (Printing)

> Status: Draft | Priority: P0 | Depends on: features/pos-order.md

## Máy in

- Máy in nhiệt 80mm (giấy cuộn)
- Kết nối: **mạng LAN/WiFi** (khuyến nghị), hoặc **USB** cắm vào máy chạy Print Bridge
- In qua **Print Bridge**: chương trình nhỏ (Node) chạy trên 1 máy trong quán, nhận lệnh in từ server và gửi lệnh ESC/POS tới máy in. Xem [DESIGN.md](../DESIGN.md) mục 5
- **Không dùng Web Bluetooth / WebUSB**: không chạy trên iPad, iPhone và Firefox. Dự án phải chạy trên mọi thiết bị ([design-system/02-tech-stack.md](../design-system/02-tech-stack.md) TECH-16)
- Nhờ vậy POS chạy trên máy nào (tablet Android, iPad, Windows, điện thoại) cũng in được

## Loại phiếu in

### 1. Hóa đơn khách (Receipt)

```
================================
        QUÁN QUAY XYZ
   123 Đường ABC, Q.1, TP.HCM
       ĐT: 0909 123 456
================================
HĐ: #20241211-045
Ngày: 11/12/2024 15:30
NV: Hoa
Kênh: Quầy
--------------------------------
Vịt quay 1/2 con       165.000
  + Đầu vịt              20.000
Cơm trắng x2            16.000
Nước ngọt               15.000
--------------------------------
Tạm tính               216.000
KM: Flash sale          -21.600
Điểm (100đ)            -10.000
--------------------------------
THANH TOÁN              184.400
Tiền mặt               200.000
Thối lại                 15.600
--------------------------------
Tích điểm: +18 điểm
Tổng điểm: 486 điểm
Thành viên: 0947xxx890
--------------------------------
Số thứ tự: 45
================================
     Cảm ơn quý khách!
   Hẹn gặp lại lần sau!
================================
```

### 2. Phiếu bếp (Kitchen Ticket)

```
================================
  PHIẾU BẾP — QUẦY CHẶT
================================
Đơn #45 | 15:30 | Quầy
--------------------------------
[x1] Vịt quay 1/2 con
     + Đầu vịt
     >> Chặt nhỏ

[x2] Cơm trắng
--------------------------------
Ghi chú: Để riêng 2 hộp
================================
```

Mỗi station nhận phiếu riêng:
- Quầy chặt: thịt
- Quầy phụ: cơm, nước, đồ ăn kèm

### 3. Phiếu in lại (Reprint)

```
================================
     *** BẢN IN LẠI ***
     *** BẢN IN LẠI ***
================================
        QUÁN QUAY XYZ
... (nội dung hóa đơn gốc) ...
================================
     *** BẢN IN LẠI ***
In lại bởi: QL Minh
Lý do: Khách yêu cầu
Lúc: 11/12/2024 16:45
================================
```

In lại cần PIN QL + ghi lý do + ghi nhật ký.

### 4. Phiếu chốt ca

```
================================
      BÁO CÁO CHỐT CA
================================
Ca: Sáng | NV: Hoa
Từ: 08:00 → 14:00
--------------------------------
Tiền đầu ca:         1.000.000
Thu mặt:             3.450.000
Cọc nhận:              200.000
Chi từ két:            380.000
--------------------------------
Két phải có:         4.270.000
NV đếm:             4.260.000
QL đếm:             4.260.000
Chênh lệch:            -10.000
Lý do: Thối nhầm
--------------------------------
Để lại két:          1.000.000
Nộp chủ:            3.260.000
================================
```

### 5. Phiếu chốt kho

```
================================
      BÁO CÁO CHỐT KHO
================================
Ngày: 11/12/2024
--------------------------------
Vịt quay:  Máy=12 | Đếm=12 | OK
Gà quay:   Máy=8  | Đếm=7  | -1
Heo quay:  Máy=3.2| Đếm=3.0| -0.2
Sườn:      Máy=5  | Đếm=5  | OK
--------------------------------
Chênh lệch: Gà -1, Heo -0.2kg
Lý do: NV ăn 1 phần gà
================================
```

## Quy tắc in

| Sự kiện | In gì | Tự động? |
|---------|-------|---------|
| Thu tiền xong | Hóa đơn + Phiếu bếp | Có |
| Thêm món vào bàn | Phiếu bếp (món mới) | Có |
| In lại HĐ | Hóa đơn (BẢN IN LẠI) | PIN QL |
| Chốt ca | Phiếu chốt ca | Có |
| Chốt kho | Phiếu chốt kho | Có |

## Offline

- Nếu máy in mất kết nối → queue phiếu
- Khi reconnect → in hết queue
- Hiện cảnh báo "Máy in offline" trên POS
