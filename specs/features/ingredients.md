# Nguyên liệu

> Status: Draft | Priority: P1 | Depends on: data-model/entities.md

## Tổng quan

Quản lý nguyên liệu phụ: gạo, rau, nước mắm, bia, nước ngọt, cà phê. Khác với kho thành phẩm (thịt quay).

## Danh sách nguyên liệu mặc định

| Nguyên liệu | Đơn vị | Mức tối thiểu | Giá vốn ước |
|-------------|--------|--------------|-------------|
| Gạo | kg | 10 | 15.000₫/kg |
| Rau sống | kg | 3 | 25.000₫/kg |
| Nước mắm | lít | 2 | 45.000₫/lít |
| Cà phê | kg | 0.5 | 200.000₫/kg |
| Bia lon | lon | 24 | 13.500₫/lon |
| Nước ngọt | lon | 24 | 8.000₫/lon |

## Nhập hàng (Phiếu nhập)

**Ai:** Quản lý

**Thông tin phiếu:**
- Ngày nhập, nơi mua
- Danh sách: mặt hàng + số lượng + đơn giá = thành tiền
- Tổng phiếu
- Trả bằng: Tiền két / Chuyển khoản / Ghi nợ

**Sau khi lưu:**
- Tồn kho cộng thêm đúng số vừa nhập
- Nếu trả tiền két hoặc chuyển khoản hôm nay: máy tự ghi 1 dòng vào Sổ chi
- Phiếu > 2.000.000₫: gửi chủ duyệt, hàng vẫn vào kho ngay

**Lưu ý:** Đã trả bằng tiền két mà còn ghi thêm ở Sổ chi là bị trừ 2 lần.

## Hủy / Sửa phiếu nhập

- Không sửa trực tiếp
- Hủy phiếu (ghi lý do) → tạo phiếu mới
- Phiếu hủy: giữ lại, gạch ngang, ghi tên người hủy
- Phiếu đã ghi Sổ chi: khoản chi tự gỡ khi hủy

## Trả nợ nhà cung cấp

- Phiếu ghi nợ hiện "còn nợ" (chữ đỏ)
- Trả: bấm "Trả nợ" → chọn Chuyển khoản hoặc Tiền két → xác nhận
- Máy ghi khoản chi vào Sổ chi hôm nay
- Tổng nợ hiện ở dòng "Đang nợ nhà cung cấp" đầu trang Nguyên liệu

## Định mức — Bảng RECIPE

Bán 1 phần món → dùng bao nhiêu nguyên liệu. Chủ cài 1 lần.

| Nguyên liệu | Món | Lượng dùng/phần |
|-------------|-----|----------------|
| Gạo (gao) | comvit, comga, comheo, comthapcam | 0.15 kg |
| Gạo | comthem | 0.10 kg |
| Rau sống (rau) | rausong | 0.12 kg |
| Rau sống | comvit, comga, comheo, comthapcam, bunvit | 0.03 kg |
| Nước mắm (nuocmam) | comvit, comga, comheo, comthapcam, bunvit, rausong, nuocchamthem | 0.02 lít |
| Cà phê (caphe) | caphe | 0.015 kg |

Cài xong: mỗi lần bán, máy tự trừ nguyên liệu (cột "Xuất theo bán").
Chưa cài: nguyên liệu chỉ tăng khi nhập, không tự giảm khi bán.

## Tự động trừ khi bán (Xuất theo bán)

Dựa trên bảng RECIPE:
```
Bán 1 cơm vịt → trừ 0.15 kg gạo + 0.03 kg rau + 0.02 lít nước mắm
Bán 1 rau sống → trừ 0.12 kg rau + 0.02 lít nước mắm
Bán 1 cà phê → trừ 0.015 kg cà phê
Bán 1 bia → trừ 1 lon bia
Bán 1 nước ngọt → trừ 1 lon nước ngọt
```

## Kiểm kê (hàng tuần)

**Ai:** Quản lý, cuối tuần

**Quy trình:**
1. Đếm/cân từng loại nguyên liệu
2. Gõ số thực tế → Lưu kiểm kê
3. Máy tính chênh lệch: máy tính còn - thực tế

**Cột hiện trên bảng nguyên liệu:**
- Đầu kỳ | + Nhập vào | − Xuất theo bán | ± Kiểm kê | = Cuối kỳ | Đủ dùng (ngày)

## Cảnh báo

- Tồn < mức tối thiểu → pill đỏ "Cần mua" + Tổng quan báo
- "Đủ dùng" < 1 ngày → ưu tiên mua ngay

## Thêm nguyên liệu mới

Thông tin: Tên, đơn vị (kg/lít/lon), mức tối thiểu, tồn ban đầu.  
Sau đó cài Định mức.
