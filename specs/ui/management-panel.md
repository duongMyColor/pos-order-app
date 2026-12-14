# Màn hình quản lý (Management Panel)

> Status: Draft | Version: 0.5 | Cập nhật: 14/12/2026 | Priority: P1 | Depends on: features/shift-cashier.md, features/bookkeeping.md, features/fraud-detection.md
> Giao diện chi tiết: [design-system/13-components-management.md](../design-system/13-components-management.md). Bố cục lấy theo prototype "Quán Quay POS" (tab Quản lý).

## Truy cập

- QL và Chủ đăng nhập → thấy tab "Quản lý"
- NV order không thấy tab này
- Mở `/manage` → chỉ cần **nhập PIN 5 số**, không ghép thiết bị, không chọn tên ([SEC-04](../backend/04-auth-security.md)). PIN của NV không phải Chủ/QL → báo "PIN không đúng"

## Layout

```
┌──────────────────────────────────────────────────────────────────────┐
│ [QQ] Tên quán                                                        │
│ (Quản lý ②)(Sổ sách*) │ TÀI LIỆU (Bắt đầu)(Hướng dẫn)(Quy trình)     │
│                       │ (Hiểu Sổ sách*)(Gian lận*)   ◄─ cuộn ngang ─► │
├──────────────────────────────────────────────────────────────────────┤
│ (C) Tên · Vai trò  [Đăng xuất]          Ca sáng · từ 07:00 · NV order Hà │
│ (Tổng quan)(Tiền & Két ②)(Kho)(Cài đặt)                              │
│ Dòng ghi chú vai trò                                                 │
├──────────────────────────────────────────────────────────────────────┤
│                         NỘI DUNG MỤC                                 │
└──────────────────────────────────────────────────────────────────────┘
* Chỉ Chủ thấy
```

- **Thanh trên cùng** (appbar): logo + tên quán, và hàng tab trang: **Quản lý**, **Sổ sách** (chỉ Chủ), rồi nhóm **Tài liệu** (Bắt đầu, Hướng dẫn, Quy trình, Hiểu Sổ sách, Gian lận). Tab Quản lý có số đỏ = số yêu cầu chờ duyệt. Nội dung các trang Tài liệu: xem [ui/docs.md](docs.md).
- **Thanh người dùng** (trong tab Quản lý): avatar chữ cái đầu + tên + vai trò + nút Đăng xuất; bên phải: ca đang mở (tên ca · giờ mở · NV order đứng quầy) hoặc "Chưa mở ca".
- **4 mục** dạng chip ngang: **Tổng quan · Tiền & Két · Kho · Cài đặt**. Chip Tiền & Két có số đỏ = yêu cầu chờ duyệt.
- **Dòng ghi chú vai trò** dưới chip:
  - Chủ: "Toàn quyền. 4 mục: Tổng quan · Tiền & Két · Kho · Cài đặt. Tổng quan là nơi kiểm tra quán và gian lận mỗi tối."
  - QL: "Điều hành ca tại quán. Giống Chủ nhưng không xem lãi lỗ, giá vốn, thiết lập ngân hàng."
- Mỗi mục là **một trang cuộn dọc gồm nhiều thẻ** (`panel card`), mỗi thẻ có tiêu đề riêng. Phần nào vai trò không có quyền thì không render (CMP-M-21).

## Tổng quan

### Chủ (theo thứ tự trên xuống)

