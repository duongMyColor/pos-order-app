# Sổ sách & Báo cáo tài chính

> Status: Draft | Priority: P1 | Depends on: shift-cashier.md, payment.md, expense.md
> 13/12/2026 — Chủ dự án duyệt làm giống prototype: Giá vốn tách dòng con, hộp thoại Chi tiết, kỳ dùng chung (mặc định 7 ngày), NV bồi thường từ Sổ thu chi, Số dư đầu / Thuế sửa ngay trong tab, ghi app trả và đối chiếu trại trong tab Công nợ, Thuế từ đầu năm + dự báo, danh sách khóa tháng.

## Tổng quan

Sổ sách **chỉ Chủ xem**. QL đăng nhập POS → không thấy menu Sổ sách. Cần đăng nhập PIN Chủ để vào.

Giao diện gồm 3 nhóm tab:

**Hằng ngày:**
- Kết quả kinh doanh (kq)
- Sổ thu chi (so)
- Sổ quỹ (quy)
- Công nợ (no)

**Cuối tháng:**
- Khóa & xuất sổ (khoa)

**⚙ Thiết lập:**
- Thuế (thue)
- Tài sản (ts)
- Số dư đầu (sodu)

## Tổng quan nhanh (Summary cards)

Hiện 5 ô tóm tắt ở đầu trang:
1. **Lãi sau thuế tháng này** — bấm vào tab Kết quả
2. **Tiền đang có** — Két + Ngân hàng, bấm vào tab Sổ quỹ
3. **Quán còn nợ** — Số khoản chưa trả, bấm vào tab Công nợ
4. **App còn nợ quán** — Grab/Shopee chưa trả
5. **Đối chiếu tối nay** — Trạng thái đối chiếu tiền mặt + ngân hàng (✓ Đã xong / Chưa làm)

## Thiết lập lần đầu (Setup Banner)

Hiện khi chưa cài đủ 4 mục:
1. Số dư đầu quỹ — Tiền có sẵn ngày bắt đầu dùng sổ
2. Chi phí cố định hằng tháng — Thuê, lương, điện nước
3. Tỷ lệ thuế — GTGT + TNCN
4. Tài sản (lò, tủ, xe…) — Khấu hao

Banner ẩn được. Các mục vẫn ở ⚙ Thiết lập. Bấm "Chi phí cố định hằng tháng" → mở Quản lý › Cài đặt. Mục Tài sản xong khi đã có ≥ 1 tài sản hoặc Chủ bấm "✓ Danh sách đã đủ" (ghi nhật ký).

## 22 Nhóm bút toán (BK_G)

| Mã | Tên | Loại |
|----|-----|------|
| ban | Bán hàng | Thu (auto) |
| thukhac | Thu khác | Thu (manual) |
| coc | Tiền cọc | Thu (auto) |
| appve | App trả tiền về | Thu (manual) |
| von | Góp vốn | Thu (manual) |
| phiapp | Phí app Grab/Shopee | Chi (auto) |
| hoantien | Hoàn tiền khách | Chi (auto) |
| nguyenlieu | Nguyên liệu, thịt, hàng hóa | Chi (auto) |
| vanhanh | Vận hành (than, gas, đá…) | Chi (auto) |
| luong | Lương nhân viên | Chi (manual) |
| matbang | Thuê mặt bằng | Chi (manual) |
| diennuoc | Điện, nước, internet | Chi (manual) |
| khac | Chi khác | Chi (manual) |
| thue | Nộp thuế | Chi (manual) |
| trano | Trả nợ NCC | Chi (auto) |
| rutvon | Rút vốn | Chi (manual) |
| taisan | Mua tài sản | Chi (auto) |
| chuyenquy | Chuyển quỹ | Cả hai |
| chenhquy | Chênh lệch quỹ khi chốt ca | Cả hai |
| boithuong | NV bồi thường | Thu |
| dieuchinh | Điều chỉnh (kỳ đã khóa) | Cả hai |

### Dòng tự động (auto) vs Nhập tay (manual)

**Dòng auto:** Máy tự ghi từ: đơn hàng (ban), thanh toán (coc), chi từ két (vanhanh, nguyenlieu), phiếu nhập NL (nguyenlieu), chốt ca (chenhquy), hủy HĐ (hoantien).

**Dòng manual:** Chủ nhập tay cho: thu khác (thukhac), góp vốn (von), app trả về (appve), lương (luong), mặt bằng (matbang), điện nước (diennuoc), chi khác (khac), nộp thuế (thue), rút vốn (rutvon).

## 4 Quỹ (BK_FUND)

| Mã | Tên | Mô tả |
|----|-----|-------|
| cash | Tiền mặt | Két tiền |
| bank | Ngân hàng | Tài khoản NH |
| app | Trên app | Grab/Shopee giữ chưa trả |
| none | Không ảnh hưởng quỹ | Khấu hao, phí app ước tính |

