# 01 · Thiết bị & Hiệu năng

> Status: **Approved** | Version: 0.3 | Cập nhật: 12/12/2026 | Mục lục: [README](README.md)

## Thiết bị hỗ trợ

Quán **chưa chốt thiết bị** (D6), nên cả 3 ứng dụng phải chạy được trên **mọi loại thiết bị phổ biến**, kể cả máy cũ, cấu hình thấp.

**PERF-01 — Ma trận tương thích:**

| Loại thiết bị | Hệ điều hành tối thiểu | Cấu hình thấp nhất phải chạy mượt | Màn hình |
|---------------|------------------------|-----------------------------------|----------|
| Tablet Android | Android 7 | RAM 2GB, CPU 4 nhân tầm thấp | 7"–13", từ 1024×600 |
| iPad | iPadOS 14.5 | iPad đời 6 (2018) | 9.7"–13" |
| Máy POS / mini PC / laptop Windows | Windows 7 trở lên | Celeron, RAM 4GB, **có thể không có cảm ứng** | 1280×720 trở lên |
| Máy POS Android liền khối (Sunmi, iMin…) | Android 7 | RAM 2GB | 8"–15.6" |
| Điện thoại Android / iPhone | Android 7 / iOS 14.5 | RAM 2GB | Từ 360px chiều ngang |
| TV / màn lớn (bảng gọi số) | Qua tablet, TV box Android hoặc máy tính | RAM 2GB | Đến 1920×1080 |

**Trình duyệt tối thiểu:**

| Trình duyệt | Phiên bản tối thiểu | Ghi chú |
|-------------|---------------------|---------|
| Chrome (Android, Windows) | 87 | Android 7 dùng được tới Chrome 119 |
| Edge | 88 | — |
| Safari (iPad, iPhone, Mac) | 14.5 | — |
| Samsung Internet | 14 | Tablet Samsung |
| Firefox | 90 | Hỗ trợ cơ bản, không ưu tiên tối ưu |
| WebView Android (máy POS liền khối) | 87 | Nếu máy POS mở app qua WebView |

**PERF-02 — Bộ máy kiểm thử:** vì chưa biết quán dùng máy nào, đội phát triển phải thử trên **cả 4 loại**:
1. Tablet Android RAM 2GB (máy yếu nhất, dùng để đo hiệu năng).
2. Máy Windows Celeron RAM 4GB, dùng chuột, không cảm ứng.
3. iPad cũ (iPadOS 14.5–15).
4. Điện thoại Android tầm thấp.

Tính năng chỉ được coi là xong khi chạy đúng trên cả 4 máy. Nếu chưa có máy thật, dùng BrowserStack hoặc dịch vụ tương đương cho Safari/iPad.

## Ngân sách hiệu năng

**PERF-03 — Tốc độ** (đo trên **máy yếu nhất**: tablet Android RAM 2GB):

| Chỉ số | Mục tiêu |
|--------|----------|
| Mở POS khi đã cài PWA | ≤ 2 giây tới lúc bấm món được |
| Mở POS lần đầu qua 4G | ≤ 5 giây |
| Chạm món → giỏ hàng cập nhật | ≤ 100 ms (INP < 200 ms) |
| Xác nhận thu tiền → về màn bán mới | ≤ 500 ms (in chạy ngầm, không chờ máy in) |
| Cuộn lưới món, danh sách | 60 fps |

**PERF-04 — Dung lượng tải** (đã nén gzip):

| Gói | Tối đa |
|-----|--------|
| JS ban đầu — POS | 180 KB |
| JS ban đầu — Màn hình khách | 120 KB |
| JS ban đầu — Quản lý | 250 KB (màn phụ tải sau) |
| CSS mỗi ứng dụng | 30 KB |
| Font (toàn bộ, tải 1 lần rồi cache) | 120 KB |

CI chặn merge nếu vượt ngân sách (dùng `size-limit`).

**PERF-05 — Chạy cả ngày:** sau 1 ca (≥ 500 đơn), bộ nhớ tab POS ≤ 200 MB và không tăng dần.

## Nghiệm thu

**PERF-06 — Checklist trước khi coi một màn là xong:**

- [ ] Chạy đúng trên cả 4 máy của PERF-02; đạt PERF-03 trên máy yếu nhất.
- [ ] Dùng được bằng cả cảm ứng và chuột/bàn phím (LAY-11).
- [ ] Lighthouse giả lập CPU chậm 4×: Performance ≥ 90 (POS, màn khách).
- [ ] Bundle đạt PERF-04 (CI xanh).
- [ ] Thử 500 đơn liên tục: bộ nhớ đạt PERF-05.
- [ ] Đạt tương phản ở cả Light và Dark ([03-colors.md](03-colors.md)).
- [ ] Đã thử với `prefers-reduced-motion` bật.

## Lịch sử thay đổi

| Version | Ngày | Nội dung |
|---------|------|----------|
| 0.1 | 12/12/2026 | Bản nháp đầu |
| 0.2 | 12/12/2026 | Chủ dự án duyệt: theo đề xuất D1–D4, X1–X5; D5 đổi sang Tailwind CSS |
| 0.3 | 12/12/2026 | D6: chưa chốt thiết bị → phải tương thích mọi thiết bị phổ biến |