1. **Hôm nay quán có ổn không?** (thẻ tóm tắt): dòng lớn "N khẩn cấp · M nên xem" / "Không có gì khẩn cấp · M nên xem" / "Mọi thứ bình thường, chưa thấy gì đáng ngờ", dòng "Số tiền liên quan khoảng X", 1 dòng giải thích ("Máy tự soi nhật ký, két, kho, sổ chi mỗi khi bạn mở trang").
2. **Khẩn cấp (N)** và **Nên xem (M)**: lưới thẻ phát hiện (CMP-M-22), 2 khối luôn hiện (không có thẻ → "Không có."). Nguồn: các tình huống mức "Có vấn đề" (→ Khẩn cấp) và "Cần xem" (→ Nên xem) của [Kiểm tra sức khỏe quán + 24 tình huống](../features/fraud-detection.md) trong ngày, cộng phát hiện từ Việc chủ cần làm (đơn app chủ báo Không có, mua thử không thấy đơn → Khẩn cấp). Mỗi thẻ: mức · nhóm (Tiền / Thịt / Người) · "≈ X" (số tiền ước tính) · tiêu đề · **Vì sao** · **Nên làm** · nút [Xem chỗ gốc →] (mở đúng mục/thẻ liên quan) và [Đã xử lý].
   - **Đã xử lý**: mở form **Kết quả** (Không sao / Có sai phạm) + ghi chú bắt buộc ≥ 3 ký tự → lưu server, ghi nhật ký. Dưới lưới có danh sách **"✓ Đã xử lý (N)"**, mỗi dòng có [Mở lại].
   - **Thẻ tự động** (yêu cầu chờ chủ duyệt; sau 22:00 chưa chốt kho / chưa đếm tủ) không có nút Đã xử lý, ghi "Tự hết khi việc này được làm xong."
3. **Chốt ngày**: checklist điều kiện ([shift-cashier.md › Chốt ngày](../features/shift-cashier.md)) dạng pill xanh ✓ / đỏ ✕ + nút [Chốt ngày]. Còn thiếu việc thì nút bị khóa, ghi "Còn thiếu N việc". Đã chốt → "Đã chốt ngày" + giờ.
4. **Việc kiểm tra của chủ** (CMP-M-23): 2 cột **Hằng ngày** và **Tuần này**, mỗi việc là ô tick + nút [Mở] tới đúng chỗ. Ghi chú: "Tick khi làm xong. Máy ghi lại giờ, tuần sau tự làm mới." — máy ghi giờ tick; việc hằng ngày tự bỏ tick sang ngày mới, việc tuần tự bỏ tick sang tuần mới. Danh sách việc lấy theo [procedures/owner.md](../procedures/owner.md):
   - Hằng ngày: Xem bảng "Hôm nay quán có ổn không?" · Biên bản các ca: ca nào lệch két · Nhật ký: hủy hóa đơn, hủy món, xóa đơn · Sổ chi: từng khoản có hợp lý
   - Tuần: Hao hụt 7 ngày: ô đỏ hoặc 0% liên tục · Thịt sống: đối chiếu các ngày · Đơn giá nguyên liệu có tăng vô lý · Khách tích điểm mua dày bất thường · Cân thử 1 phần thịt hoặc đếm két bất chợt
5. **4 KPI**: Lãi hôm nay (ước tính, so hôm qua / cùng thứ tuần trước) · Doanh thu (số đơn, so hôm qua) · Két phải có (đầu ca + thu mặt + cọc − chi từ két) · Tiền cọc đang giữ (số đơn hẹn chưa lấy).
6. **Lãi lỗ hôm nay** (CMP-M-24) và **Doanh thu theo giờ** (CMP-M-09), mỗi thẻ nửa hàng.
7. **Loại đơn & thanh toán** (thanh ngang theo loại đơn + dòng Mặt / QR / App giao hàng kèm %) và **Món bán chạy** (8 món), mỗi thẻ nửa hàng.
8. **Chi tiết 24 tình huống gian lận** (thu gọn mặc định): dashboard đầy đủ của [fraud-detection.md › Dashboard Gian lận](../features/fraud-detection.md) — cảnh báo tự động, việc chủ cần làm, xu hướng 7 ngày, mua thử bí mật.

### Quản lý