## 1. Kết quả kinh doanh (tab kq)

### Công thức P&L (bkPL):
```
1. Doanh thu bán hàng           (ban)
   − Phí app Grab, Shopee       (phiapp)
   + Thu khác                    (thukhac)
   ± Điều chỉnh                 (dieuchinh)
2. = Doanh thu thuần

   − Giá vốn (tiền hàng đã bán) — dòng con (chỉ hiện dòng ≠ 0):
     · Từng loại thịt "X đã bán"    (thịt × giá mua bình quân)
     · Nguyên liệu theo tiền nhập trong kỳ (8 loại lớn nhất + "Nguyên liệu khác",
       gồm cả nhập NL ghi ở Sổ chi; NL theo định mức: mở rộng sau)
     · Thịt bỏ đi · Nhân viên ăn ca · Hao hụt khi chốt kho
3. = Lãi gộp

   − Chi phí hoạt động:
     · Vận hành (than, gas, đá…)   (vanhanh)
     · Lương nhân viên              (luong - cố định/tháng hoặc thực chi)
     · Thuê mặt bằng               (matbang - cố định/tháng)
     · Điện, nước, internet         (diennuoc - cố định/tháng)
     · Chi khác                     (khac)
     · Khấu hao tài sản            (từ Thiết lập > Tài sản)
     ± Thừa/thiếu quỹ khi chốt ca (chenhquy)
     ± Điều chỉnh                  (dieuchinh)
4. = Lãi trước thuế

   − Thuế ước tính {GTGT+TNCN}% (VD "Thuế ước tính 4,5%"; rate × doanh thu)
5. = Lãi sau thuế
```

### Chi phí cố định hàng tháng (S.fixed):
Chủ cài 1 lần:
- Thuê mặt bằng (rent): VD 8.000.000₫
- Lương nhân viên (salary): VD 21.000.000₫
- Điện nước internet (util): VD 3.000.000₫
- Khác (other): VD 1.000.000₫

Nếu tháng chưa ghi thực chi → máy tạm phân bổ theo ngày. Khi ghi thực chi → dùng số thực. Mỗi dòng chi phí cố định ghi chú nguồn số: "thực chi" / "phân bổ" / "thực chi + phân bổ".

### Chi tiết:
Các dòng Doanh thu, Phí app, Giá vốn, Lãi gộp và các nhóm chi phí có nút "Chi tiết ›" mở hộp thoại (tiêu đề kèm kỳ, cao tối đa 70% màn hình, cuộn):
- **Lãi gộp**: cách tính, món lãi nhiều nhất, lãi gộp từng ngày
- **Giá vốn**: cách tính, các thành phần, giá vốn từng ngày
- **Nhóm khác**: danh sách dòng sổ (Thừa/thiếu quỹ gồm cả NV bồi thường)

### So sánh kỳ trước:
- Mỗi dòng hiện % tăng/giảm so với kỳ trước cùng số ngày; % làm tròn số nguyên
- Kỳ dùng chung cho các tab, mặc định 7 ngày: Hôm nay | 7 ngày | Tháng này | Tháng trước | Tùy chọn

### Báo cáo phụ:
- **Điểm hòa vốn**: Mỗi ngày cần bán tối thiểu X₫ (≈ Y con vịt). Công thức: (cố định/30 + khấu hao/30 + vận hành TB/ngày) ÷ tỷ lệ lãi gộp
- **Doanh thu theo kênh**: Counter, Dine-in, Table, Delivery, Preorder
- **Kiểm tra chéo giá vốn**: So giá vốn theo tiền mua (tồn đầu + mua − tồn cuối) vs giá vốn máy tính theo món bán. Chênh ≤3% = khớp, 3-6% = cần xem, >6% = có vấn đề
- **Lãi gộp theo món**: Doanh thu − giá vốn từng món, % lãi, phần trong tổng lãi. Món chưa có giá vốn hiện "—", xếp cuối
- **Theo ngày**: Bảng ngày × (doanh thu, đơn, tiền mặt, QR, app, lãi gộp, hao hụt, thịt thiếu, trạng thái sổ); chỉ hiện ngày có số liệu; lãi gộp = doanh thu − phí app − giá vốn của ngày

## 2. Sổ thu chi (tab so)

Ghi chép mọi dòng tiền thu/chi.

### Chức năng:
- **+ Thêm khoản**: Nhập tay dòng thu hoặc chi (manual)
- **⇄ Chuyển quỹ**: Chuyển tiền giữa Két ↔ Ngân hàng
- **Bộ lọc**: Tìm kiếm, lọc theo nhóm, Tất cả / Máy ghi / Nhập tay
- **Tổng**: Số dòng, Tổng thu, Tổng chi, Chênh lệch

