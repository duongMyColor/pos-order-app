# Sổ sách & Báo cáo tài chính

> Status: Draft | Priority: P1 | Depends on: shift-cashier.md, payment.md, expense.md
> 13/12/2026 — Chủ dự án duyệt làm giống prototype: Giá vốn tách dòng con, hộp thoại Chi tiết, kỳ dùng chung (mặc định 7 ngày), NV bồi thường từ Sổ thu chi, Số dư đầu / Thuế sửa ngay trong tab, ghi app trả và đối chiếu trại trong tab Công nợ, Thuế từ đầu năm + dự báo, danh sách khóa tháng.
> 14/12/2026 — Rà soát kế toán: sửa P&L (hoàn tiền → giảm trừ DT, thêm giảm giá KM), ghi rõ phương pháp giá vốn BQGQ, sửa thuế (bỏ chế độ "over", dưới 1 tỷ miễn thuế, giá bán đã gồm thuế), thêm tuổi nợ, thanh lý tài sản, số chứng từ, hạn mức quỹ, SIDE_COST vào lãi gộp/món, chuyển quỹ cần kiểm soát.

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

## 23 Nhóm bút toán (BK_G)

| Mã | Tên | Loại |
|----|-----|------|
| ban | Bán hàng | Thu (auto) |
| thukhac | Thu khác | Thu (manual) |
| coc | Tiền cọc | Thu (auto) |
| appve | App trả tiền về | Thu (manual) |
| von | Góp vốn | Thu (manual) |
| phiapp | Phí app Grab/Shopee | Chi (auto) |
| hoantien | Hoàn tiền khách | Giảm trừ DT (auto) |
| giamgia | Giảm giá KM + điểm | Giảm trừ DT (auto) |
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
| thanhlytaisan | Thanh lý tài sản | Thu hoặc Chi (manual) |

### Dòng tự động (auto) vs Nhập tay (manual)

**Dòng auto:** Máy tự ghi từ: đơn hàng (ban, giamgia), thanh toán (coc), chi từ két (vanhanh, nguyenlieu), phiếu nhập NL (nguyenlieu), chốt ca (chenhquy), hủy HĐ (hoantien), phí app (phiapp).

**Dòng manual:** Chủ nhập tay cho: thu khác (thukhac), góp vốn (von), app trả về (appve), lương (luong), mặt bằng (matbang), điện nước (diennuoc), chi khác (khac), nộp thuế (thue), rút vốn (rutvon), thanh lý tài sản (thanhlytaisan).

## 4 Quỹ (BK_FUND)

| Mã | Tên | Mô tả |
|----|-----|-------|
| cash | Tiền mặt | Két tiền |
| bank | Ngân hàng | Tài khoản NH |
| app | Trên app | Grab/Shopee giữ chưa trả |
| none | Không ảnh hưởng quỹ | Khấu hao, phí app ước tính, giảm giá |

## Phương pháp tính giá vốn: Bình quân gia quyền liên hoàn (BQGQ)

Áp dụng cho thịt thành phẩm (vịt quay, gà quay, heo quay, sườn quay):

```
Mỗi lần nhập lò mới:
  Giá BQ mới = (Tồn cũ × Giá BQ cũ + Nhập mới × Giá nhập/kg) ÷ (Tồn cũ + Nhập mới)

Khi bán:
  Giá vốn = số kg bán × Giá BQ tại thời điểm bán

Giá nhập/kg tính từ:
  - Thịt sống: Tiền mua ÷ Số kg thành phẩm ra lò (không phải số kg sống)
  - Nếu chưa có giá mua (mẻ đầu tiên): dùng giá vốn ước (cost) trong danh mục kho
```

Phù hợp Thông tư 200/2014/TT-BTC Điều 24, khoản 2c. Cho phép tính giá vốn realtime sau mỗi lần nhập.

Nguyên liệu phụ (gạo, rau, nước mắm…): v1 không tính giá vốn theo món bán, lấy theo tiền nhập trong kỳ (xem P&L dòng "Nguyên liệu").