1. **Việc cần làm** (CMP-M-04): xếp theo mức Gấp → Cần xem → Lưu ý, mỗi dòng có nút [Xử lý] tới đúng chỗ. Gồm: yêu cầu chờ duyệt, quên ra ca, tỷ lệ hủy > 3% (Gấp), bàn mở quá 90 phút, đơn hẹn trong 4 giờ tới ("Đơn hẹn {giờ}: tên khách" · đã cọc / chưa cọc), món sắp hết / hết, nguyên liệu dưới tối thiểu, QR chưa khớp ngân hàng, NV chưa nộp tiền, lệch két ca vừa chốt (đỏ nếu vượt mức lệch két chấp nhận), chưa chốt kho / chưa đếm tủ cuối ngày.
2. **Chốt ngày** (như Chủ).
3. **4 KPI**: Doanh thu (so hôm qua) · Số đơn (trung bình/đơn) · Két phải có (chi từ két hôm nay) · Tiền cọc đang giữ.
4. **Đơn đặt trước** (bảng giờ lấy · khách · món · cọc) và **Gợi ý nhập lò {Thứ}** (thứ của ngày mai, [inventory.md](../features/inventory.md)).
5. **Loại đơn & thanh toán** và **Món bán chạy** (như Chủ).

Không có: lãi lỗ, giá vốn, phí app, chi tiết gian lận.

## Giải thích tại chỗ

Các thẻ có nút **❓ Phần này để làm gì?** (thu gọn mặc định): bấm mở ra 1 câu giải thích + 1 ví dụ ngay trong thẻ (CMP-M-27). Chỉ là chữ hướng dẫn, không đổi nghiệp vụ. Có ở: Hôm nay quán có ổn không, Chốt ngày, Chờ duyệt, Nhật ký kiểm soát, Biên bản các ca, Sổ chi hôm nay, Dòng thịt hôm nay, Chốt kho, Thịt sống, Đối chiếu với trại, Phân quyền, Chi phí cố định. Trong Sổ sách dùng dạng ⓘ nhỏ cạnh tiêu đề thẻ.

## Tiền & Két

Trang cuộn gồm các thẻ:

1. **Chờ duyệt (N)** (CMP-M-05): mỗi yêu cầu 1 dòng gọn nền vàng — tiêu đề · số tiền, dòng phụ người · giờ · chi tiết · lý do, ảnh (nếu có) là ảnh nhỏ bấm để phóng to, [Từ chối] [Duyệt] bên phải; yêu cầu cần Chủ thì QL thấy pill "Chờ chủ duyệt". Có liên kết xem yêu cầu **đã xử lý**. Ghi chú: "Khi quản lý có mặt, duyệt ngay trên POS bằng PIN. Khi vắng, yêu cầu hiện ở đây và trên điện thoại."
2. **Hủy theo nhân viên**: thẻ số nhỏ cho mọi NV (kể cả 0 hủy) — số lần hủy + tổng tiền, KM/điểm máy tự áp (số lần · tiền). ≥ 2 hủy → thẻ đỏ.
3. **Nhật ký kiểm soát** ([audit-log.md](../features/audit-log.md)): chip lọc nằm bên phải tiêu đề Tất cả / Hủy, trả lại / KM, điểm (máy tự áp) / In lại, mở két, sửa giá…; bảng Giờ · Nhân viên · Loại · Đơn · Số tiền · Lý do · Người duyệt. Ghi chú: "Nhật ký chỉ ghi thêm, không ai sửa hoặc xóa được, kể cả chủ."
4. **Đối chiếu của chủ** (chỉ Chủ):
   - **"So N đơn Grab/Shopee với app"** (đơn hôm nay + hôm qua chưa so): mỗi đơn [✓ Có trên app] / [✕ Không có]; so xong hết → "Đã so hết, tất cả đều có". Đơn đánh dấu Không có → thành thẻ Khẩn cấp ở Tổng quan. Kết quả lưu server, ghi nhật ký.
   - **Mua thử bí mật** — ô viền nét đứt ngay trong thẻ (giờ mua · số tiền · ghi chú → [Tìm đơn khớp]), không mở hộp thoại. Mỗi lần mua thử lưu server kèm ghi chú; dòng "Đã mua thử N lần, M lần có đơn" + 5 kết quả gần nhất.
