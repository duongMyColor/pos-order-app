# Data Model — Entities

> Status: Draft | Priority: P0 | Depends on: DESIGN.md

## Quy ước kiểu dữ liệu

Đã duyệt 12/12/2026 theo [backend/10-database-d1.md](../backend/10-database-d1.md) (DB-02). **Không dùng số thực** cho tiền, kho, điểm.

| Kiểu trong file này | Lưu trên D1 | Ghi chú |
|---------------------|-------------|---------|
| `UUIDv7` / `string` (PK) | `TEXT` | UUIDv7 do client hoặc server tạo |
| `int` (tiền) | `INTEGER` | Đồng |
| `int` (khối lượng) | `INTEGER` | **Gram** (3,5 kg = 3500), hiển thị đổi ra kg/lạng |
| `int` (phần trăm) | `INTEGER` | **Phần nghìn** (4,5% = 45) |
| `int` (nguyên liệu) | `INTEGER` | Phần nghìn của đơn vị (`unit`) |
| `timestamp` | `INTEGER` | Unix ms UTC; ngày kinh doanh tính theo giờ VN |
| `date` | `TEXT` | `YYYY-MM-DD` |
| `bool` | `INTEGER` | 0/1 |
| `enum` | `TEXT` + `CHECK` | — |
| `JSON` | `TEXT` | — |

Mọi bảng nghiệp vụ có thêm `store_id`, `created_at`, `updated_at` ([DB-03](../backend/10-database-d1.md)).

## 1. Cửa hàng & Cơ sở

### Store (Chi nhánh)
| Field | Type | Mô tả |
|-------|------|-------|
| id | UUIDv7 | PK |
| name | string | Tên quán |
| address | string | Địa chỉ |
| phone | string | SĐT |
| tax_rate | int | Thuế ước tính, phần nghìn (mặc định 45 = 4,5%) |
| wifi_note | string | Thông tin WiFi hiện cho khách |

### Area (Khu vực bàn)
| Field | Type | Mô tả |
|-------|------|-------|
| id | UUIDv7 | PK |
| name | string | "Trong nhà", "Ngoài trời" |

### Table (Bàn)
| Field | Type | Mô tả |
|-------|------|-------|
| id | string | PK, VD: "B1", "N3" |
| area_id | FK → Area | Khu vực |
| name | string | Tên hiển thị |
| seats | int | Số ghế |

## 2. Nhân sự & Phân quyền

### Staff (Nhân viên)
| Field | Type | Mô tả |
|-------|------|-------|
| id | UUIDv7 | PK |
| name | string | Tên |
| role_id | FK → Role | Vai trò |
| pin_hash | string | PIN 5 số (hashed) |
| phone | string | SĐT (chặn tích điểm vào SĐT NV) |
| shift | string | "Sáng", "Chiều", "Cả ngày" |
| active | bool | Đang làm việc |
| locked | bool | Bị khóa tài khoản |

### Role (Vai trò)
| Field | Type | Mô tả |
|-------|------|-------|
| id | string | PK: "owner", "manager", "staff", "roaster", "chopper" |
| name | string | "Chủ cửa hàng", "Quản lý", "NV order", "NV quay", "NV chặt" |
| base | enum | owner / manager / staff |
| login | bool | Có đăng nhập POS không |
| permissions | JSON | Ma trận quyền chi tiết |

**5 vai trò mặc định:**
1. **Chủ (owner):** Toàn quyền — lãi lỗ, giá vốn, menu, giá, phân quyền, tài khoản, gian lận
2. **Quản lý (manager):** Điều hành ca — duyệt yêu cầu, chốt kho, chốt ca, nhập kho, kho thịt sống
3. **NV order (staff):** Bán hàng — POS, thu tiền, tích điểm, ghi chi nhỏ, đếm két
4. **NV quay (roaster):** Chỉ nhập lò — Kho > Nhập lò
5. **NV chặt (chopper):** Chỉ chấm công — không đăng nhập POS

