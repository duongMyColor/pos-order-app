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

## Bảng đối chiếu các ngày

| Ngày | Loại | Mua | Vào lò | Phải còn | Đếm được | Chênh lệch | Người đếm |
|------|------|-----|--------|----------|----------|------------|-----------|

Ngày nào thiếu con → máy báo chủ ở Tổng quan (khẩn cấp).