5. **Biên bản các ca** ([shift-cashier.md](../features/shift-cashier.md)) — thẻ riêng: dải trạng thái trên đầu ("Ổn · Không có ca nào đáng lo" / Cần xem / Gấp), bảng Ca · NV order · Máy tính phải có (chỉ Chủ/QL) · Đếm được · Lệch · Nộp chủ (kèm Chủ nhận) · Lý do ghi lại, chú giải màu Khớp / Lệch ít / Lệch nhiều, dòng "Ca đang mở: két lúc này phải có X". QL (không phải Chủ) thấy thêm thẻ ca đang mở hoặc [Mở ca] khi chưa có ca, và **chốt ca ngay trong thẻ** ("Chốt ca · đối soát két"): điều kiện chặn chốt ca, Két phải có, Tiền đếm thực tế, Để lại trong két / Nộp chủ → [Xác nhận chốt ca] + PIN — cùng quy tắc với chốt ca trên POS ([shift-cashier.md](../features/shift-cashier.md)). Bảng biên bản của QL ẩn cột "Lý do ghi lại" và chú giải màu, thay bằng dòng "Lệch quá X sẽ báo chủ cửa hàng." (X = mức lệch két chấp nhận).
6. **Sổ chi hôm nay** ([expense.md](../features/expense.md)) — thẻ riêng, chỉ ngày hôm nay; góc phải "Tổng chi · Chi từ két"; form ghi chi 1 hàng ngay trong thẻ (loại · nội dung · số tiền · trả bằng · ảnh hóa đơn → [+ Ghi chi]) + bảng khoản chi trong ngày (pill đỏ "Sát hạn mức", "Có thể chia nhỏ" — cách tính ở [expense.md](../features/expense.md)) + thẻ **Chi theo người ghi hôm nay** (mỗi người 1 thẻ, có khoản bị gắn nhãn → "N khoản cần xem") + chú thích ý nghĩa 2 nhãn.
7. **Ngân hàng** (người có quyền `cash.approve`): giao dịch ngân hàng chưa khớp / đã khớp / QL đã gán.

## Kho

Thanh tab con (Seg gọn, không giãn hết chiều ngang) trên đầu:

| Tab con | Nội dung |
|---------|----------|
| **Dòng thịt hôm nay** | Các thẻ xếp dọc: **Dòng thịt hôm nay** — mỗi thành phẩm 1 hàng ô Mua sống → Vào lò → Đã bán → Bỏ · NV ăn → Còn lại (gà/vịt: con + kg; heo/sườn: kg), [+ Nhập lò] [+ Nhập thịt sống]; **Thành phẩm đang bán** — bảng Mặt hàng (ngưỡng báo sắp hết) · Còn lại · Trạng thái · Nhập hôm nay · Đã bán · Bỏ · NV ăn · Hết hàng lúc · [+ Nhập lò] [Ghi bỏ / hỏng] [Lịch sử]; **Gợi ý quay ngày mai** (nửa chiều ngang; mỗi món "≈ X · {Thứ} tuần trước bán Y · ghi chú"); **Thịt sống** ([raw-meat.md](../features/raw-meat.md)) gồm: dải 4 số tóm tắt; **Bảng thịt sống theo ngày** (ma trận ngày × Mua vào / Vào lò / Chết-hỏng / Phải còn / Đếm được / Lệch cho từng loại, kỳ 7 ngày / Tháng; bấm ô Mua vào xem và hủy phiếu ngày đó; đếm tủ gõ ở ô hôm nay); **Công nợ trại** (Chủ — ma trận trại × ngày + [Đối chiếu & trả] mở hộp thoại) |
| **Chốt kho cuối ngày** | Chốt kho (cân thực tế), **Hao hụt theo ngày** (ma trận mặt hàng × ngày, kỳ 7 / 30 ngày, cột TB, ô tô nền theo mức — [inventory.md](../features/inventory.md)) |
| **Nguyên liệu** | [ingredients.md](../features/ingredients.md): tồn kho (kỳ Tuần / Tháng: ma trận nguyên liệu × ngày, ô = nhập / kiểm kê, hàng Tiền nhập), phiếu nhập, kiểm kê, nợ NCC. Số đỏ = số nguyên liệu cần mua |
| **Lịch sử kho** | Lịch sử phiếu kho, lọc theo loại |
| **Danh mục & ngưỡng** | Kg mỗi con, ngưỡng sắp hết, giữ qua đêm, giá vốn/kg (chỉ Chủ). [+ Thêm mặt hàng] (Chủ), [Sửa] (Chủ / QL — QL không đổi giá vốn, số g/con, ngưng bán), [Ngưng] / [Bán lại] (Chủ) |

