# Trang Tài liệu (trong app Quản lý)

> Status: Draft | Version: 0.1 | Cập nhật: 13/12/2026 | Priority: P2
> Liên quan: [ui/management-panel.md](management-panel.md), [procedures/](../procedures/), [features/bookkeeping.md](../features/bookkeeping.md), [features/fraud-detection.md](../features/fraud-detection.md). Giao diện: [design-system/13-components-management.md](../design-system/13-components-management.md) CMP-M-19, CMP-M-25.

## Mục đích

Hướng dẫn dùng phần mềm ngay trong app, viết cho người không rành máy tính và không học kế toán. Nội dung tĩnh, **lấy nguyên văn từ prototype "Quán Quay POS"** (các tab nhóm "Tài liệu"), chỉ sửa những chỗ khác với hệ thống thật (bảng dưới).

## Truy cập

- Nằm ở thanh tab trên cùng của `/manage`, nhóm **TÀI LIỆU**, sau khi đăng nhập (Chủ / QL).
- **Hiểu Sổ sách** và **Gian lận**: chỉ Chủ. Vai trò khác không render tab này (CMP-M-21).

## Các trang

| Trang | Nội dung |
|-------|----------|
| **Bắt đầu** | 3 bước bắt đầu · sơ đồ hệ thống 3 tầng (Tại quầy / Máy tự ghi / Người kiểm tra) · lộ trình đọc theo vai trò · 2 ví dụ đi hết một vòng |
| **Hướng dẫn** | Bản đồ Quản lý: vai trò ai làm gì · 4 mục (Tổng quan, Tiền & Két, Kho, Cài đặt) có nút mở đúng mục · Kho: từng tab, từng cột · Một ngày làm việc · Bảng thuật ngữ |
| **Quy trình** | Chọn vai trò (NV order / Quản lý / Chủ / NV quay…) → giới hạn quyền · các bước theo giai đoạn (đầu ca, bán hàng, cuối ca…) · tình huống thường gặp · việc không được làm · checklist cuối ca (tick được, không lưu) |
| **Hiểu Sổ sách** | 13 phần giải thích mục Sổ sách: 14 từ cần biết, tiền chảy đi đâu, từng tab, lịch việc của chủ, khi số không khớp, chỗ hay nhầm |
| **Gian lận** | 24 tình huống gian lận cho chủ: cách gian lận, dấu hiệu trên phần mềm (ảnh minh họa màn hình với dữ liệu mẫu), cách kiểm tra từng bước; "5 việc chặn phần lớn gian lận" |

Đầu mỗi trang Tài liệu (trừ Bắt đầu) có dải "Mới dùng, chưa biết đọc từ đâu? [Xem trang Bắt đầu]".

## Hành vi

- Nút trong tài liệu mở trang/mục tương ứng: tab trang (Quản lý, Sổ sách, Tài liệu khác), mục Quản lý (Tổng quan, Tiền & Két, Kho, Cài đặt), hoặc cuộn tới phần trong trang (mục lục).
- Nút trỏ tới thứ app Quản lý không có (tab POS, Màn hình Khách) → chỉ hiện chữ hướng dẫn, không làm gì.
- Ô tick trong Quy trình chỉ để đánh dấu khi đọc, không lưu.
- Tài liệu tải lười (TECH-11): mở trang nào mới tải nội dung trang đó.

## Chỗ sửa so với prototype

| Prototype | Hệ thống thật |
|-----------|---------------|
| PIN 4 số, PIN mẫu (Chủ 8888 …) | PIN 5 số; bỏ dòng PIN mẫu |
| "Đăng nhập tài khoản …, thử trên bản demo, dữ liệu demo" | Bỏ các câu nói về bản demo / dữ liệu mẫu |
| Nhắc tới tab "POS bán hàng", "Màn hình Khách" trên cùng thanh tab | Giữ chữ, hiểu là máy POS và màn hình khách riêng |

Ngoài các chỗ trên, nếu tài liệu mâu thuẫn với spec nghiệp vụ thì **spec nghiệp vụ đúng**; ghi nhận để sửa tài liệu sau.
