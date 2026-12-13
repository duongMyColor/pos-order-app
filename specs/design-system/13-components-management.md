# 13 · Thành phần màn Quản lý

> Status: **Approved** | Version: 0.5 | Cập nhật: 13/12/2026 | Mục lục: [README](README.md)
> Liên quan: [ui/management-panel.md](../ui/management-panel.md), [ui/docs.md](../ui/docs.md), [features/bookkeeping.md](../features/bookkeeping.md), [features/fraud-detection.md](../features/fraud-detection.md). Dùng chủ yếu trên điện thoại của chủ/QL.

## Bố cục

**CMP-M-01 — Khung Quản lý**:
- **Appbar** (`.appbar`, `.brand`, `.tabs`): logo 32px (chữ "QQ") + tên quán (Lexend 17px) + dòng phụ 12px; hàng tab trang kiểu segmented (`.tab`, nền `--surface-2`, tab đang chọn nền `--surface` + bóng) gồm Quản lý · Sổ sách · nhãn nhóm `TÀI LIỆU` (`.tab-sep`, 10.5px chữ HOA, vạch trái) · các trang tài liệu (`.tab.doc`, chữ 500). Badge đếm đỏ (`.cnt`). Cuộn ngang khi hẹp.
- **Thanh người dùng** (`.mg-topbar`, `.mg-who`): avatar 40px (`.av`) + tên (đậm) + vai trò (12.5px muted) + nút Đăng xuất (`.btn.sm`); bên phải (`.mg-shift`) ca hiện tại 12.5px muted, tên NV order đậm.
- **Chip mục** (`.mg-nav`, `.chip`): 4 chip Tổng quan · Tiền & Két · Kho · Cài đặt, badge đỏ (`.n`). Dưới là dòng ghi chú vai trò (`.role-note`, 12.5px muted).
- **Nội dung** (`.mg`): lưới 12 cột, gap 14px; thẻ `panel card` (padding 16px, tiêu đề h3 15px Lexend) chiếm `span12` / `span6` (nửa hàng; ≤ 900px thành cả hàng).

## Thành phần