### Permission Matrix
| Quyền | Chủ | QL | NV order |
|-------|-----|-----|----------|
| Sửa giá menu | ✅ | ❌ | ❌ |
| Bật/tắt món hết hàng | ✅ | ✅ | ✅ |
| Hủy món chưa gửi bếp | ✅ | ✅ | ✅ (3 lần/ngày) |
| Hủy món đã gửi bếp | ✅ | Duyệt PIN | Cần PIN QL |
| Hủy hóa đơn đã thu | ✅ | Duyệt PIN | Cần PIN QL |
| Hủy đơn đặt trước | ✅ | Duyệt PIN | Cần PIN QL |
| In lại hóa đơn | ✅ | ✅ | Cần PIN QL |
| Ghi chi từ két | ✅ | ≤ 2M/lần | ≤ 200k/lần, 400k/ngày |
| Nhập lò | ✅ | ✅ | ❌ (mặc định) |
| Chốt kho | ✅ | ✅ | ❌ |
| Sửa phiếu kho | ✅ | Phiếu mình, 30 phút | ❌ |
| Xem lãi lỗ | ✅ | ❌ | ❌ |
| Xem tab Gian lận | ✅ | ❌ | ❌ |
| Tạo khuyến mãi | ✅ | ❌ | ❌ |
| Đặt lại PIN | ✅ | ❌ | ❌ |
| Khóa tài khoản | ✅ | ❌ | ❌ |
| Chấm công | ✅ | ✅ | ❌ |
| Tích điểm SĐT NV | Chặn + ghi log | Chặn + ghi log | Chặn + ghi log |

## 3. Menu & Giá

### Category (Danh mục)
| Field | Type | Mô tả |
|-------|------|-------|
| id | string | PK: "quay", "com", "phu", "uong" |
| name | string | "Quay nướng", "Cơm/Bún", "Món phụ", "Đồ uống" |
| sort | int | Thứ tự hiển thị |

### Station (Trạm bếp)
| Field | Type | Mô tả |
|-------|------|-------|
| id | string | PK: "chat", "nau" |
| name | string | "Chặt/Đóng gói", "Nấu cơm/bún" |

### MenuItem (Món)
| Field | Type | Mô tả |
|-------|------|-------|
| id | string | PK |
| category_id | FK → Category | Danh mục |
| station_id | FK → Station | Trạm bếp |
| name | string | Tên món |
| stock_id | string? | FK → FinishedProduct (nếu trừ kho thịt) |
| available | bool | Đang bán |
| image | string? | Ảnh món |

### MenuItemUnit (Đơn vị bán)
| Field | Type | Mô tả |
|-------|------|-------|
| id | UUIDv7 | PK |
| item_id | FK → MenuItem | Món |
| name | string | "1 con", "Nửa con", "1/4 con", "1 lạng", "1 ký", "phần" |
| price | int | Giá (VNĐ) |
| conversion | int | Quy đổi ra gram (VD: nửa con = 1100) |

**Ví dụ menu:**

| Món | Đơn vị | Giá | Quy đổi kho |
|-----|--------|-----|-------------|
| Vịt quay | 1 con | 650.000₫ | 2.2 kg |
| Vịt quay | Nửa con | 330.000₫ | 1.1 kg |
| Vịt quay | 1/4 con | 170.000₫ | 0.55 kg |
| Vịt quay | 1 lạng | 65.000₫ | 0.1 kg |
| Gà quay | 1 con | 350.000₫ | 1.4 kg |
| Heo quay | 1 lạng | 40.000₫ | 0.1 kg |
| Sườn quay | 1 lạng | 32.000₫ | 0.1 kg |
| Cơm vịt | Phần | 55.000₫ | 0.15 kg (vịt) |
| Cơm gà | Phần | 50.000₫ | 0.15 kg (gà) |

### OptionGroup (Nhóm tùy chọn)
| Field | Type | Mô tả |
|-------|------|-------|
| id | string | PK |
| name | string | "Nước chấm", "Thêm topping" |
| multi | bool | Chọn nhiều hay 1 |

### Option (Tùy chọn)
| Field | Type | Mô tả |
|-------|------|-------|
| id | string | PK |
| group_id | FK → OptionGroup | Nhóm |
| name | string | "Nước mắm gừng", "Rau sống thêm" |
| extra_price | int | Giá cộng thêm |

### ChannelPrice (Giá riêng theo kênh)
| Field | Type | Mô tả |
|-------|------|-------|
| unit_id | FK → MenuItemUnit | Đơn vị bán |
| source | string | "GrabFood", "ShopeeFood" |
| price | int | Giá riêng |

## 4. Kho thành phẩm

### FinishedProduct (Thành phẩm)
| Field | Type | Mô tả |
|-------|------|-------|
| id | string | PK: "vitquay", "gaquay", "heoquay", "suon" |
| name | string | "Vịt quay", "Gà quay", "Heo quay", "Sườn quay" |
| unit | string | "kg" |
| qty | int | Tồn kho hiện tại (gram) |
| low | int | Ngưỡng cảnh báo sắp hết (gram) |
| cost | int | Giá vốn/kg |
| per_con | int? | Gram trung bình 1 con (VD: vịt = 2200) |
| sold | int | Đã bán hôm nay (gram) |
| discard | int | Đã bỏ hôm nay (gram) |
| meal | int | NV ăn hôm nay (gram) |
| shrink | int | Hao hụt (cân thực - máy tính), gram |
| keep | bool | Giữ sang ngày mai |
| off | bool | Đã tắt bán (hết món) |

