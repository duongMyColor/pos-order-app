# 05 · Bố cục, Khoảng cách, Chuyển động

> Status: **Approved** | Version: 0.3 | Cập nhật: 12/12/2026 | Mục lục: [README](README.md)

## Khoảng cách, bo góc, bóng

**LAY-01 — Khoảng cách** (prototype dùng các giá trị sau, không thêm giá trị khác):
`4 · 6 · 8 · 10 · 12 · 14 · 16 · 20 · 24 · 32` px.
Lề trang: `16px`, cộng thêm vùng an toàn `env(safe-area-inset-*)`.

**LAY-02 — Bo góc:**

| Token | Giá trị | Dùng cho |
|-------|---------|----------|
| `--r-sm` *(mới)* | 6–7px | Tab trong seg, nhãn nhỏ |
| `--r-btn` *(mới)* | 8px | Nút, ô nhập, nút số lượng |
| `--r` | 10px | Ô món, thẻ, panel, giỏ hàng |
| `--r-lg` *(mới)* | 12–14px | Popup, thẻ lớn, thẻ in |
| `--r-full` *(mới)* | 999px | Pill, chip |

**LAY-03 — Bóng:** chỉ dùng 1 token `--shadow` (light: `0 1px 2px rgba(20,40,28,.06), 0 4px 14px rgba(20,40,28,.06)`; dark: `0 1px 2px rgba(0,0,0,.3)`). Thẻ thường dùng **viền 1px `--line`** thay cho bóng. Bóng chỉ dùng cho tab đang chọn, popup, toast và thẻ in.

## Kích thước chạm

**LAY-04 — Vùng bấm tối thiểu** (theo prototype bản v2 "nút to"):

| Phần tử | Tối thiểu |
|---------|-----------|
| Nút trên POS / giỏ hàng | cao **44px** |
| Seg, chip kênh bán, ô tìm kiếm | cao 42px |
| Nút số lượng +/− trong giỏ | 40 × 40px |
| Ô món (`.mi`) | rộng ≥ 150px (130px ở 700–900px), cao ≥ 104px, cách nhau 10px |
| Phím PIN (`.lg-pad`) | 76 × 54px, chữ 19px |
| Nút nhỏ (`.btn.sm`), nút Quản lý | cao 36px (chỉ dùng ở màn Quản lý) |

**LAY-05 — Nút nguy hiểm** (xóa đơn, hủy món): kiểu `danger` (chữ đỏ, nền trắng), **đặt xa nút chính** và luôn có bước xác nhận.

## Bố cục & điểm ngắt

**LAY-06 — Điểm ngắt** (gộp từ các media query của prototype):

| Khoảng | POS | Quản lý |
|--------|-----|---------|
| ≥ 1440px (màn lớn, TV) | Như ≥ 901px; lưới món thêm cột | Lưới 12 cột; bảng gọi số dùng hết chiều ngang |
| 901–1439px | `lưới món · [sidebar Chặt xong] · giỏ 360px` | Lưới 12 cột, KPI 3 cột/ô |
| 700–900px | Lưới món · giỏ **300px** dính trên cùng; sidebar thành hàng ngang | KPI 6 cột, khối 12 cột |
| 641–699px | 1 cột: lưới món → giỏ hàng | — |
| ≤ 640px | 1 cột | Bảng chuyển thành thẻ (`table.cardable`) |
| ≤ 520px | 1 cột, seg rộng hết hàng | KPI 1 cột; bảng gọi số 1 cột |

**LAY-07 — Kích thước khung cố định:** popup `440px` (rộng `680px`), thẻ in `300px`, thẻ đăng nhập `580px`, sidebar Chặt xong `220px` khi mở / `48px` khi thu gọn.

**LAY-11 — Nhập liệu bằng mọi cách:** máy có thể là màn cảm ứng, hoặc máy Windows chỉ có chuột và bàn phím.
- Mọi thao tác phải làm được bằng **cả chạm và chuột**. Không có thao tác chỉ làm được bằng vuốt: vuốt trái để xóa món phải kèm nút xóa; vuốt chuyển danh mục phải kèm tab bấm được.
- Bàn phím: ô tìm món, nhập tiền khách đưa, nhập SĐT, nhập PIN đều gõ được bằng bàn phím thật. `Enter` = xác nhận, `Esc` = đóng popup.
- Hiệu ứng hover chỉ áp dụng khi có chuột (TECH-13 `hoverOnlyWhenSupported`).
- Ô nhập số dùng `inputmode="numeric"` / `"tel"` để máy cảm ứng hiện bàn phím số.

**LAY-12 — Hướng màn hình:** chạy được cả ngang và dọc. POS tối ưu cho màn ngang; màn dọc dùng bố cục 1 cột (LAY-06).

## Chuyển động

**LAY-08 — Thời lượng:** phản hồi bấm `.15s`, mở/đóng ≤ `.2s`. Không có hiệu ứng nào lặp vô hạn trên POS.

**LAY-09 — Chỉ animate `transform` và `opacity`** (GPU xử lý, không tính lại bố cục).

> ⚠ **Điều chỉnh so với prototype (đã duyệt):**
> - Sidebar Chặt xong animate `width` (`transition: width .2s`) → đổi sang **không animate**, hoặc dùng `transform`.
> - Thanh tiến trình in animate `width` (`.rc-bar.printing`) → dùng `transform: scaleX()`.
> - Hiệu ứng "giấy chạy ra" của hóa đơn (`.paper`, `clip-path` 2.5s) → chỉ giữ ở màn xem hóa đơn, **không chạy khi in ngầm**.
> - `.ch-pill { transition: all }` → chỉ ghi đúng thuộc tính cần đổi (`background-color, border-color, color`).

**LAY-10 — Giảm chuyển động:** giữ quy tắc của prototype: khi `prefers-reduced-motion: reduce` thì tắt mọi `transition` và `animation`.

## Lịch sử thay đổi

| Version | Ngày | Nội dung |
|---------|------|----------|
| 0.1 | 12/12/2026 | Lấy từ prototype; điều chỉnh animation cho máy yếu |
| 0.2 | 12/12/2026 | Chủ dự án duyệt: theo đề xuất D1–D4, X1–X5; D5 đổi sang Tailwind CSS |
| 0.3 | 12/12/2026 | D6: chưa chốt thiết bị → phải tương thích mọi thiết bị phổ biến |
