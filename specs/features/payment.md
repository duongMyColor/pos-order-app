# Thanh toán

> Status: Draft | Priority: P0 | Depends on: pos-order.md

## Phương thức thanh toán

Quán chỉ nhận **2 phương thức chính**: Tiền mặt và Chuyển khoản QR (VietQR).  
Không nhận quẹt thẻ (đã bỏ nút Thẻ để chống gian lận).

### 1. Tiền mặt
- Input "Khách đưa" + gợi ý mệnh giá nhanh (đúng số, 50k, 100k, 200k, 500k)
- Tự tính tiền thừa
- Nếu thiếu tiền: disable nút xác nhận
- Tiền vào két ngay

### 2. Chuyển khoản QR (VietQR)
- Hiện mã QR trên modal thanh toán + màn hình khách
- QR có sẵn số tiền chính xác
- Chờ ngân hàng báo có (SePay/PayOS/Casso)
- NV bấm "Đã nhận đủ" khi loa/app báo
- Không nhận ảnh chụp màn hình
- Tiền không vào két (vào tài khoản ngân hàng)

### 3. Tiền mặt + QR (Mix)
- Khách trả một phần QR, phần còn lại tiền mặt
- Luồng:
  1. Chọn "Tiền mặt + QR"
  2. Nhập số tiền QR (gợi ý nhanh: 100k, 200k, 300k, 500k)
  3. Hiện mã QR cho phần QR → Chờ xác nhận QR
  4. Xác nhận QR xong → Phần còn lại tự tính = Tổng − QR
  5. Nhập "Khách đưa" tiền mặt → Tính tiền thừa → Xác nhận
- Phần QR vào quỹ Ngân hàng, phần mặt vào quỹ Tiền mặt

### 4. COD (Giao hàng - Người giao thu hộ)
- Chỉ cho đơn giao hàng (delivery) — không phải Grab/Shopee
- Phương thức: "Người giao thu hộ" (cod)
- Máy ghi đơn nhưng **chưa cộng vào két** (codDue tracking)
- Toast: "Đơn X₫ · người giao thu hộ, chưa vào két · đã gửi bếp"
- Hiện cảnh báo "Người giao chưa nộp" trên Hóa đơn đã thu
- Người giao về → bấm "Người giao đã nộp" → tiền vào két
- **Chưa nộp hết → không cho chốt ca**

### 5. App giao hàng (app)
- Cho đơn GrabFood/ShopeeFood
- Khách đã trả trên app → chọn phương thức "GrabFood (app trả)" hoặc "ShopeeFood (app trả)"
- Tiền về tài khoản quán sau, app trừ phí ~25%
- Không thu tiền tài xế
- Không cộng vào két (quỹ = app)
- Tiền app trả về → Chủ ghi ở Sổ sách > Công nợ > "Ghi app đã trả"

## Luồng thanh toán

```
Giỏ hàng → [Thanh toán]
  ├── Chọn phương thức (Tiền mặt / QR / Mix)
  ├── Nhập tiền khách đưa / chờ QR
  ├── Áp giảm giá tự động (KM + điểm)
  ├── [Xác nhận đã thu]
  ├── In hóa đơn + phiếu bếp (ngầm)
  ├── Trừ kho thành phẩm
  ├── Cộng điểm khách
  ├── Cộng doanh thu ca
  └── POS quay về màn bán mới
```

## Giảm giá

**Quy tắc cốt lõi: Không ai giảm giá tay. Máy tự áp.**

1. **Khuyến mãi:** Chủ cài chương trình (VD: đơn từ 500k giảm 30k). Máy tự áp chương trình có lợi nhất.
2. **Điểm tích lũy:** Đủ 100 điểm → máy tự trừ 10.000₫. Áp sau KM. Tối đa = phần còn lại sau KM.
3. **Mốc thưởng:** Lần 5/10/20 → máy tự áp % giảm.

## In hóa đơn (ngầm)

- In 2 liên: 1 hóa đơn khách + 1 phiếu bếp
- In chạy ngầm: POS quay về màn bán ngay
- Thẻ nhỏ ở góc: "Đang in… / Đã in xong" + nút "Xem hóa đơn" / "In lại"
- Tự ẩn sau 5 giây
- Lỗi in: thẻ chuyển đỏ + nút "Thử lại"
- Đơn vẫn ghi nhận dù in lỗi

## Hóa đơn in ra (80mm)

```
        QUÁN QUAY
  Vịt quay · Gà quay · Heo quay

   HÓA ĐƠN THANH TOÁN
#1045          11/12/2026 14:30
Thu ngân: Hà     Tại quầy
─────────────────────────────
       SỐ THỨ TỰ
          45
─────────────────────────────
Nửa con Vịt quay
  Nước mắm gừng · chặt nhỏ
  1 x 330.000₫      330.000₫
Cơm thêm
  2 x 5.000₫         10.000₫
─────────────────────────────
Tạm tính            340.000₫
Giảm giá (KM)       -30.000₫
TỔNG CỘNG           310.000₫
─────────────────────────────
Tiền mặt             500.000₫
Tiền thừa            190.000₫
─────────────────────────────
     Cảm ơn quý khách!
```

In lại: có dòng "*** BẢN IN LẠI (lần n) ***"

## Đối soát QR với ngân hàng

- Mỗi tối: so tổng tiền QR trên máy (Sổ sách > Sổ quỹ > Ngân hàng) với sao kê tài khoản
- Lệch → kiểm tra từng giao dịch