### StockMove (Biến động kho)
| Field | Type | Mô tả |
|-------|------|-------|
| id | UUIDv7 | PK |
| product_id | FK → FinishedProduct | Mặt hàng |
| type | enum | in (nhập lò), out (bỏ/hỏng), meal (NV ăn), count (chốt kho) |
| qty | int | Số lượng (gram) |
| con | int? | Số con (khi nhập lò loại gia cầm) |
| reason | string | Ghi chú |
| staff_id | FK → Staff | Người thực hiện |
| approved_by | string? | Người duyệt (nếu cần) |
| void | bool | Đã hủy phiếu |
| void_reason | string? | Lý do hủy |
| created_at | timestamp | Thời gian |

### StockCount (Chốt kho)
| Field | Type | Mô tả |
|-------|------|-------|
| id | UUIDv7 | PK |
| product_id | FK → FinishedProduct | Mặt hàng |
| pos_qty | int | Tồn theo máy (gram) |
| actual_qty | int | Cân thực (gram) |
| variance | int | Chênh lệch (pos - actual), gram |
| variance_pct | int | Hao hụt, phần nghìn (25 = 2,5%) |
| discard_qty | int | Phần bỏ đi (gram) |
| keep_qty | int | Giữ sang mai (gram) |
| note | string? | Ghi chú (bắt buộc nếu > 5%) |
| closed_by | string | Người cân |
| confirmed_by | string | Người xác nhận |
| closed_at | timestamp | Thời gian chốt |

## 5. Thịt sống

### RawMeat (Loại thịt sống)
| Field | Type | Mô tả |
|-------|------|-------|
| id | string | PK: "vitquay", "gaquay" |
| name | string | "Vịt sống", "Gà sống" |
| per_con | int | Gram trung bình 1 con |

### RawBuy (Phiếu mua thịt sống)
| Field | Type | Mô tả |
|-------|------|-------|
| id | UUIDv7 | PK |
| raw_id | FK → RawMeat | Loại |
| con | int | Số con |
| amount | int | Số tiền |
| supplier | string | Nhà cung cấp |
| payment | enum | debt (ghi nợ) / cash / bank |
| paid | bool | Đã trả chưa |
| photo | string | Ảnh phiếu giao (bắt buộc) |
| staff_id | FK → Staff | Người ghi |
| flag | JSON? | Lệch với hóa đơn trại |
| created_at | timestamp | Ngày mua |

### RawHistory (Đối chiếu thịt sống theo ngày)
| Field | Type | Mô tả |
|-------|------|-------|
| day | string | Ngày |
| raw_id | FK → RawMeat | Loại |
| bought | int | Mua vào (con) |
| used | int | Vào lò (con) |
| loss | int | Chết/hỏng (con) |
| expected | int | Phải còn = bought - used - loss |
| counted | int? | Đếm tủ thực tế |

## 6. Nguyên liệu

### Ingredient (Nguyên liệu)
| Field | Type | Mô tả |
|-------|------|-------|
| id | string | PK |
| name | string | "Gạo", "Rau sống", "Nước mắm", "Bia lon" |
| unit | string | "kg", "lít", "lon" |
| stock | int | Tồn hiện tại, phần nghìn của `unit` (1,5 kg = 1500) |
| low | int | Ngưỡng tối thiểu, phần nghìn của `unit` |
| cost | int | Giá vốn/đơn vị |
| off | bool | Đã tắt |

### IngredientUsage (Định mức)
| Field | Type | Mô tả |
|-------|------|-------|
| item_id | FK → MenuItem | Món |
| ingredient_id | FK → Ingredient | Nguyên liệu |
| amount | int | Lượng dùng mỗi phần, phần nghìn của `unit` (0,15 kg = 150) |

**Ví dụ định mức:**
- Cơm vịt: 0.15 kg gạo, 0.03 kg rau sống
- Trà đá: 0.005 kg cà phê (pha sẵn)

### IngredientPurchase (Phiếu nhập nguyên liệu)
| Field | Type | Mô tả |
|-------|------|-------|
| id | UUIDv7 | PK |
| ingredient_id | FK → Ingredient | Nguyên liệu |
| qty | int | Số lượng, phần nghìn của `unit` |
| unit_price | int | Đơn giá |
| total | int | Thành tiền |
| supplier | string | Nơi mua |
| payment | enum | cash / bank / debt |
| paid | bool | Đã trả |
| photo | string? | Ảnh hóa đơn |
| staff_id | FK → Staff | Người nhập |
| void | bool | Đã hủy |
| void_reason | string? | Lý do hủy |
| created_at | timestamp | Thời gian |