| Mã | Component | Prototype | Quy định |
|----|-----------|-----------|----------|
| CMP-M-02 | `KpiCard` | `.kpi` | Nhãn + số 24px Lexend + dòng phụ 12.5px. Chiếm 3/12 cột (6/12 ở ≤ 900px, 12/12 ở ≤ 520px) |
| CMP-M-03 | `AlertBanner` | `.mg-alert` | Dải cảnh báo `danger` / `warn`, có viền. Bấm vào thì đi tới chi tiết |
| CMP-M-04 | `TodoItem` | `.todo-i` | Việc cần làm: nhãn mức độ (CẦN NGAY / NÊN XEM / THÔNG TIN) + nội dung + nút |
| CMP-M-05 | `ApprovalItem` | `.appr-i` | Yêu cầu chờ duyệt, nền `--warn-soft`, nút [Duyệt] [Từ chối] |
| CMP-M-06 | `MeatFlowRow` | `.flow`, `.flow-box` | Dòng thịt 1 thành phẩm: tên + dòng phụ bên trái, các ô nền `--surface-2` (nhãn 11px in hoa muted + số đậm + kg phụ) nối bằng mũi tên → : Mua sống → Vào lò → Đã bán → Bỏ · NV ăn → Còn lại. (Thay `StockCard` thẻ tồn cũ) |
| CMP-M-07 | `ShrinkageRow` | `.hh-row`, `.hh-bar` | Hao hụt: tên · thanh 20px có nhãn % · tồn POS · tồn thực. Màu theo [CLR-03](03-colors.md) |
| CMP-M-08 | `BarChart` (ngang) | `.bar-row`, `.bk-bar` | Tên · thanh 10px accent · giá trị căn phải. **Vẽ bằng CSS**, không dùng thư viện |
| CMP-M-09 | `HourlyChart` (cột) | `.hourly-wrap`, `.rp-bars` | Cột theo giờ/ngày, cao 80–120px; cột "đang diễn ra" màu warn |
| CMP-M-10 | `DataTable` | `table`, `.tbl-wrap` | Tiêu đề cột 11px chữ HOA. Cột số căn phải. Dòng bị hủy: gạch ngang + muted. **≤ 640px chuyển thành thẻ** (`table.cardable`). > 100 dòng phải ảo hóa (TECH-08) |
| CMP-M-11 | `StatCard` | `.cs-card`, `.an-card`, `.bk-k` | Thẻ số nhỏ căn giữa; biến thể `bad` (đỏ), `need` (vàng), `ok` (xanh) |
| CMP-M-12 | `ResultBanner` | `.bk-res`, `.diff-ok`, `.diff-bad` | Kết quả đối soát: OK / lệch nhẹ / lệch lớn |
| CMP-M-13 | `HealthCheck` | `.hc`, `.hc-r`, `.hc-score` | Điểm tổng 40px + các dòng kiểm tra có icon tròn 30px (ok / warn / bad / wait) |
| CMP-M-14 | `FraudCase` | `.fr-case`, `.fx` | Thẻ mở/đóng (`<details>`): số thứ tự, tên tình huống, mức độ, cách kiểm tra |
| CMP-M-15 | `PermissionSelector` | `.pv-seg`, `.pv` | Seg nhỏ: quyền có/không → **Không** / **Có**; quyền 3 mức → **Không** (danger) / **Cần duyệt** (warn) / **Tự làm** (accent); hạn mức → ô nhập số — theo [auth-permissions.md](../features/auth-permissions.md) |
| CMP-M-16 | `AccountPicker` (đăng nhập) | `.lg-card`, `.lg-a`, `.av` | Lưới thẻ người dùng ≥ 118px (avatar chữ cái 40px), chọn người rồi nhập PIN (`PinPad` CMP-P-14) |
| CMP-M-17 | `SubTabs` | `.bk-tabs` | Tab gạch chân 3px accent, cao 44px, cuộn ngang; có nhãn nhóm |
| CMP-M-18 | `DayGroupList` | `.bk-day`, `.bk-ln` | Danh sách sổ theo ngày: đầu ngày có tổng; mỗi dòng gồm giờ · nội dung · số tiền · menu thao tác |
| CMP-M-19 | `Guide` (Hướng dẫn) | `.guide`, `.gcard`, `.gstep` | Thẻ hướng dẫn có vạch màu trên đầu, các bước đánh số tròn 36px. Màu vạch chuyển thành token (TECH-12) |
| CMP-M-22 | `FindingCard` (Khẩn cấp / Nên xem) | `.fx`, `.fx-top`, `.fx-row`, `.fx-acts` | Thẻ viền trái 5px (`warn`; `bad` = danger), lưới `minmax(340px,1fr)`. Dòng đầu 12px: mức (đậm, màu theo mức) · pill nhóm · số tiền (≈, đậm, căn phải). Tiêu đề 15px. 2 dòng "Vì sao" / "Nên làm" (nhãn 110px muted 12px). Nút [Xem chỗ gốc →] + [Đã xử lý] (primary) — bấm mở form **Kết quả** (Không sao / Có sai phạm) + ghi chú bắt buộc ≥ 3 ký tự ngay trong thẻ. Thẻ tự động (chờ chủ duyệt, chưa chốt kho / đếm tủ sau 22:00) không có nút Đã xử lý, thay bằng dòng muted "Tự hết khi việc này được làm xong." |
| CMP-M-23 | `OwnerChecklist` | `.ock`, `.ock-i`, `.ock-row` | 2 cột (1 cột ≤ 760px), nhãn nhóm `HẰNG NGÀY · x/y`; mỗi việc: ô tick 22px + chữ (gạch ngang + muted khi xong) cao ≥ 44px, nút [Mở] bên phải |
| CMP-M-24 | `ProfitLossCard` | `.pl` | Dòng chính (đậm) / dòng trừ (`.sub`, 13px muted, thụt 10px, có dấu −) / dòng tổng (`.tot`, viền trên 2px, Lexend 18px, màu accent nếu lãi, danger nếu lỗ). Chú thích 12px muted |
| CMP-M-25 | `DocPage` (Tài liệu) | `.guide`, `.guide-hero`, `.qt-card`, `.bkg`, `.gk-*`, `.st-*`, `.fr-*`, `.doc-back` | Trang tài liệu rộng tối đa 860px căn giữa; hero tiêu đề 28px Lexend; thẻ nội dung `--surface`, bo 14px. Class lấy theo prototype; màu cố định trong prototype đổi sang token (TECH-12) |
| CMP-M-27 | `WhyHelp` (❓ Phần này để làm gì?) | `details.why`, `.why-i` | `<details>` thu gọn: summary chữ `--info` đậm 13px "❓ Phần này để làm gì?"; mở ra nền `--info-soft` bo 10px, 2 đoạn: giải thích + "**Ví dụ:**". Trong Sổ sách dùng dạng ⓘ tròn 24px mở popover 320px |
| CMP-M-26 | `DayCloseCard` | `.dayc`, `.dayc-l` | Checklist chốt ngày dạng pill: ✓ nền `--accent-soft` / ✕ nền `--danger-soft`, 12.5px; thẻ có viền trái accent khi đủ điều kiện |

## Quy định

**CMP-M-20 — Tải lười theo tab:** mỗi mục trên thanh chip là 1 gói tải riêng (TECH-11). Mở Quản lý chỉ tải Tổng quan.

**CMP-M-21 — Ẩn theo quyền:** mục chỉ Chủ được xem (Sổ sách, Gian lận, lãi lỗ) **không được render** với vai trò khác. Không chỉ ẩn bằng CSS.

## Lịch sử thay đổi

| Version | Ngày | Nội dung |
|---------|------|----------|
| 0.1 | 12/12/2026 | Lấy từ prototype |
| 0.2 | 12/12/2026 | Chủ dự án duyệt: theo đề xuất D1–D4, X1–X5; D5 đổi sang Tailwind CSS |
| 0.5 | 13/12/2026 | Chủ dự án duyệt làm giống prototype: CMP-M-22 Đã xử lý mở form Kết quả + ghi chú; thẻ tự động ghi "Tự hết khi việc này được làm xong." |
| 0.4 | 13/12/2026 | Chủ dự án duyệt theo prototype: CMP-M-06 đổi thành dòng chảy thịt; CMP-M-15 nhãn Không / Cần duyệt / Tự làm (khớp auth-permissions.md); thêm CMP-M-27 |
| 0.3 | 13/12/2026 | Chủ dự án duyệt làm giống prototype: khung Quản lý có appbar + tab Tài liệu, 4 chip mục; thêm CMP-M-22…26 |
