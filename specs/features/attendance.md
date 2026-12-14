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

## Nghỉ phép / Vắng mặt (Leave)

Ghi nhận NV nghỉ ngày nào, loại nghỉ gì, lý do — để bảng lương phân biệt rõ: đi làm / nghỉ phép / nghỉ không phép / ốm.

### Ai

Quyền `staff.clock` (QL, Chủ). Không tự ghi nghỉ cho mình (giống rule chấm công).

### Loại nghỉ

| Mã | Nhãn | Tính công (nếu `paid_leave` bật) |
|----|-------|----------------------------------|
| `P` | Nghỉ phép | ✓ Có |
| `KP` | Nghỉ không phép | ✗ Không (luôn luôn) |
| `O` | Nghỉ ốm | ✓ Có |

Mặc định: `paid_leave = false` → P, KP, O đều **không tính công**. Chủ bật "Nghỉ phép/ốm vẫn tính công" ở Cài đặt nếu quán có chính sách trả lương nghỉ phép.

### Luồng

1. QL / Chủ → Chấm công hôm nay → bấm **"Nghỉ"** bên cạnh nút Vào ca.
2. Chọn loại nghỉ (P / KP / O), bắt buộc ghi lý do (VD: "Về quê", "Sốt", "Nghỉ không báo trước").
3. Có thể ghi nghỉ cho **hôm nay hoặc hôm qua** (giống rule sửa giờ).
4. Một NV đã có lượt vào ca trong ngày → không được ghi nghỉ ngày đó (và ngược lại: đã ghi nghỉ → không được chấm công).
5. Hủy ghi nghỉ: QL/Chủ bấm "Hủy nghỉ" nếu NV đến trễ nhưng vẫn làm.

### Hiển thị bảng lương

| Trường hợp | Ô hiển thị |
|-----------|-----------|
| Có chấm công | `4h` (giờ làm) |
| Nghỉ phép | `P` (nền xanh nhạt) |
| Nghỉ không phép | `KP` (nền đỏ nhạt) |
| Nghỉ ốm | `Ô` (nền vàng nhạt) |
| Không có gì | ô trống |

Hover/bấm vào ô nghỉ → tooltip hiện lý do.

### Ảnh hưởng lương

```
wage_type = hourly:
  Nghỉ = 0 giờ → không ảnh hưởng (tính theo giờ thực tế)

wage_type = daily:
  paid_leave = true:  Lương = (Ngày đi làm + Ngày nghỉ P + Ngày nghỉ O) × wage_rate
  paid_leave = false: Lương = Ngày đi làm × wage_rate

wage_type = monthly:
  Lương cố định, không ảnh hưởng
```

## Bảng giờ công

- Chủ / QL xem theo tháng: mỗi NV × mỗi ngày = tổng số giờ.
- Cột tổng: số ngày công, tổng giờ trong tháng.
- Xuất CSV (có BOM, mở Excel không lỗi tiếng Việt).

## Cài đặt lương nhân viên

Mỗi nhân viên có cấu hình lương tại **Cài đặt › Nhân viên**:

| Field | Type | Mô tả |
|-------|------|-------|
| wage_type | enum | `hourly` = theo giờ, `daily` = theo ngày, `monthly` = lương cố định/tháng |
| wage_rate | integer | Đơn giá (₫): VD 25.000/giờ, 200.000/ngày, 6.000.000/tháng |

- Mặc định: `wage_type = daily`, `wage_rate = 0` (chưa cài).
- Chỉ Chủ sửa đơn giá lương. Ghi nhật ký khi thay đổi.

## Bảng lương tháng (Payroll)

Tính lương từ chấm công, hiện trong tab **Chấm công** → phần "Bảng lương tháng":

### Công thức:

```
wage_type = hourly:
  Lương = Tổng giờ làm trong tháng × wage_rate
  (giờ = tổng (out_at - in_at) của mọi lượt, làm tròn 0.5h)

wage_type = daily:
  Lương = Số ngày có chấm công × wage_rate
  (1 ngày = có ít nhất 1 lượt vào/ra)

wage_type = monthly:
  Lương = wage_rate (cố định, không phụ thuộc giờ công)
```

