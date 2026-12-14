# Thịt sống — Mua vào, Nhập lò, Đếm tủ

> Status: Draft | Priority: P0 | Depends on: inventory.md

## Tổng quan

Vịt sống, gà sống mua theo con, giao sáng mỗi ngày. Heo/sườn mua theo kg ghi vào Sổ chi.

Dòng kiểm soát: **Mua vào → Vào lò → Đếm tủ → Đối chiếu trại**

## Nhận thịt sống (+ Nhập thịt sống)

**Ai:** Quản lý ghi phiếu

**Thông tin:**
- Loại: Vịt sống / Gà sống
- Số con
- Tiền
- Nơi mua (nhà cung cấp)
- Ảnh phiếu giao (bắt buộc) — phiếu có chữ ký người giao
- Trả bằng: Ghi nợ chủ trả (mặc định) / Chuyển khoản / Tiền két

**Quy tắc:**
- Mặc định "Ghi nợ, chủ trả" — cuối tuần chủ so hóa đơn trại rồi trả
- Nếu trả tiền két → máy tự ghi Sổ chi
- Con chết khi vận chuyển: bấm "Ghi chết/hỏng", chụp ảnh gửi chủ

## Nhập lò

**Ai:** NV quay (mặc định), hoặc quản lý

**Khi nào:** Mỗi lần mẻ thịt ra lò

**Thông tin:** Mặt hàng, số con, cân cả mẻ (kg)

**Kiểm soát:**
- NV order mặc định không có quyền nhập lò
- Người mua thịt sống ≠ người nhập lò (kiểm tra chéo)
- Nếu cùng 1 người → máy báo chủ: "1 người làm cả 2 đầu"

## Đếm tủ cuối ngày

**Ai:** Quản lý

**Quy trình:**
1. Đếm số con sống còn trong tủ lạnh
2. Gõ vào cột "Đếm tủ thực tế" từng loại
3. Bấm "Lưu số đếm tủ"

**Công thức:**
```
Phải còn = Mua vào − Vào lò − Chết/hỏng
```

- Khớp: OK
- Thiếu con: máy báo chủ → kiểm tra số nhập lò

## Đối chiếu với trại & Trả tiền (Chủ)

**Khi nào:** Cuối tuần hoặc khi trại gửi hóa đơn

**Quy trình:**
1. Chọn nhà cung cấp → Hiện bảng các phiếu mua (ngày, số con, tiền, người ghi, ảnh phiếu giao)
2. Gõ số con + số tiền trên hóa đơn trại
3. Bấm "Đối chiếu & trả"
4. Khớp → xác nhận trả, chủ chuyển khoản cho trại
5. Lệch → máy báo đỏ, chưa cho trả → xem ảnh phiếu giao, hỏi quản lý

**Lệch có thể do:**
- Quản lý ghi thiếu → lệch với hóa đơn trại
- Quản lý ghi thừa → đếm tủ thiếu con
- Lỗi gõ → hủy phiếu, tạo mới

## Bảng thịt sống theo ngày (đối chiếu các ngày)

Dạng ma trận như Bảng lương: **ngày là cột**, cột tên giữ cố định khi cuộn ngang, có cột **Cộng**. Kỳ: **7 ngày** (mặc định) / **Tháng** (chọn tháng).

Mỗi loại (Vịt sống, Gà sống) là 1 khối 6 dòng:

| Dòng | Ý nghĩa |
|------|---------|
| Mua vào | Tổng số con các phiếu mua trong ngày (không tính phiếu đã hủy) |
| Vào lò | Số con nhập lò trong ngày |
| Chết / hỏng | Số con ghi chết/hỏng |
| Phải còn | Đầu ngày + Mua vào − Vào lò − Chết/hỏng |
| Đếm được | Số đếm tủ cuối ngày; rê chuột / chạm → người đếm + giờ đếm |
| Lệch | Đếm được − Phải còn (âm = thiếu con) |

- Ô **Lệch** âm (thiếu con) nền đỏ; ngày chưa đếm để trống. Phiếu mua có lệch hóa đơn trại → dấu ⚠ ở ô Mua vào; có phiếu trả tiền két → dấu •. Ngày "1 người làm cả 2 đầu" → pill đỏ trên tiêu đề cột ngày đó.
- **Bấm ô Mua vào** của 1 ngày → hộp thoại liệt kê các phiếu mua hôm đó: giờ · trại · số con · tiền · trả bằng · người ghi · ảnh phiếu giao · [Hủy phiếu] (phiếu chưa đối chiếu, chưa trả).
- **Đếm tủ hôm nay** gõ thẳng ở ô "Đếm được" của cột hôm nay → [Lưu số đếm tủ].
- Trên bảng: dải 4 số tóm tắt — Trong tủ lúc này (từng loại) · Mua trong kỳ (con · tiền) · Đang nợ trại · Số ngày thiếu con trong kỳ.

Ngày nào thiếu con → máy báo chủ ở Tổng quan (khẩn cấp).

## Công nợ trại (Chủ)

Ma trận **trại × ngày** (kỳ như bảng trên): ô = số con của các phiếu ghi nợ chưa đối chiếu ngày đó (⚠ nếu lệch hóa đơn trại), cột **Đang nợ** (tiền), nút [Đối chiếu & trả] ở cuối hàng → mở hộp thoại theo đúng quy trình "Đối chiếu với trại & Trả tiền" ở trên (tick phiếu, nhập số con + số tiền hóa đơn trại, trả bằng chuyển khoản / tiền két).
