# Màn hình khách (Customer Display)

> Status: Draft | Priority: P1 | Depends on: features/pos-order.md

## Mục đích

- Khách thấy đơn đang gõ → tin tưởng giá đúng
- Khách thấy số thứ tự → biết lúc nào lấy
- Hiện QR Zalo OA → tăng follow

## 2 Chế độ hiển thị

### Chế độ 1: Mirror (đang gõ đơn)

Khi NV đang thêm món, màn hình khách hiện realtime:

```
┌─────────────────────────────────┐
│         QUÁN QUAY XYZ           │
│                                 │
│  Vịt quay 1/2 con    165.000   │
│   + Đầu vịt           20.000   │
│  Cơm trắng x2         16.000   │
│  Nước ngọt             15.000   │
│  ───────────────────────────── │
│  Tổng:                216.000   │
│                                 │
│  Giảm: Flash sale     -21.600   │
│  THANH TOÁN:          194.400   │
│                                 │
│         [QR Zalo OA]            │
│    Quét nhận ưu đãi thành viên  │
└─────────────────────────────────┘
```

Cập nhật realtime qua WebSocket (Durable Object StoreHub, [backend/05-realtime.md](../backend/05-realtime.md)) khi NV thêm/xóa món.

### Chế độ 2: Bảng số (Queue Board)

Khi không có đơn đang gõ, hiện bảng gọi số:

```
┌─────────────────────────────────┐
│         QUÁN QUAY XYZ           │
│                                 │
│    ┌─────────────────────┐      │
│    │  ĐANG CHUẨN BỊ      │      │
│    │  43  44  45  46      │      │
│    └─────────────────────┘      │
│                                 │
│    ┌─────────────────────┐      │
│    │  SẴN SÀNG LẤY  ✓   │      │
│    │  40  41  42          │      │
│    └─────────────────────┘      │
│                                 │
│    ┌─────────────────────┐      │
│    │  ĐƠN HẸN SẴN SÀNG  │      │
│    │  16:00 Chị Lan       │      │
│    └─────────────────────┘      │
│                                 │
│         [QR Zalo OA]            │
└─────────────────────────────────┘
```

- Đơn bị hủy → số (hoặc đơn hẹn) của đơn đó tự biến khỏi bảng ngay, không cần tải lại (sự kiện `order.voided`, [backend/05-realtime.md](../backend/05-realtime.md))

## Chuyển đổi chế độ

- NV bắt đầu gõ đơn → tự chuyển Mirror
- Thu tiền xong → hiện "Cảm ơn" 5s → quay về Bảng số
- Khách mới (tạo thành viên) → hiện QR Zalo OA to 60s

## Sau thanh toán (5 giây)

### Khách cũ:
```
Cảm ơn chị Lan!
+48 điểm
Tổng: 568 điểm · Lần thứ 12
Số: 45
```

### Khách mới:
```
Chào mừng thành viên mới!
+45 điểm
[QR Zalo OA to]
Quét nhận ưu đãi!
```

### Khách không tích điểm:
```
Cảm ơn quý khách!
Số: 45
```

## Thiết bị

- Tablet 10" đặt quay ra khách (cùng mạng WiFi)
- Mở URL: `{domain}/display` (theo [ARC-02](../backend/01-architecture.md))
- Không cần đăng nhập PIN; chỉ **ghép thiết bị 1 lần** bằng mã 6 số do Chủ/QL tạo ở Quản lý → Thiết bị ([SEC-01, SEC-05](../backend/04-auth-security.md))
- Kết nối POS qua WebSocket (Durable Object StoreHub)
- Tự reconnect khi mất mạng

## Âm thanh

- Gọi số: "Ting" khi số mới sẵn sàng
- Tùy chọn: bật/tắt ở Cài đặt
