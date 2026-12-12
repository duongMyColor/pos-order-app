# Màn hình Bếp (KDS) — Phiên bản mở rộng

> Tách riêng từ DESIGN.md v0.6. Tính năng này **không nằm trong phiên bản đầu**.
> Phiên bản đầu dùng **máy in phiếu bếp** (NV chặt đọc phiếu giấy, báo xong bằng miệng).
> KDS triển khai khi quán mở rộng (thêm NV, bếp tách xa quầy, nhiều trạm chế biến).

## Khi nào cần KDS

| Tình huống | Phiếu in đủ | Cần KDS |
| :---- | :---- | :---- |
| 2 người đứng cạnh nhau tại quầy | ✅ | ❌ |
| NV chặt ngồi xa quầy (phòng bếp riêng) | ❌ | ✅ |
| Nhiều trạm chế biến (chặt + nấu + đóng gói riêng) | ❌ | ✅ |
| Có 2+ NV chặt cùng lúc (giờ siêu cao điểm) | ❌ | ✅ |
| Muốn theo dõi thời gian chờ realtime | ❌ | ✅ |

## Thiết bị

| Thiết bị | Vị trí | Ghi chú |
| :---- | :---- | :---- |
| 1 tablet 10" (Android/iPad) | Đặt cạnh trạm chặt | Màn hình chạm, chống nước càng tốt |
| Giá đỡ tablet | Gắn tường hoặc để bàn | NV nhìn ngang tầm mắt, không cần cầm |

## Tính năng

### Hiển thị phiếu

- **Thẻ phiếu xếp theo thời gian** (FIFO), mới nhất bên phải.
- **Màu theo thời gian chờ**:
  - 🟢 Xanh: < 5 phút
  - 🟡 Vàng: 5–10 phút
  - 🔴 Đỏ: ≥ 10 phút (cần ưu tiên)
- Mỗi thẻ hiện rõ:
  - Số thứ tự / Bàn / Nguồn đơn
  - Danh sách món: **đơn vị bán** (nửa con, 3 lạng…), số lượng
  - **Ghi chú cho bếp** (chặt miếng nhỏ, không da…) — chữ đỏ, nổi bật
  - Loại đơn: mang đi / ăn tại chỗ / mở bàn / đặt trước / giao hàng
  - Thời gian chờ (đếm lên)

### Tương tác

- **Chạm vào món**: Chờ làm → Đang làm → Xong (3 bước).
- **Nút "Xong cả phiếu"**: đánh dấu tất cả món trong phiếu là xong.
- Phiếu xong tự biến mất (hoặc chuyển sang cột "Đã xong" trong 1 phút).
- **Âm báo** khi có phiếu mới.

### Lọc theo trạm

- Nút lọc: **Tất cả** | **Chặt/Đóng gói** | **Nấu cơm/bún**
- Mỗi trạm chỉ thấy món của mình (nếu có nhiều tablet).

### Đơn đặt trước

- Phiếu đặt trước hiện riêng ở mục **"Hẹn hôm nay"** với giờ lấy.
- Sắp theo giờ hẹn, không theo thời gian tạo đơn.
- Nhắc trước 1 tiếng: highlight vàng.

### Offline

- KDS cần mạng để nhận phiếu realtime (qua WebSocket).
- Mất mạng → fallback về máy in phiếu hoặc giao tiếp bằng lời.
- Khi có mạng lại → tự đồng bộ, hiện phiếu chưa xong.

## Ghép thiết bị

- KDS **không cần đăng nhập**.
- Ghép bằng mã 1 lần: POS hiện mã 6 số → nhập trên tablet bếp → ghép xong.
- Mã hết hạn sau 5 phút, tạo mới nếu cần.

## Kiến trúc

```
POS ──HTTPS──► Worker ──► StoreHub (Durable Object) ──WebSocket──► KDS tablet
 ▲                               │                                     │
 └──── WebSocket "Xong" ◄────────┴──────────── "Xong" ◄────────────────┘
```

- POS tạo đơn → server push phiếu cho KDS.
- KDS đánh dấu xong → server push về POS (hiện ở sidebar "Bếp đã xong").
- Nếu có nhiều KDS tablet → tất cả hiện cùng danh sách, ai bấm trước thì cập nhật.

## Data model (đã có trong DESIGN.md)

Không cần bảng mới. KDS đọc từ:
- `Order` + `OrderItem` (trạng thái phiếu)
- `MenuItem` + `MenuItemUnit` (tên món, đơn vị)
- `Station` (lọc theo trạm)

Trạng thái `OrderItem.status`: `new` → `preparing` → `ready` → `served`

## Mockup layout

```
┌─────────────────────────────────────────────────────────┐
│  [Tất cả · 8]  [Chặt · 5]  [Nấu · 3]      Hẹn hôm nay│
├──────────┬──────────┬──────────┬────────────────────────┤
│ 🟢 Số 45 │ 🟡 Số 44 │ 🔴 Số 42 │  📅 Anh Tuấn 16:00    │
│ Quầy     │ Tại chỗ  │ Quầy     │  3× Vịt quay (1 con)  │
│ 00:42    │ 06:12    │ 11:30    │  Đặt trước · #1044     │
│──────────│──────────│──────────│                        │
│ 1× Nửa   │ 2× Cơm   │ 1× Nửa  │                        │
│   vịt    │   vịt    │   heo   │                        │
│ 1× Gà    │ 2× Trà đá│ ⚠ chặt  │                        │
│   nguyên │ ✅ Xong   │   nhỏ   │                        │
│          │          │ 1× Gà   │                        │
│          │          │   nguyên │                        │
│──────────│──────────│──────────│                        │
│[Xong cả] │[Xong cả] │[Xong cả] │  [Bắt đầu chuẩn bị]   │
└──────────┴──────────┴──────────┴────────────────────────┘
```