## Số chứng từ (bkRef)

Mỗi dòng thu chi có mã chứng từ tự tăng theo ngày:
- Thu: `THU-YYYYMMDD-NNN` (VD: THU-20261214-001)
- Chi: `CHI-YYYYMMDD-NNN` (VD: CHI-20261214-005)
- Chuyển quỹ: `CQ-YYYYMMDD-NNN`
- Điều chỉnh: `DC-YYYYMMDD-NNN`

NNN tăng liên tục trong ngày, không được trùng, không được bỏ số. Dòng hủy vẫn giữ số chứng từ (không tái sử dụng).

## 1. Kết quả kinh doanh (tab kq)

### Công thức P&L (bkPL):

**Lưu ý: Giá bán trên menu đã bao gồm thuế. Doanh thu ghi nhận = tổng giá bán khách trả.**

```
1. Doanh thu bán hàng              (ban — tổng giá bán, đã gồm thuế)
   − Giảm giá KM + điểm            (giamgia — auto từ đơn hàng)
   − Hoàn tiền khách                (hoantien — khi hủy HĐ, trả hàng)
   − Phí app Grab, Shopee           (phiapp)
   + Thu khác                       (thukhac)
   ± Điều chỉnh                     (dieuchinh)
2. = Doanh thu thuần

   − Giá vốn hàng bán (COGS) — dòng con (chỉ hiện dòng ≠ 0):
     · Từng loại thịt "X đã bán"    (kg bán × giá BQGQ tại thời điểm bán)
     · Nguyên liệu theo tiền nhập trong kỳ (8 loại lớn nhất + "Nguyên liệu khác",
       gồm cả nhập NL ghi ở Sổ chi; NL theo định mức: mở rộng sau)
     · Phụ liệu kèm món — SIDE_COST (nước chấm, rau sống, hộp xốp…)
     · Thịt bỏ đi · Nhân viên ăn ca · Hao hụt khi chốt kho
3. = Lãi gộp

   − Chi phí hoạt động:
     · Vận hành (than, gas, đá…)    (vanhanh)
     · Lương nhân viên               (luong - từ bảng lương chấm công hoặc thực chi)
     · Thuê mặt bằng                 (matbang - cố định/tháng)
     · Điện, nước, internet          (diennuoc - cố định/tháng)
     · Chi khác                      (khac)
     · Khấu hao tài sản             (từ Thiết lập > Tài sản)
     ± Thừa/thiếu quỹ khi chốt ca  (chenhquy)
     ± Điều chỉnh                   (dieuchinh)
4. = Lãi trước thuế

   − Thuế ước tính (chỉ khi DT năm ≥ 1 tỷ):
     GTGT + TNCN = 4,5% × Doanh thu thuần
     (Dưới 1 tỷ/năm: miễn thuế → dòng này = 0, hiện "Miễn thuế")
5. = Lãi sau thuế
```

### Chi phí cố định hàng tháng (S.fixed):
Chủ cài 1 lần:
- Thuê mặt bằng (rent): VD 8.000.000₫
- Lương nhân viên (salary): VD 21.000.000₫ — ưu tiên từ bảng lương chấm công (attendance.md); nếu chưa ghi từ chấm công thì dùng số cố định này
- Điện nước internet (util): VD 3.000.000₫
- Khác (other): VD 1.000.000₫

Nếu tháng chưa ghi thực chi → máy tạm phân bổ theo ngày. Khi ghi thực chi → dùng số thực. Mỗi dòng chi phí cố định ghi chú nguồn số: "thực chi" / "phân bổ" / "thực chi + phân bổ".

### Chi tiết:
Các dòng Doanh thu, Giảm giá, Phí app, Giá vốn, Lãi gộp và các nhóm chi phí có nút "Chi tiết ›" mở hộp thoại (tiêu đề kèm kỳ, cao tối đa 70% màn hình, cuộn):
- **Doanh thu**: theo ngày, theo kênh, theo phương thức thanh toán
- **Giảm giá**: danh sách đơn có giảm giá, loại (KM/điểm/mốc thưởng), tổng
- **Lãi gộp**: cách tính, món lãi nhiều nhất, lãi gộp từng ngày
- **Giá vốn**: cách tính (BQGQ), các thành phần, giá vốn từng ngày
- **Nhóm khác**: danh sách dòng sổ (Thừa/thiếu quỹ gồm cả NV bồi thường)