### Mỗi dòng hiện:
- Thời gian, diễn giải, dòng phụ nhóm (BK_G) · chứng từ · quỹ · người ghi, số tiền, nguồn (auto/manual/adj); ảnh phiếu là nút xem ảnh riêng
- Trạng thái: bình thường / đã hủy / đã sửa
- Nhập tay: pill "Nhập tay". Điều chỉnh: pill "Điều chỉnh"

### Thao tác trên dòng:
- **Ngày chưa khóa**: Sửa / Xóa (xóa cần bấm 2 lần)
- **Ngày đã khóa**: Chỉ dòng đã lưu (nhập tay, điều chỉnh, chuyển quỹ, dòng máy ghi cần lưu) có nút "Điều chỉnh" → tạo dòng điều chỉnh mới
- **Dòng chuyển quỹ**: Không sửa, chỉ xóa rồi tạo lại
- **Dòng auto**: Không sửa/xóa
- **Dòng thiếu quỹ khi chốt ca** (chenhquy): nút "NV bồi thường" → ghi dòng `boithuong` (tiền mặt, `ref_type` = `shift_comp`), mỗi ca 1 lần; đã ghi → hiện "NV đã bồi thường"
- **Dòng mua tài sản**: hiện "Ở Tài sản" (sửa ở tab Tài sản)

### Form thêm khoản:
- Thu: thukhac, von, appve
- Chi: luong, matbang, diennuoc, khac, vanhanh, thue, rutvon
- Chi phí lương/mặt bằng/điện nước: có trường "Tháng của chi phí" (per) để ghi chi phí tháng trước/sau

### Chuyển quỹ:
- Chọn chiều: Tiền mặt → Ngân hàng hoặc ngược lại
- Nhập số tiền, ngày, diễn giải
- Máy tạo 2 dòng (1 chi + 1 thu) cùng pair ID
- Không ghi ngày tương lai, không ghi ngày đã khóa

## 3. Sổ quỹ (tab quy)

Theo dõi dòng tiền theo quỹ: **Tiền mặt** hoặc **Ngân hàng**.

### Thông tin:
- Đầu kỳ → + Thu trong kỳ → − Chi trong kỳ → = Cuối kỳ theo sổ
- Bộ lọc theo kỳ (Hôm nay / 7 ngày / Tháng này / Tháng trước / Tùy chọn)
- Danh sách dòng tiền mặt hoặc ngân hàng trong kỳ

### Đối chiếu quỹ (mỗi tối):
1. Máy hiện "Theo sổ, hôm nay két/NH phải có: X₫"
2. Chủ nhập số thực tế (đếm két hoặc số dư app NH)
3. Bấm "Đối chiếu" → Khớp / Lệch
4. Lịch sử đối chiếu gần đây

### Số dư đầu quỹ (tab sodu):
- Chủ nhập ngay trong tab: Ngày bắt đầu (chỉ lần đầu), Tiền mặt (két), Ngân hàng, Lý do
- Lý do bắt buộc từ lần sửa thứ 2 (vì ảnh hưởng toàn bộ Sổ quỹ)

## 4. Công nợ (tab no)

### Quán còn nợ:
- **Nợ trại**: Từ phiếu mua thịt sống ghi nợ (trả bằng "Ghi nợ chủ trả")
- **Nợ nguyên liệu**: Từ phiếu nhập NL ghi nợ
- Mỗi khoản nợ hiện: nhà cung cấp, số phiếu, ngày, số tiền, nút "Trả nợ"
- Trả nợ: chọn Chuyển khoản hoặc Tiền két → máy tự ghi Sổ chi

### App còn nợ quán:
- Tổng tiền Grab/Shopee chưa trả (đơn app − phí − số app đã trả); dòng "Lần app trả gần nhất: N ngày trước"
- Form "Ghi app đã trả" ngay trong tab: chọn app (nếu nhiều app) + số tiền + mã đối soát + app trừ thêm (nếu có)
- Máy ghi dòng "App trả tiền về" vào quỹ Ngân hàng
- Nút "App đã trả hết kỳ" cho từng app (hiện khi còn nợ > 0 và ≤ 5% doanh thu app): ghi số còn lại nhỏ là phí app

### Đối chiếu trại (farmRecon):
- Phiếu thịt sống chưa trả nhóm theo trại; mỗi trại 1 bảng: ngày, số con, tiền, người ghi, ảnh phiếu giao; dòng tổng "Máy ghi"
- Nhập số con + tiền theo hóa đơn trại → khớp hoặc lệch
- Chọn cách trả → "Đối chiếu & trả"

## 5. Thuế (tab thue)

