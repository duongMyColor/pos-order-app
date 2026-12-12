# 13 · Thành phần màn Quản lý

> Status: **Approved** | Version: 0.2 | Cập nhật: 12/12/2026 | Mục lục: [README](README.md)
> Liên quan: [ui/management-panel.md](../ui/management-panel.md), [features/bookkeeping.md](../features/bookkeeping.md), [features/fraud-detection.md](../features/fraud-detection.md). Dùng chủ yếu trên điện thoại của chủ/QL.

## Bố cục

**CMP-M-01 — Khung Quản lý** (`.mg`): lưới 12 cột, gap 14px. Điều hướng bằng **thanh chip ngang cuộn được** (`.mg-nav`) có badge đếm (X3). Thanh trên (`.mg-topbar`) gồm người đăng nhập, vai trò và ca hiện tại.

## Thành phần

| Mã | Component | Prototype | Quy định |
|----|-----------|-----------|----------|
| CMP-M-02 | `KpiCard` | `.kpi` | Nhãn + số 24px Lexend + dòng phụ 12.5px. Chiếm 3/12 cột (6/12 ở ≤ 900px, 12/12 ở ≤ 520px) |
| CMP-M-03 | `AlertBanner` | `.mg-alert` | Dải cảnh báo `danger` / `warn`, có viền. Bấm vào thì đi tới chi tiết |
| CMP-M-04 | `TodoItem` | `.todo-i` | Việc cần làm: nhãn mức độ (CẦN NGAY / NÊN XEM / THÔNG TIN) + nội dung + nút |
| CMP-M-05 | `ApprovalItem` | `.appr-i` | Yêu cầu chờ duyệt, nền `--warn-soft`, nút [Duyệt] [Từ chối] |
| CMP-M-06 | `StockCard` | `.sk-card` | Vạch màu 4px trên đầu (ok/low/out) + tên + số 22px + thanh tồn 8px + dòng meta |
| CMP-M-07 | `ShrinkageRow` | `.hh-row`, `.hh-bar` | Hao hụt: tên · thanh 20px có nhãn % · tồn POS · tồn thực. Màu theo [CLR-03](03-colors.md) |
| CMP-M-08 | `BarChart` (ngang) | `.bar-row`, `.bk-bar` | Tên · thanh 10px accent · giá trị căn phải. **Vẽ bằng CSS**, không dùng thư viện |
| CMP-M-09 | `HourlyChart` (cột) | `.hourly-wrap`, `.rp-bars` | Cột theo giờ/ngày, cao 80–120px; cột "đang diễn ra" màu warn |
| CMP-M-10 | `DataTable` | `table`, `.tbl-wrap` | Tiêu đề cột 11px chữ HOA. Cột số căn phải. Dòng bị hủy: gạch ngang + muted. **≤ 640px chuyển thành thẻ** (`table.cardable`). > 100 dòng phải ảo hóa (TECH-08) |
| CMP-M-11 | `StatCard` | `.cs-card`, `.an-card`, `.bk-k` | Thẻ số nhỏ căn giữa; biến thể `bad` (đỏ), `need` (vàng), `ok` (xanh) |
| CMP-M-12 | `ResultBanner` | `.bk-res`, `.diff-ok`, `.diff-bad` | Kết quả đối soát: OK / lệch nhẹ / lệch lớn |
| CMP-M-13 | `HealthCheck` | `.hc`, `.hc-r`, `.hc-score` | Điểm tổng 40px + các dòng kiểm tra có icon tròn 30px (ok / warn / bad / wait) |
| CMP-M-14 | `FraudCase` | `.fr-case`, `.fx` | Thẻ mở/đóng (`<details>`): số thứ tự, tên tình huống, mức độ, cách kiểm tra |
| CMP-M-15 | `PermissionSelector` | `.pv-seg`, `.pv` | 3 mức: **Được** (accent) / **Cần duyệt** (warn) / **Không** (danger) — theo [auth-permissions.md](../features/auth-permissions.md) |
| CMP-M-16 | `AccountPicker` (đăng nhập) | `.lg-card`, `.lg-a`, `.av` | Lưới thẻ người dùng ≥ 118px (avatar chữ cái 40px), chọn người rồi nhập PIN (`PinPad` CMP-P-14) |
| CMP-M-17 | `SubTabs` | `.bk-tabs` | Tab gạch chân 3px accent, cao 44px, cuộn ngang; có nhãn nhóm |
| CMP-M-18 | `DayGroupList` | `.bk-day`, `.bk-ln` | Danh sách sổ theo ngày: đầu ngày có tổng; mỗi dòng gồm giờ · nội dung · số tiền · menu thao tác |
| CMP-M-19 | `Guide` (Hướng dẫn) | `.guide`, `.gcard`, `.gstep` | Thẻ hướng dẫn có vạch màu trên đầu, các bước đánh số tròn 36px. Màu vạch chuyển thành token (TECH-12) |

## Quy định

**CMP-M-20 — Tải lười theo tab:** mỗi mục trên thanh chip là 1 gói tải riêng (TECH-11). Mở Quản lý chỉ tải Tổng quan.

**CMP-M-21 — Ẩn theo quyền:** mục chỉ Chủ được xem (Sổ sách, Gian lận, lãi lỗ) **không được render** với vai trò khác. Không chỉ ẩn bằng CSS.

## Lịch sử thay đổi

| Version | Ngày | Nội dung |
|---------|------|----------|
| 0.1 | 12/12/2026 | Lấy từ prototype |
| 0.2 | 12/12/2026 | Chủ dự án duyệt: theo đề xuất D1–D4, X1–X5; D5 đổi sang Tailwind CSS |