### So sánh kỳ trước:
- Mỗi dòng hiện % tăng/giảm so với kỳ trước cùng số ngày; % làm tròn số nguyên
- Kỳ dùng chung cho các tab, mặc định 7 ngày: Hôm nay | 7 ngày | Tháng này | Tháng trước | Tùy chọn

### Báo cáo phụ:
- **Điểm hòa vốn**: Mỗi ngày cần bán tối thiểu X₫ (≈ Y con vịt). Công thức: (cố định/30 + khấu hao/30 + vận hành TB/ngày) ÷ tỷ lệ lãi gộp
- **Doanh thu theo kênh**: Counter, Dine-in, Table, Delivery, Preorder
- **Kiểm tra chéo giá vốn**: So giá vốn theo tiền mua (tồn đầu + mua − tồn cuối) vs giá vốn máy tính theo BQGQ. Chênh ≤3% = khớp, 3-6% = cần xem, >6% = có vấn đề
- **Lãi gộp theo món**: (Giá bán − giá vốn thịt BQGQ − SIDE_COST) từng món, % lãi, phần trong tổng lãi. Món chưa có giá vốn hiện "—", xếp cuối
- **Theo ngày**: Bảng ngày × (doanh thu, giảm giá, đơn, tiền mặt, QR, app, lãi gộp, hao hụt, thịt thiếu, trạng thái sổ); chỉ hiện ngày có số liệu; lãi gộp = doanh thu − giảm giá − phí app − giá vốn của ngày
- **Food cost %**: Tỷ lệ giá vốn / doanh thu thuần (xem phần Food cost % bên dưới)
- **Báo cáo chi NVL hàng ngày**: Bảng ngày × chi phí nguyên vật liệu (xem phần Báo cáo chi NVL)
- **Tổng hợp mua hàng theo NCC**: Báo cáo theo nhà cung cấp (xem phần Tổng hợp NCC)

### Food cost % (Tỷ lệ giá vốn / doanh thu):

Hiện ngay trên P&L, dòng riêng sau COGS:

```
Food cost % = COGS ÷ Doanh thu thuần × 100
```

Hiển thị:
- Dòng "Food cost %" ngay sau tổng COGS, format: `XX.X%`
- Màu theo ngưỡng (Chủ cài ở ⚙ Thiết lập, mặc định 40%):
  - ≤ ngưỡng: xanh lá — "Tốt"
  - ngưỡng < X ≤ ngưỡng+10%: vàng — "Cần xem lại"
  - \> ngưỡng+10%: đỏ — "Vượt ngưỡng!"
- Tooltip/chi tiết: "Giá vốn X₫ / Doanh thu thuần Y₫ = Z%"
- So sánh với kỳ trước: hiện % thay đổi (↑/↓)
- Cảnh báo khi vượt ngưỡng: InfoBox vàng/đỏ ở đầu tab Kết quả

Cài đặt ngưỡng food cost:
- Tại ⚙ Thiết lập → thêm trường "Ngưỡng food cost %" (mặc định 40, min 10, max 80)
- Ghi nhật ký khi thay đổi

### Báo cáo chi NVL hàng ngày (Daily Material Cost):

Card "Chi NVL hàng ngày" trong tab Kết quả, sau các báo cáo phụ:

Bảng: mỗi dòng = 1 ngày trong kỳ:

| Cột | Nội dung |
|-----|----------|
| Ngày | dd/mm |
| Mua thịt | Tổng tiền mua thịt sống trong ngày |
| Mua NL | Tổng tiền nhập nguyên liệu trong ngày |
| Vận hành | Chi vận hành (than, gas, đá…) |
| Tổng NVL | Mua thịt + Mua NL + Vận hành |
| Doanh thu | Doanh thu ngày |
| NVL/DT | Tổng NVL ÷ Doanh thu × 100 (%) |