Bật / tắt món (báo hết món) **không** nằm ở Kho mà ở Cài đặt › Menu & giá (cột "Đang bán").

## Cài đặt

Trang cuộn gồm các thẻ (thẻ nào vai trò không có quyền thì không hiện):

1. **Chấm công hôm nay** (bảng: Nhân viên · Vào · Ra · Giờ làm · Đơn · Doanh thu (chỉ người có `report.revenue`) · [Chấm vào/ra]) + **Bảng giờ công** ([attendance.md](../features/attendance.md))
2. **Tài khoản** (bảng: Tên · Vai trò · Đăng nhập · thao tác): danh sách NV + vai trò, tạo / sửa / khóa, đặt lại PIN (chỉ Chủ), lịch sử đăng nhập
3. **Phân quyền** (chỉ Chủ): hàng thẻ vai trò (số người, số việc tự làm / cần duyệt) + chi tiết vai trò đang chọn — mỗi quyền có nhãn + 1 dòng giải thích ([auth-permissions.md](../features/auth-permissions.md)), chọn Không / Cần duyệt / Tự làm (CMP-M-15). Liên kết **"Xem bảng so sánh tất cả vai trò"** mở bảng mọi quyền × mọi vai trò + mục "Cố định, không chỉnh được".
4. **Chi phí cố định hằng tháng** + dòng **Phí nền tảng** (chỉ Chủ). Thuế và Số dư đầu quỹ sửa trong Sổ sách › Thuế / Số dư đầu.
5. **Khách hàng & tích điểm**: 4 thẻ số (Thành viên, TB lần mua, Điểm đã tích, Điểm đã dùng), danh sách thành viên tìm theo SĐT/tên, lịch sử mua, điểm, Top VIP
6. **Menu & giá**: bảng món, giá từng đơn vị, cột **Đang bán** (công tắc bật / tắt món — báo hết món, quyền `pos.soldOut`), [Sửa] [Xóa] [+ Thêm món]. Hiện khi có `menu.price` hoặc `pos.soldOut`; chỉ người có `menu.price` mới sửa / xóa món, sửa giá. **Xóa** = xóa mềm (hóa đơn cũ giữ tên món), ghi nhật ký; không xóa được khi món đang có trong đơn chưa xong, đang nằm trong KM, hoặc là quà mốc 20 lần ([menu-pricing.md](../features/menu-pricing.md)).
7. **Khuyến mãi** (chỉ Chủ): danh sách, tạo/sửa/bật-tắt, báo cáo hiệu quả
8. **Hạn mức** (QL + Chủ xem, chỉ Chủ sửa): **Mức lệch két chấp nhận** (mặc định 20.000₫) — lệch quá mức này khi chốt ca → báo Chủ ([shift-cashier.md](../features/shift-cashier.md)).
   **Thanh toán & thiết bị** dạng dòng gọn: VietQR (tài khoản ngân hàng nhận QR, chỉ Chủ sửa) · Báo có tự động (lần nhận cuối) · Máy in quầy (Print Bridge đang chạy / mất kết nối) · Thuế VAT trên hóa đơn: Tắt; **Thiết bị** đã ghép (QL + Chủ) thu gọn mặc định.
