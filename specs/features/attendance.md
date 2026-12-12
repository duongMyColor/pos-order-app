# Chấm công (bản đơn giản)

> Status: **Approved** | Priority: P2 | Depends on: auth-permissions.md

## Mục đích

Ghi giờ vào / ra ca của nhân viên để chủ tính lương. Chủ yếu cho **NV chặt** (không đăng nhập POS, QL chấm công hộ — [auth-permissions.md](auth-permissions.md) vai trò 5), nhưng dùng được cho mọi NV.

## Ai

- Quyền `staff.clock` (mặc định: QL ✓, Chủ ✓, NV ✗).
- Người có quyền chấm công **cho người khác**. Không ai tự chấm cho chính mình (tránh khai khống giờ).

## Luồng

1. Quản lý → tab **Nhân viên** → mục **Chấm công hôm nay**: danh sách NV đang làm (`active`, chưa khóa).
2. Mỗi NV có 1 nút:
   - Chưa vào ca → **"Vào ca"** → ghi giờ vào = bây giờ.
   - Đang trong ca → **"Ra ca"** → ghi giờ ra = bây giờ.
3. Quên bấm: QL sửa giờ vào/ra của **hôm nay hoặc hôm qua**, bắt buộc ghi lý do. Mọi lần sửa ghi nhật ký kiểm soát (giờ cũ → giờ mới).
4. Một NV có thể có nhiều lượt vào/ra trong ngày (VD: làm ca sáng + ca tối).
5. Lượt chưa "Ra ca" khi qua 0h → hiện cảnh báo vàng "Quên ra ca" ở Tổng quan; QL sửa giờ ra.

## Bảng giờ công

- Chủ / QL xem theo tháng: mỗi NV × mỗi ngày = tổng số giờ.
- Cột tổng: số ngày công, tổng giờ trong tháng.
- Xuất CSV (có BOM, mở Excel không lỗi tiếng Việt).
- **Không tính lương trong bản này** — chủ tự tính từ bảng giờ công.

## Dữ liệu — Attendance (Lượt chấm công)

| Field | Type | Mô tả |
|-------|------|-------|
| id | UUIDv7 | PK |
| staff_id | FK → Staff | Nhân viên |
| day | date | Ngày kinh doanh của giờ vào |
| in_at | timestamp | Giờ vào |
| out_at | timestamp? | Giờ ra |
| clocked_by | FK → Staff | Người bấm |
| edited | bool | Đã sửa giờ |
| note | string? | Lý do sửa |

## Nhật ký

- Loại `attendance.edit`: ai sửa, cho ai, giờ cũ → mới, lý do.

## API

| Mã | API | Quyền | Mục đích |
|----|-----|-------|----------|
| EP-65 | `GET /attendance?month=` | staff.clock | Bảng giờ công tháng / lượt hôm nay |
| EP-66 | `POST /attendance/clock` ✱ | staff.clock | Vào ca / Ra ca cho 1 NV |
| EP-67 | `PATCH /attendance/:id` | staff.clock | Sửa giờ (hôm nay / hôm qua, có lý do) |

## Lịch sử thay đổi

| Version | Ngày | Nội dung |
|---------|------|----------|
| 0.1 | 12/12/2026 | Bản nháp đầu theo yêu cầu "làm bản đơn giản" |
| 1.0 | 12/12/2026 | Chủ dự án duyệt |