- Dòng tổng cuối bảng
- Dòng trung bình/ngày
- NVL/DT > 60% → đỏ, 50-60% → vàng, ≤ 50% → xanh
- So sánh với kỳ trước (tổng NVL và NVL/DT trung bình)
- Nút "Xuất CSV"

Nguồn dữ liệu:
- Mua thịt: từ phiếu mua thịt sống (raw_meat_purchases), nhóm theo ngày
- Mua NL: từ phiếu nhập nguyên liệu (ingredient_logs, type = 'in'), nhóm theo ngày
- Vận hành: từ sổ chi nhóm `vanhanh`, nhóm theo ngày
- Doanh thu: từ đơn hàng đã thanh toán, nhóm theo ngày

### Tổng hợp mua hàng theo NCC/tháng (Supplier Purchase Summary):

Card "Mua hàng theo NCC" trong tab Kết quả, sau báo cáo chi NVL:

Bảng: mỗi dòng = 1 nhà cung cấp:

| Cột | Nội dung |
|-----|----------|
| NCC | Tên nhà cung cấp |
| Số lần mua | Số phiếu trong kỳ |
| Tổng tiền | Σ tiền mua |
| TB/lần | Tổng tiền ÷ Số lần |
| % tổng mua | Tổng tiền NCC ÷ Tổng mua tất cả × 100 |
| So kỳ trước | % tăng/giảm so với kỳ trước |

- Sắp xếp theo Tổng tiền giảm dần (NCC lớn nhất trên cùng)
- Dòng tổng cuối bảng
- Nguồn: phiếu mua thịt sống + phiếu nhập NL, nhóm theo supplier
- So sánh giá: nếu cùng 1 mặt hàng mua từ ≥ 2 NCC → hiện "Giá TB: X₫/kg từ A vs Y₫/kg từ B"
- Nút "Xuất CSV"

## 2. Sổ thu chi (tab so)

Ghi chép mọi dòng tiền thu/chi.

### Chức năng:
- **+ Thêm khoản**: Nhập tay dòng thu hoặc chi (manual)
- **⇄ Chuyển quỹ**: Chuyển tiền giữa Két ↔ Ngân hàng
- **Bộ lọc**: Tìm kiếm, lọc theo nhóm, Tất cả / Máy ghi / Nhập tay
- **Tổng**: Số dòng, Tổng thu, Tổng chi, Chênh lệch

### Mỗi dòng hiện:
- Số chứng từ (bkRef), thời gian, diễn giải, dòng phụ nhóm (BK_G) · quỹ · người ghi, số tiền, nguồn (auto/manual/adj); ảnh phiếu là nút xem ảnh riêng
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
- Thu: thukhac, von, appve, thanhlytaisan (nếu bán > giá trị còn lại)
- Chi: luong, matbang, diennuoc, khac, vanhanh, thue, rutvon, thanhlytaisan (nếu bán < giá trị còn lại)
- Chi phí lương/mặt bằng/điện nước: có trường "Tháng của chi phí" (per) để ghi chi phí tháng trước/sau

### Chuyển quỹ:
- Chọn chiều: Tiền mặt → Ngân hàng hoặc ngược lại
- Nhập số tiền, ngày, diễn giải
- Máy tạo 2 dòng (1 chi + 1 thu) cùng pair ID
- Không ghi ngày tương lai, không ghi ngày đã khóa
- **Kiểm soát**: chỉ Chủ / QL thực hiện; chuyển > 5.000.000₫ cần Chủ xác nhận; ghi nhật ký

## 3. Sổ quỹ (tab quy)

Theo dõi dòng tiền theo quỹ: **Tiền mặt** hoặc **Ngân hàng**.