### Hiển thị:

Bảng mỗi dòng = 1 nhân viên:

| Cột | Nội dung |
|-----|----------|
| Nhân viên | Tên |
| Loại lương | Giờ / Ngày / Tháng |
| Đơn giá | wage_rate (format tiền) |
| Ngày công | Số ngày có chấm công |
| Tổng giờ | Tổng giờ làm (format X giờ Y phút) |
| Lương tháng | Số tiền tính theo công thức |

- Dòng tổng cuối bảng: **Tổng lương tháng = Σ lương tất cả NV**
- NV chưa cài đơn giá (wage_rate = 0): hiện "Chưa cài" ở cột Lương, không tính vào tổng
- Nút "Ghi vào sổ sách" → tạo dòng sổ chi nhóm `luong` với tổng lương tháng (xem bookkeeping.md)
- Nút "Xuất CSV"

### Ghi sổ sách tự động:

Khi bấm "Ghi vào sổ sách":
- Tạo 1 dòng sổ chi, nhóm `luong`, quỹ do Chủ chọn (tiền mặt / ngân hàng)
- Diễn giải: "Lương tháng MM/YYYY — N nhân viên"
- Trường `per` = tháng của lương (tháng đang xem)
- Nếu tháng đã ghi lương → hiện "Đã ghi lương tháng này" (không ghi trùng)
- Ghi nhật ký kiểm soát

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

## Dữ liệu — Leave (Nghỉ phép)

| Field | Type | Mô tả |
|-------|------|-------|
| id | UUIDv7 | PK |
| staff_id | FK → Staff | Nhân viên nghỉ |
| day | date | Ngày nghỉ |
| type | enum | `P` (phép), `KP` (không phép), `O` (ốm) |
| reason | string | Lý do (bắt buộc) |
| recorded_by | FK → Staff | Người ghi |
| cancelled | bool | Đã hủy, default false |

## Nhật ký

- Loại `attendance.edit`: ai sửa, cho ai, giờ cũ → mới, lý do.
- Loại `attendance.leave`: ai ghi, cho ai, ngày nào, loại nghỉ, lý do.

## Dữ liệu — Store (bổ sung nghỉ phép)

| Field | Type | Mô tả |
|-------|------|-------|
| paid_leave | bool | Nghỉ phép/ốm vẫn tính công, default `false` |

## Dữ liệu — Staff (bổ sung lương)

| Field | Type | Mô tả |
|-------|------|-------|
| wage_type | text | `hourly` / `daily` / `monthly`, default `daily` |
| wage_rate | integer | Đơn giá lương (₫), default 0 |

## API

| Mã | API | Quyền | Mục đích |
|----|-----|-------|----------|
| EP-65 | `GET /attendance?month=` | staff.clock | Bảng giờ công tháng / lượt hôm nay |
| EP-66 | `POST /attendance/clock` ✱ | staff.clock | Vào ca / Ra ca cho 1 NV |
| EP-67 | `PATCH /attendance/:id` | staff.clock | Sửa giờ (hôm nay / hôm qua, có lý do) |
| EP-68 | `GET /attendance/payroll?month=` | owner | Bảng lương tháng (tính từ chấm công + nghỉ phép) |
| EP-69 | `POST /attendance/payroll/book` | owner | Ghi lương vào sổ sách |
| EP-70 | `POST /attendance/leave` | staff.clock | Ghi nghỉ cho NV (staff_id, day, type, reason) |
| EP-71 | `DELETE /attendance/leave/:id` | staff.clock | Hủy ghi nghỉ |

## Lịch sử thay đổi

| Version | Ngày | Nội dung |
|---------|------|----------|
| 0.1 | 12/12/2026 | Bản nháp đầu theo yêu cầu "làm bản đơn giản" |
| 1.0 | 12/12/2026 | Chủ dự án duyệt |
| 1.1 | 14/12/2026 | Thêm: cài đặt lương NV (wage_type/rate), bảng lương tháng, ghi sổ sách tự động |
| 1.2 | 14/12/2026 | Thêm: nghỉ phép/vắng mặt (P/KP/O), ảnh hưởng lương, cài đặt paid_leave |
