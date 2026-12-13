# Ca làm việc & Đối soát két

> Status: Draft | Priority: P0 | Depends on: payment.md
> 13/12/2026 — Chủ dự án duyệt làm giống prototype: mức lệch két thành cài đặt (mặc định 20.000₫); QL chốt ca được ở Quản lý › Tiền & Két.

## Mở ca

**Ai:** Quản lý

**Thông tin:**
- Tên ca: "Ca sáng", "Ca chiều"
- NV order đứng quầy
- Tiền đầu ca (tiền lẻ để lại từ ca trước, VD: 1.000.000₫)

**Dữ liệu ca (shiftBase):**
```
shiftBase = {
  cashier: "Hà",         // NV order
  name: "Ca sáng",
  openCash: 1.000.000,   // Tiền đầu ca
  depositCash: 0,        // Cọc tiền mặt nhận
  depositQR: 0,          // Cọc QR (không vào két)
  codDue: 0              // COD chưa nộp
}
```

**Sau khi mở ca:** POS bắt đầu tính doanh thu từ 0.

**Chưa mở ca → POS không thu tiền được.**

## Trong ca

Máy tự theo dõi:
```
Két phải có = Tiền đầu ca
            + Thu tiền mặt
            + Tiền cọc nhận (mặt)
            − Chi từ két
            − Hoàn tiền mặt (khi hủy HĐ)
```

## Chốt ca — NV order gửi số đếm

NV order chỉ thấy "Chốt ca của tôi":
1. Đếm toàn bộ tiền trong két
2. Gõ "Tiền đếm được" (**không thấy số máy tính**)
3. Ghi chú nếu có (VD: "Thối nhầm 1 khách 10.000₫")
4. Bấm "Gửi kết quả đếm"
5. Trạng thái: "Đã gửi số đếm. Quản lý sẽ đối soát và xác nhận chốt ca"

**NV order cần quyền cash.close = yes mới được xác nhận chốt ca trực tiếp.** Mặc định NV chỉ gửi số đếm.

## Chốt ca — Quản lý đối soát

Quản lý thấy đầy đủ:
1. Số NV order đã đếm (nếu NV gửi trước)
2. Tự đếm lại
3. Bảng tính:
   - Tiền đầu ca
   - \+ Thu tiền mặt trong ca
   - \+ Tiền cọc nhận (tiền mặt)
   - \− Chi từ két trong ca
   - \− Hoàn tiền mặt
   - **= Két phải có**
4. Gõ "Tiền đếm thực tế"
5. Máy báo: Khớp / Thừa / Thiếu
6. Lệch → ghi lý do bắt buộc
7. Gõ "Để lại trong két" (tiền đầu ca sau, VD: 1.000.000₫)
8. Phần còn lại = "Nộp chủ"
9. Bấm "Xác nhận chốt ca"

QL làm các bước trên ở POS (Ca của tôi) hoặc ngay trong thẻ Biên bản các ca ở Quản lý › Tiền & Két ([management-panel.md](../ui/management-panel.md)) — cùng quy tắc, cùng điều kiện chặn, xác nhận bằng PIN.

**Lệch quá mức lệch két chấp nhận (Cài đặt › Hạn mức, mặc định 20.000₫, chỉ Chủ đổi) → máy báo chủ.**

**Chưa chốt ca được nếu:**
- Còn bàn chưa thanh toán
- Còn phiếu chi chờ duyệt ([expense.md](expense.md))

## Biên bản các ca

Bảng hiện tất cả ca:

| Ca | NV order | Phải có | Đếm được | Lệch | Nộp chủ | Chủ nhận | Lý do |
|----|----------|---------|----------|------|---------|---------|-------|

### Cột "Nộp chủ":
- Số tiền QL phải đưa chủ = Đếm được − Để lại
- Chủ bấm "Đã nhận" khi đã cầm tiền
- Chưa bấm = chưa xác nhận

### Cột "NV đếm":
- Nếu NV gửi số đếm trước QL → hiện "NV đếm X₫"
- So sánh NV đếm vs QL đếm → phát hiện gian lận

### Mức lệch:
- Khớp: OK (xanh)
- Lệch ≤ mức lệch chấp nhận: cảnh báo nhẹ (vàng)
- Lệch > mức lệch chấp nhận: báo chủ (đỏ)
- 1 người thiếu nhiều ca liền: dấu hiệu gian lận

### Bồi thường:
- Chênh lệch két thiếu → máy tạo dòng sổ sách (chenhquy)
- Chủ bấm "NV bồi thường" → ghi dòng thu (boithuong) vào quỹ tiền mặt

## Mở ca mới

Ngay sau chốt ca:
- Tên ca: "Ca chiều"
- NV order: chọn người
- Tiền đầu ca: điền sẵn số vừa để lại
- Bấm "Mở ca mới"

## Giao ca giữa ngày

1. NV order ca sáng gửi số đếm
2. Quản lý đếm lại, bấm "Xác nhận chốt ca"
3. Gõ "Để lại trong két" → phần còn lại = "Nộp chủ"
4. Cất tiền nộp riêng, đưa chủ
5. Mở ca mới ngay (tiền đầu ca = số vừa để lại)

## Chốt ngày

**Ai:** Quản lý / Chủ

**Điều kiện (checklist 6 mục):**
- ✅ Đã chốt ca cuối cùng
- ✅ Đã chốt kho (cân thực tế)
- ✅ Đã đếm thịt sống trong tủ
- ✅ Không còn bàn mở
- ✅ Đã duyệt hết yêu cầu chờ

Chốt ngày → Khóa sổ ngày đó trong Sổ sách. Lưu snapshot: doanh thu, lãi gộp, hao hụt, tồn kho cuối.