9. **Giao diện** (1 dòng gọn): Sáng / Tối / Theo máy (mặc định Sáng)

## Sổ sách (tab trang, chỉ Chủ)

Theo [bookkeeping.md](../features/bookkeeping.md). Đầu trang: 5 ô tóm tắt + banner **Thiết lập lần đầu**. Tab: HẰNG NGÀY **Kết quả · Sổ thu chi · Sổ quỹ · Công nợ** │ CUỐI THÁNG **Khóa & xuất sổ** │ ⚙ THIẾT LẬP **Thuế · Tài sản · Số dư đầu**. Kỳ dùng chung cho các tab (mặc định 7 ngày). Thuế và Số dư đầu sửa ngay trong Sổ sách; Chi phí cố định ở Cài đặt. Xuất CSV.

## Lịch sử thay đổi

| Version | Ngày | Nội dung |
|---------|------|----------|
| 0.1 | 12/12/2026 | Bản đầu: 11 mục chip ngang |
| 0.5 | 14/12/2026 | Chủ dự án duyệt đổi bố cục Kho sang dạng ma trận như Bảng lương: Thịt sống — dải tóm tắt + Bảng thịt sống theo ngày (gộp phiếu mua và đối chiếu các ngày) + Công nợ trại (đối chiếu & trả trong hộp thoại); Hao hụt theo ngày kỳ 7 / 30 ngày; Nguyên liệu kỳ Tuần / Tháng thành ma trận theo ngày |
| 0.4 | 13/12/2026 | Chủ dự án duyệt làm giống prototype: Tổng quan Chủ — Đã xử lý mở form Kết quả + ghi chú, lưu server, danh sách Đã xử lý + Mở lại, thẻ tự động; Tổng quan QL thêm việc cần làm; Tiền & Két — so đơn app và mua thử lưu server, QL chốt ca ngay trong thẻ Biên bản, nhãn Sổ chi; Kho — cột Hết hàng lúc, thêm/sửa/ngưng mặt hàng; Cài đặt — Doanh thu theo NV ở Chấm công, giải thích từng quyền + bảng so sánh mọi vai trò, Thuế/Số dư đầu chuyển sang Sổ sách, Xóa món, thẻ Hạn mức (mức lệch két chấp nhận); Sổ sách — nhóm tab Hằng ngày / Cuối tháng / Thiết lập |
| 0.3 | 13/12/2026 | Chủ dự án duyệt làm giống prototype từng mục: nút "❓ Phần này để làm gì?"; Tiền & Két tách Biên bản các ca và Sổ chi hôm nay thành thẻ riêng, Mua thử bí mật ngay trong thẻ, Chờ duyệt dạng dòng gọn; Kho › Dòng thịt hôm nay dạng dòng chảy + bảng Thành phẩm, Thịt sống tách thẻ, Gợi ý quay chuyển khỏi Danh mục; Bật / tắt món chuyển sang Cài đặt › Menu & giá; Cài đặt dạng bảng |
| 0.2 | 13/12/2026 | Chủ dự án duyệt làm giống prototype: appbar có tab Quản lý · Sổ sách · Tài liệu; Quản lý gom còn 4 mục Tổng quan · Tiền & Két · Kho · Cài đặt; Tổng quan Chủ thêm thẻ Khẩn cấp / Nên xem, Chốt ngày, Việc kiểm tra của chủ, Lãi lỗ hôm nay; dashboard Gian lận chuyển vào Tổng quan (thu gọn), tab Gian lận thành trang tài liệu |
