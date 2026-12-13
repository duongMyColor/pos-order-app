# 03 · Màu sắc

> Status: **Approved** | Version: 0.2 | Cập nhật: 12/12/2026 | Mục lục: [README](README.md)
> Nguồn: `:root` trong prototype. Tên token giữ nguyên.

## Bảng màu

**CLR-01 — Token màu** (khai báo trong `tokens.css`, Tailwind dùng qua class `bg-*`, `text-*`, `border-*` — xem [TECH-13](02-tech-stack.md)):

| Token | Light | Dark | Dùng cho |
|-------|-------|------|----------|
| `--bg` | `#F3F6F2` | `#0E1410` | Nền ứng dụng |
| `--surface` | `#FFFFFF` | `#161E19` | Thẻ, ô món, giỏ hàng, popup, appbar |
| `--surface-2` | `#E9EFE8` | `#1E2822` | Nền tab/seg, nút số lượng, hàng tổng |
| `--line` | `#D5DDD4` | `#2B372F` | Viền, đường kẻ |
| `--fg` | `#16201A` | `#E5ECE6` | Chữ chính |
| `--muted` | `#5A6A5F` | `#93A398` | Chữ phụ, nhãn, chú thích |
| `--accent` | `#1D7349` | `#43BC7E` | **Màu thương hiệu**: nút chính, giá món, tab chọn, logo |
| `--accent-fg` | `#FFFFFF` | `#06140C` | Chữ trên nền accent |
| `--accent-soft` | `#DCEEE3` | `#17352A` | Nền nhạt accent: đơn vị đang chọn, sẵn sàng |
| `--warn` | `#9A6212` | `#E6A84E` | Sắp hết, chờ duyệt, đang làm |
| `--warn-soft` | `#FBEED6` | `#3A2C13` | Nền cảnh báo vàng |
| `--danger` | `#B83B26` | `#EF7D66` | Hết, lỗi, lệch lớn, hủy |
| `--danger-soft` | `#F8DFD9` | `#3E1F19` | Nền cảnh báo đỏ |
| `--info` | `#24609E` | `#73AAE6` | Mới, thông tin, giải thích |
| `--info-soft` | `#DDE9F6` | `#172B42` | Nền thông tin |
| `--paper` / `--paper-fg` / `--paper-muted` | `#FFFFFF` / `#1B1B1B` / `#6B6B6B` | giữ nguyên | Xem trước hóa đơn in (luôn nền trắng) |
| `--overlay` *(mới)* | `rgba(10,18,13,.5)` | giữ nguyên | Nền mờ sau popup (prototype `.overlay`) |

**CLR-02 — Màu thương hiệu xanh lá cũng là màu "thành công":** `--accent` vừa dùng cho nút chính vừa dùng cho trạng thái OK / sẵn sàng / khớp. Không thêm token "success" riêng.

## Màu trạng thái

**CLR-03 — Ánh xạ trạng thái → màu** (thống nhất với các spec nghiệp vụ):

| Mức | Token | Dùng cho |
|-----|-------|----------|
| OK / Xanh | `--accent` + `--accent-soft` | Két khớp, kho khớp, chặt xong, sẵn sàng lấy, hao hụt < 5% |
| Cần xem / Vàng | `--warn` + `--warn-soft` | Sắp hết, lệch két ≤ mức chấp nhận (mặc định 20.000₫), chờ duyệt, đang làm, hao hụt 5–10% |
| Có vấn đề / Đỏ | `--danger` + `--danger-soft` | Hết món, lệch két > mức chấp nhận, lỗi in, hao hụt > 10%, gian lận |
| Thông tin / Xanh dương | `--info` + `--info-soft` | Đơn mới, cần làm, giải thích "Vì sao?" |
| Trung tính | `--muted` + `--surface-2` | Đã phục vụ, quá giờ, không áp dụng |

Trạng thái phiếu/đơn (prototype `.pill`): `new` = info · `cooking` = warn · `ready` = accent · `served` = trung tính · `danger` = danger · `low` = warn.

## Quy tắc

**CLR-04 — Tương phản:** chữ trên nền đạt **≥ 4.5:1** (WCAG AA) ở cả Light và Dark. Quầy thường sáng chói và NV nhìn nghiêng.

**CLR-05 — Không truyền tin chỉ bằng màu:** luôn kèm chữ hoặc ký hiệu, ví dụ "HẾT", "Còn 2 kg", "Lệch 35.000₫", "✓".

**CLR-06 — Chế độ Sáng/Tối** (D4, đã duyệt):
- Đặt bằng `<html data-theme="light|dark">`, như prototype.
- Mặc định **Light**. Cài đặt có 3 lựa chọn: Sáng / Tối / Theo máy. "Theo máy" dùng `prefers-color-scheme`.
- Đổi theme chỉ đổi giá trị biến, không đổi component. Tailwind ánh xạ token sang class theo [TECH-13](02-tech-stack.md); component không cần viết `dark:`.

## Lịch sử thay đổi

| Version | Ngày | Nội dung |
|---------|------|----------|
| 0.1 | 12/12/2026 | Lấy từ prototype; thêm `--overlay` |
| 0.2 | 12/12/2026 | Chủ dự án duyệt: theo đề xuất D1–D4, X1–X5; D5 đổi sang Tailwind CSS |