### Thông tin:
- Đầu kỳ → + Thu trong kỳ → − Chi trong kỳ → = Cuối kỳ theo sổ
- Bộ lọc theo kỳ (Hôm nay / 7 ngày / Tháng này / Tháng trước / Tùy chọn)
- Danh sách dòng tiền mặt hoặc ngân hàng trong kỳ

### Hạn mức quỹ tiền mặt:
- Cảnh báo khi két < 500.000₫ → "Két sắp hết tiền lẻ" (vàng)
- Đề xuất nộp NH khi két > 5.000.000₫ → "Nên nộp ngân hàng" (xanh dương)
- Chủ chỉnh 2 ngưỡng này tại ⚙ Thiết lập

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

### Phân tích tuổi nợ (aging):

| Nhà cung cấp | < 7 ngày | 7-14 ngày | 14-30 ngày | > 30 ngày | Tổng |

Màu theo cột:
- < 7 ngày: xanh (bình thường)
- 7-14 ngày: vàng
- 14-30 ngày: cam — cảnh báo "Nợ sắp quá hạn"
- \> 30 ngày: đỏ — cảnh báo "Nợ quá hạn"

Dòng tổng cuối bảng. Bấm vào ô → hiện danh sách phiếu nợ trong nhóm tuổi đó.

### App còn nợ quán:
- Tổng tiền Grab/Shopee chưa trả (đơn app − phí − số app đã trả); dòng "Lần app trả gần nhất: N ngày trước"
- Form "Ghi app đã trả" ngay trong tab: chọn app (nếu nhiều app) + số tiền + mã đối soát + app trừ thêm (nếu có)
- Máy ghi dòng "App trả tiền về" vào quỹ Ngân hàng
- Nút "App đã trả hết kỳ" cho từng app (hiện khi còn nợ > 0 và ≤ 5% doanh thu app): ghi số còn lại nhỏ là phí app
- Tuổi nợ app: hiện bao nhiêu ngày kể từ kỳ chưa trả đầu tiên; > 14 ngày → vàng, > 30 ngày → đỏ

### Đối chiếu trại (farmRecon):
- Phiếu thịt sống chưa trả nhóm theo trại; mỗi trại 1 bảng: ngày, số con, tiền, người ghi, ảnh phiếu giao; dòng tổng "Máy ghi"
- Nhập số con + tiền theo hóa đơn trại → khớp hoặc lệch
- Chọn cách trả → "Đối chiếu & trả"

## 5. Thuế (tab thue)

### Nguyên tắc:
- **Giá bán trên menu đã bao gồm thuế** — không cần quy đổi ngược
- **Doanh thu < 1 tỷ/năm: miễn thuế hoàn toàn** (không phải nộp GTGT lẫn TNCN)
- **Doanh thu ≥ 1 tỷ/năm: nộp thuế trên toàn bộ doanh thu** (không tính trên phần vượt)

### Cài đặt:
- GTGT: mặc định 3% (dịch vụ ăn uống, TT 40/2021)
- TNCN: mặc định 1.5%
- Tổng: 4.5% × Doanh thu thuần
- Ngưỡng miễn thuế: 1 tỷ/năm — dưới ngưỡng miễn thuế, trên ngưỡng nộp toàn bộ
- Tùy chọn: không tính đơn app vào doanh thu chịu thuế (exApp) — vì app đã kê khai thuế
- Dưới ngưỡng → dùng mẫu S1a-HKD; trên ngưỡng → dùng S2b/S2c-HKD

Chủ sửa cài đặt thuế ngay trong tab, ghi nhật ký.

### Doanh thu từ đầu năm so với mốc:
- Doanh thu từ 1/1, % so với mốc (threshold)
- Dự báo cả năm = trung bình/ngày × 365; cảnh báo nếu sắp vượt mốc (≥ 80%)
- Trạng thái: "Miễn thuế (DT < 1 tỷ)" hoặc "Phải nộp thuế (DT ≥ 1 tỷ)"
- Thuế ước tính từ đầu năm (= 0 nếu miễn)
- Doanh thu đơn app từ đầu năm (nếu bật exApp → hiện riêng)
- Ghi chú ngày bắt đầu có số liệu