### Cài đặt:
- GTGT: mặc định 3%
- TNCN: mặc định 1.5%
- Tổng: 4.5% × Doanh thu
- Ngưỡng (threshold): 1 tỷ/năm — dưới ngưỡng dùng mẫu S1a-HKD, trên ngưỡng dùng S2b/S2c
- Tùy chọn: không tính đơn app vào doanh thu chịu thuế (exApp)
- Chế độ: toàn bộ doanh thu (all) hoặc chỉ phần vượt ngưỡng (over)

Chủ sửa cài đặt thuế ngay trong tab, ghi nhật ký.

### Doanh thu từ đầu năm so với mốc:
- Doanh thu từ 1/1, % so với mốc (threshold)
- Dự báo cả năm = trung bình/ngày × 365; cảnh báo nếu vượt mốc
- Thuế ước tính từ đầu năm
- Doanh thu đơn app từ đầu năm
- Ghi chú ngày bắt đầu có số liệu

### Mẫu sổ thuế:
- **S1a-HKD**: Sổ doanh thu bán hàng (hộ dưới 1 tỷ/năm)
- **S2b-HKD**: Sổ doanh thu bán hàng (hộ trên 1 tỷ/năm)
- **S2c-HKD**: Sổ chi tiết doanh thu, chi phí (hộ trên 1 tỷ/năm)

Theo Thông tư 152/2025/TT-BTC. Xuất CSV mở bằng Excel.

## 6. Tài sản (tab ts)

### Danh sách mặc định:
| Tài sản | Giá mua | Dùng trong | Khấu hao/tháng |
|---------|---------|-----------|----------------|
| Lò quay 1 | 32.000.000 | 36 tháng | 889.000 |
| Lò quay 2 | 32.000.000 | 36 tháng | 889.000 |
| Tủ đông | 12.000.000 | 24 tháng | 500.000 |
| Tủ kính | 6.000.000 | 24 tháng | 250.000 |

### Thêm tài sản:
- Tên, giá mua, số tháng sử dụng (1-120), ngày mua, trả bằng (NH/Tiền mặt/Đã có từ trước)
- Trả bằng NH/Tiền mặt → máy ghi dòng "Mua tài sản" vào Sổ chi
- "Đã có từ trước": không ghi Sổ chi, chỉ khấu hao

### Khấu hao:
- Phương pháp đường thẳng: Giá mua ÷ Số tháng = Khấu hao/tháng
- Trừ vào lãi mỗi tháng trong tab Kết quả
- Trạng thái: Đang khấu hao / Đã hết

## 7. Khóa sổ (tab khoa)

### Khóa ngày:
- Tự khóa khi bấm "Chốt ngày" (ở Quản lý › Tổng quan); tab chỉ hiện số ngày đã khóa + ngày khóa gần nhất
- Ngày đã khóa: không sửa/xóa dòng, chỉ có thể tạo dòng "Điều chỉnh"

### Khóa tháng:
- Danh sách tháng từ ngày bắt đầu dùng sổ (tối đa 24 tháng), mỗi tháng: 🔒 + lãi + "Mở khóa…" / "Đang mở (tháng chưa hết)" / "Chưa khóa" + nút "Khóa sổ tháng"
- Chỉ khóa tháng đã kết thúc
- Khóa → snapshot lãi lỗ tháng đó (giữ nguyên)
- Mở khóa: bắt buộc ghi lý do, ghi nhật ký

### Xuất sổ cho kế toán:
- Tự đề xuất mẫu phù hợp dựa trên doanh thu năm
- Dưới ngưỡng 1 tỷ: S1a-HKD
- Trên ngưỡng: S2b-HKD + S2c-HKD
- Các mẫu khác: Sổ thu chi chi tiết, Kết quả kinh doanh
- File CSV có BOM (mở Excel không lỗi tiếng Việt)

## Dòng tự động (bkLines)

Máy tự tạo dòng sổ từ:
- **Đơn hàng**: Mỗi đơn thanh toán → 1 dòng thu (ban), quỹ theo phương thức (cash/bank/app)
- **Chi từ két**: Mỗi phiếu chi NV/QL → 1 dòng chi
- **Phiếu nhập NL**: Trả tiền → 1 dòng chi (nguyenlieu)
- **Phiếu mua thịt sống**: Trả tiền két → 1 dòng chi
- **Chốt ca**: Chênh lệch két → 1 dòng (chenhquy)
- **Hủy HĐ**: Hoàn tiền → 1 dòng chi (hoantien)
- **Phí app**: Ước tính 25% → 1 dòng chi (phiapp), quỹ = none

## Hướng dẫn đọc sổ

Nút "Hướng dẫn đọc sổ" mở trang giải thích:
- Mỗi tab là gì, để làm gì
- Ví dụ thực tế cho từng loại dòng
- Cách dò lệch quỹ
- Cách đọc kết quả kinh doanh
