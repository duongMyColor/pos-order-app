# Menu & Giá

> Status: Draft | Priority: P0 | Depends on: data-model/entities.md
> 13/12/2026 — Chủ dự án duyệt làm giống prototype: thêm mục Xóa món (xóa mềm); chỉ Chủ ngưng mặt hàng kho.

## Nguyên tắc

- **Chỉ chủ sửa giá** — QL và NV không được
- Giá cố định trong hệ thống, không nhập tay
- Giá khác nhau theo kênh (quầy vs Grab vs Shopee)

## Cấu trúc menu

### Danh mục (Category)
- **Quay nướng** (quay) — Vịt quay, Gà quay, Heo quay, Sườn quay
- **Cơm/Bún** (com) — Cơm vịt, Cơm gà, Cơm heo, Cơm thập cẩm, Bún vịt quay
- **Món phụ** (phu) — Rau sống, Cơm thêm, Nước chấm thêm
- **Đồ uống** (uong) — Cà phê, Trà đá, Nước ngọt, Bia

Tab lọc trên POS: `Tất cả | Quay nướng | Cơm/Bún | Món phụ | Đồ uống`

### Trạm bếp (Station)
- **Chặt/Đóng gói** (chat) — Thịt quay, rau sống
- **Nấu cơm/bún** (nau) — Cơm, bún, nước chấm

Mỗi món gắn 1 station → in phiếu bếp đúng trạm.

## 16 Món (MenuItem)

| ID | Tên | Danh mục | Station | Đơn vị mặc định |
|----|-----|----------|---------|-----------------|
| vitquay | Vịt quay | Quay nướng | Chặt | 1/2 con |
| gaquay | Gà quay | Quay nướng | Chặt | 1/2 con |
| heoquay | Heo quay | Quay nướng | Chặt | 100g |
| suonquay | Sườn quay | Quay nướng | Chặt | 100g |
| comvit | Cơm vịt quay | Cơm/Bún | Nấu | Phần |
| comga | Cơm gà quay | Cơm/Bún | Nấu | Phần |
| comheo | Cơm heo quay | Cơm/Bún | Nấu | Phần |
| comthapcam | Cơm thập cẩm (vịt+heo) | Cơm/Bún | Nấu | Phần |
| bunvit | Bún vịt quay | Cơm/Bún | Nấu | Phần |
| rausong | Rau sống | Món phụ | Chặt | Phần |
| comthem | Cơm thêm | Món phụ | Nấu | Phần |
| nuocchamthem | Nước chấm thêm | Món phụ | Nấu | Phần |
| caphe | Cà phê | Đồ uống | Nấu | Ly |
| trada | Trà đá | Đồ uống | Nấu | Ly |
| nuocngot | Nước ngọt | Đồ uống | — | Lon |
| bia | Bia | Đồ uống | — | Lon |

## Đơn vị bán (Unit)

Mỗi món có thể bán nhiều đơn vị:

| Món | Đơn vị | Giá quầy | Giá Grab | Quy đổi kho |
|-----|--------|----------|----------|-------------|
| Vịt quay | Nguyên con | 650.000 | 720.000 | 2.2 kg |
| Vịt quay | 1/2 con | 330.000 | 365.000 | 1.1 kg |
| Vịt quay | 1/4 con | 170.000 | 190.000 | 0.55 kg |
| Vịt quay | 100g | 65.000 | 72.000 | 0.1 kg |
| Gà quay | Nguyên con | 350.000 | 390.000 | 1.4 kg |
| Gà quay | 1/2 con | 180.000 | 200.000 | 0.7 kg |
| Gà quay | 100g | 55.000 | 60.000 | 0.1 kg |
| Heo quay | 100g | 55.000 | 60.000 | 0.1 kg |
| Heo quay | 500g | 270.000 | 300.000 | 0.5 kg |
| Sườn quay | 100g | 65.000 | 72.000 | 0.1 kg |
| Cơm vịt | Phần | 45.000 | 55.000 | 0.15 kg vịt |
| Cơm gà | Phần | 40.000 | 50.000 | 0.12 kg gà |
| Cơm heo | Phần | 40.000 | 50.000 | 0.12 kg heo |
| Cơm thập cẩm | Phần | 50.000 | 60.000 | 0.08+0.08 kg |
| Bún vịt quay | Phần | 45.000 | 55.000 | 0.15 kg vịt |
| Rau sống | Phần | 10.000 | 15.000 | — |
| Cơm thêm | Phần | 5.000 | 8.000 | — |
| Nước chấm thêm | Phần | 5.000 | 5.000 | — |
| Cà phê | Ly | 15.000 | 20.000 | — |
| Trà đá | Ly | 5.000 | 8.000 | — |
| Nước ngọt | Lon | 15.000 | 18.000 | — |
| Bia | Lon | 20.000 | 25.000 | — |