### Mẫu sổ thuế:
- **S1a-HKD**: Sổ doanh thu bán hàng (hộ dưới 1 tỷ/năm)
- **S2b-HKD**: Sổ doanh thu bán hàng (hộ trên 1 tỷ/năm)
- **S2c-HKD**: Sổ chi tiết doanh thu, chi phí (hộ trên 1 tỷ/năm)

Theo Thông tư 152/2025/TT-BTC. Xuất CSV mở bằng Excel.

### Mẫu xuất bổ sung (khi DT ≥ 1 tỷ):
- **Bảng kê hàng hóa mua vào**: từ phiếu nhập NL + phiếu mua thịt sống, nhóm theo NCC
- **Sổ theo dõi tài sản cố định**: từ tab Tài sản, theo TT 45/2013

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
- Phương pháp đường thẳng: Giá mua ÷ Số tháng = Khấu hao/tháng (TT 45/2013/TT-BTC)
- Trừ vào lãi mỗi tháng trong tab Kết quả
- Trạng thái: Đang khấu hao / Đã hết / Đã thanh lý

### Thanh lý tài sản:
- Khi bán hoặc vứt bỏ thiết bị cũ → bấm "Thanh lý"
- Nhập: Lý do (bán/hỏng/không dùng), Giá bán (0 nếu vứt), Trả bằng (NH/Tiền mặt)
- Máy tính:
  - Giá trị còn lại = Giá mua − Khấu hao lũy kế
  - Lãi thanh lý = Giá bán − Giá trị còn lại (> 0 → Thu khác; < 0 → Chi phí; = 0 → không ghi)
- Ghi 1 dòng Sổ thu chi (thanhlytaisan), quỹ theo cách trả
- Ngưng khấu hao từ tháng thanh lý
- Trạng thái chuyển "Đã thanh lý" (gạch ngang, giữ lại trong danh sách)

### Thông tin hiện cho mỗi tài sản:
| Cột | Nội dung |
|-----|----------|
| Tên | Tên tài sản |
| Giá mua | Số tiền mua |
| Ngày mua | dd/mm/yyyy |
| Thời gian sử dụng | N tháng |
| Khấu hao/tháng | Giá mua ÷ N |
| Khấu hao lũy kế | Tổng đã khấu hao đến nay |
| Giá trị còn lại | Giá mua − Lũy kế |
| Trạng thái | Đang khấu hao / Đã hết / Đã thanh lý |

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
- Trên ngưỡng: S2b-HKD + S2c-HKD + Bảng kê hàng hóa mua vào + Sổ TSCĐ
- Các mẫu khác: Sổ thu chi chi tiết, Kết quả kinh doanh
- File CSV có BOM (mở Excel không lỗi tiếng Việt)

## Dòng tự động (bkLines)

Máy tự tạo dòng sổ từ:
- **Đơn hàng**: Mỗi đơn thanh toán → 1 dòng thu (ban), quỹ theo phương thức (cash/bank/app). Nếu có giảm giá → thêm 1 dòng (giamgia), quỹ = none
- **Chi từ két**: Mỗi phiếu chi NV/QL → 1 dòng chi
- **Phiếu nhập NL**: Trả tiền → 1 dòng chi (nguyenlieu)
- **Phiếu mua thịt sống**: Trả tiền két → 1 dòng chi
- **Chốt ca**: Chênh lệch két → 1 dòng (chenhquy)
- **Hủy HĐ**: Hoàn tiền → 1 dòng giảm trừ (hoantien), quỹ theo phương thức hoàn
- **Phí app**: Ước tính 25% → 1 dòng giảm trừ (phiapp), quỹ = none

## Hướng dẫn đọc sổ

Nút "Hướng dẫn đọc sổ" mở trang giải thích:
- Mỗi tab là gì, để làm gì
- Ví dụ thực tế cho từng loại dòng
- Cách dò lệch quỹ
- Cách đọc kết quả kinh doanh
- Giải thích giá vốn BQGQ bằng ví dụ số