## 7. Khách hàng & Tích điểm

### Customer (Khách hàng)
| Field | Type | Mô tả |
|-------|------|-------|
| id | UUIDv7 | PK |
| phone | string | SĐT (unique, dùng tra cứu tại quầy) |
| name | string? | Tên (thu sau qua Zalo) |
| birthday | date? | Ngày sinh |
| zalo_oa_id | string? | ID follower Zalo OA |
| total_points | int | Tổng điểm đã tích |
| used_points | int | Tổng điểm đã đổi |
| visits | int | Số lần mua |
| last_visit | timestamp | Lần mua cuối |
| created_at | timestamp | Ngày tạo |

**available_points** = total_points - used_points

### PointLog (Lịch sử điểm)
| Field | Type | Mô tả |
|-------|------|-------|
| id | UUIDv7 | PK |
| customer_id | FK → Customer | Khách |
| order_id | FK → Order? | Đơn liên quan |
| type | enum | earn / redeem / expire / bonus |
| points | int | Số điểm (+/-) |
| balance_after | int | Điểm sau giao dịch |
| created_at | timestamp | Thời gian |

### MilestoneReward (Mốc thưởng)
| Lần mua | Thưởng |
|---------|--------|
| 5 | Giảm 10% đơn |
| 10 | Giảm 15% đơn |
| 20 | Tặng 1 phần cơm |

## 8. Đơn hàng

### Order (Đơn)
| Field | Type | Mô tả |
|-------|------|-------|
| id | UUIDv7 | PK |
| code | string | Mã đơn tự tăng |
| type | enum | quick / table / preorder / delivery |
| channel | enum | counter / dine_in / table / preorder / delivery |
| source | string? | "GrabFood", "ShopeeFood", "Điện thoại" |
| table_id | FK → Table? | Bàn (khi mở bàn) |
| customer_id | FK → Customer? | Khách tích điểm |
| customer_name | string? | Tên khách (giao hàng/đặt trước) |
| phone | string? | SĐT |
| address | string? | Địa chỉ giao |
| app_code | string? | Mã đơn trên app (bắt buộc nếu Grab/Shopee) |
| pickup_at | timestamp? | Giờ hẹn lấy |
| deposit | int? | Tiền cọc |
| deposit_method | enum? | cash / qr |
| is_dine_in | bool | Ăn tại chỗ |
| queue_no | int? | Số thứ tự |
| status | enum | new / paid / ready / completed / void |
| discount | int? | Tổng giảm giá |
| discount_type | string? | Loại giảm (promo/points/milestone) |
| method | enum | cash / qr / mix / cod / app |
| mix | JSON? | {cash: int, qr: int} nếu thanh toán mix |
| cod_due | bool | Người giao chưa nộp tiền |
| staff_id | FK → Staff | Người bán |
| created_at | timestamp | Thời gian tạo |
| closed_at | timestamp? | Thời gian hoàn tất |

### OrderItem (Chi tiết đơn)
| Field | Type | Mô tả |
|-------|------|-------|
| id | UUIDv7 | PK |
| order_id | FK → Order | Đơn |
| item_id | FK → MenuItem | Món |
| unit_id | FK → MenuItemUnit | Đơn vị bán |
| unit_name | string | Snapshot tên đơn vị |
| qty | int | Số lượng |
| unit_price | int | Snapshot giá tại thời điểm bán |
| options | JSON | Tùy chọn đã chọn |
| note | string? | Ghi chú bếp |
| status | enum | new / cooking / ready / served / void |
| void_reason | string? | Lý do hủy |
| void_req | bool | Đang chờ duyệt hủy |
| stock_deducted | bool | Đã trừ kho |
| conversion | int | Quy đổi gram đã trừ |

### Payment (Thanh toán)
| Field | Type | Mô tả |
|-------|------|-------|
| id | UUIDv7 | PK |
| order_id | FK → Order | Đơn |
| method | enum | cash / qr / mix / cod / app |
| amount | int | Số tiền |
| received | int? | Tiền khách đưa (tiền mặt) |
| change | int? | Tiền thừa |
| bank_ref | string? | Mã giao dịch ngân hàng |
| is_deposit | bool | Là tiền cọc |
| points_redeemed | int? | Điểm đã dùng |