**Grab/Shopee giá cao hơn** vì nền tảng thu ~25% phí.

## Tùy chọn (Options)

### Nhóm nước chấm (nuoccham) — chọn 1
| Lựa chọn | Giá thêm |
|---------|---------|
| Mắm gừng | 0 |
| Mắm tỏi | 0 |
| Tương đen | 0 |

### Nhóm thêm (them) — chọn nhiều
| Lựa chọn | Giá thêm |
|---------|---------|
| Thêm thịt | +15.000 |
| Thêm trứng | +5.000 |
| Rau sống | +10.000 |

## Giá theo kênh (ChannelPrice)

| Kênh | Quy tắc |
|------|---------|
| Quầy / Mang về (counter) | Giá gốc |
| Ăn tại chỗ (dine_in) | Giá gốc |
| Bàn (table) | Giá gốc |
| Hẹn lấy (preorder) | Giá gốc |
| GrabFood (delivery) | Giá gốc + markup (thường +10-15%) |
| ShopeeFood (delivery) | Giá gốc + markup |

Chủ cài giá từng kênh cho từng đơn vị bán.

## Hết hàng

- Khi kho = 0: hệ thống tự đổi trạng thái "Hết"
- Món "Hết" hiện xám trên POS, không bấm được
- NV có thể bật lại khi nhập lò thêm
- Chủ có thể "Ngưng" mặt hàng kho ([inventory.md](inventory.md)) → món liên quan tự chuyển "Hết"

## Thay đổi giá

1. Chủ vào Cài đặt > Menu
2. Chọn món > đơn vị > kênh
3. Sửa giá
4. Lưu → có hiệu lực ngay
5. Ghi nhật ký: ai sửa, giá cũ → mới, lúc nào
6. Đơn đang mở giữ giá cũ

## Xóa món

1. Người có `menu.price` bấm [Xóa] ở Cài đặt › Menu & giá, ghi lý do
2. **Xóa mềm** (`MenuItem.deleted_at`): món biến khỏi menu và POS, hóa đơn cũ vẫn giữ tên món
3. Không xóa được khi món đang có trong đơn chưa xong, đang nằm trong khuyến mãi, hoặc là quà mốc 20 lần ([customer-loyalty.md](customer-loyalty.md))
4. Ghi nhật ký: ai xóa, món nào, lý do

## Giá vốn (SIDE_COST)

Chi phí nguyên liệu cho các món phụ (tính lãi gộp theo món):
- Cơm: 3.000₫/phần
- Rau sống: 3.000₫/phần
- Nước chấm: 1.000₫/phần
- Cà phê: 5.000₫/ly
- Trà: 500₫/ly
- Nước ngọt: 10.000₫/lon
- Bia: 13.000₫/lon

## Menu trên POS

- Grid hiện hình + tên + giá mặc định
- Tab theo danh mục (Tất cả, Quay nướng, Cơm/Bún, Món phụ, Đồ uống)
- Tìm kiếm: bỏ dấu, tìm mờ (VD: "vit" = "Vịt quay")
- Vuốt ngang chuyển danh mục
- Badge "Hết" đè lên hình khi sold out
- Badge vàng "Còn x kg" khi sắp hết