## 9. Ca làm việc & Két

### Shift (Ca)
| Field | Type | Mô tả |
|-------|------|-------|
| id | UUIDv7 | PK |
| name | string | "Ca sáng", "Ca chiều" |
| cashier | string | NV order đứng quầy |
| opening_cash | int | Tiền đầu ca |
| start | string | Giờ mở ca |
| end | string? | Giờ chốt ca |
| expected_cash | int? | Két phải có (tính) |
| counted_cash | int? | Tiền đếm thực |
| diff | int? | Chênh lệch |
| keep_cash | int? | Để lại trong két |
| hand_over | int? | Nộp chủ |
| received | bool | Chủ đã nhận |
| note | string? | Ghi chú lệch |
| closed_at | timestamp? | Thời gian chốt |

**Công thức két phải có:**
```
expected = opening_cash + cash_revenue + cash_deposits - cash_expenses
```

### Expense (Khoản chi)
| Field | Type | Mô tả |
|-------|------|-------|
| id | UUIDv7 | PK |
| category | enum | than_gas / da / rau / nhap_nguyen_lieu / luong / dien / khac |
| description | string | Nội dung chi tiết |
| amount | int | Số tiền |
| source | enum | cash (tiền két) / bank (chuyển khoản) |
| photo | string? | Ảnh hóa đơn |
| staff_id | FK → Staff | Người ghi |
| approved_by | string? | Người duyệt |
| created_at | timestamp | Thời gian |

## 10. Khuyến mãi

### Promotion (Chương trình KM)
| Field | Type | Mô tả |
|-------|------|-------|
| id | UUIDv7 | PK |
| name | string | Tên chương trình |
| type | enum | pct (giảm %) / amt (giảm tiền) |
| value | int | Mức giảm: phần nghìn nếu `pct` (100 = 10%), đồng nếu `amt` |
| min_order | int | Đơn tối thiểu |
| hours | JSON? | [from, to] - giờ áp dụng |
| start_date | date? | Ngày bắt đầu |
| end_date | date? | Ngày kết thúc |
| active | bool | Đang chạy |
| created_by | string | Chỉ chủ tạo |

**Quy tắc:** Máy tự áp chương trình có lợi nhất cho khách. NV và QL không có nút giảm giá tay.

## 11. Nhật ký & Kiểm soát

### AuditLog (Nhật ký kiểm soát)
| Field | Type | Mô tả |
|-------|------|-------|
| id | UUIDv7 | PK |
| type | enum | Xem bên dưới |
| staff | string | Người thực hiện |
| approver | string? | Người duyệt |
| order_code | string? | Mã đơn liên quan |
| amount | int? | Số tiền |
| reason | string | Lý do |
| created_at | timestamp | Thời gian |

**Loại sự kiện nhật ký:**
1. Hủy món (đã gửi bếp)
2. Hủy hóa đơn (đã thu tiền)
3. Hủy đơn hẹn
4. Xóa đơn / bớt món
5. In lại hóa đơn
6. Mở két ngoài bán hàng
7. Sửa phiếu kho / Hủy phiếu kho
8. KM, điểm (máy tự áp — để kiểm tra)
9. Giảm giá
10. Tích điểm SĐT nhân viên (bị chặn, vẫn ghi log)
11. Đăng nhập sai PIN

**Quy tắc:** Nhật ký chỉ ghi thêm, không ai sửa hoặc xóa được, kể cả chủ.

## 12. Sổ sách

### FixedCost (Chi phí cố định hàng tháng)
| Field | Type | Mô tả |
|-------|------|-------|
| rent | int | Tiền thuê mặt bằng |
| salary | int | Tổng lương |
| utility | int | Điện nước |
| other | int | Khác |

**Lãi lỗ hàng ngày:**
```
Doanh thu bán hàng
- Phí GrabFood/ShopeeFood (~25%)
= Doanh thu thực nhận
- Giá vốn thịt quay đã bán
- Giá vốn cơm, rau, nước chấm, đồ uống
- Hàng bỏ, hao hụt, NV ăn
- Chi vận hành (than, gas, đá...)
= Lãi gộp
- Chi phí cố định / 30 ngày
= Lãi ròng (ước tính)
```

### PrintJob (Lệnh in)
| Field | Type | Mô tả |
|-------|------|-------|
| id | UUIDv7 | PK |
| order_id | FK → Order | Đơn |
| type | enum | receipt (hóa đơn) / kitchen (phiếu bếp) |
| status | enum | pending / done / error |
| tries | int | Số lần thử |
| reprint | int | Lần in lại thứ mấy (0 = lần đầu) |
