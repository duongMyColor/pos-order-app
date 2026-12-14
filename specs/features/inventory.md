# Kho thành phẩm

> Status: Draft | Priority: P0 | Depends on: data-model/entities.md
> 13/12/2026 — Chủ dự án duyệt làm giống prototype: giờ bán hết (Hết hàng lúc), thêm / sửa / ngưng mặt hàng kho, ghi chú trên gợi ý quay.

## Tổng quan

Quản lý số con/kg thành phẩm đã quay. Thịt quay theo lô trước, không làm theo đơn.

## Mặt hàng thành phẩm

| Mặt hàng | Đơn vị tồn | Quy đổi từ con | Ngưỡng cảnh báo |
|-----------|-----------|----------------|-----------------|
| Vịt quay | kg | 1 con ≈ 2.2 kg | 3 kg |
| Gà quay | kg | 1 con ≈ 1.4 kg | 2 kg |
| Heo quay | kg | — (mua theo kg) | 2 kg |
| Sườn quay | kg | — (mua theo kg) | 1 kg |

**Danh mục mặt hàng** (Kho › Danh mục & ngưỡng): Chủ thêm mặt hàng mới; Chủ / QL sửa (QL không đổi giá vốn, số g/con, không ngưng bán); Chủ ngưng / bán lại. Mọi thay đổi ghi nhật ký `stock.product`.

## Nhập lò (+ Nhập tồn)

- **Ai:** Quản lý hoặc NV quay (NV order mặc định không có quyền)
- **Khi nào:** Mỗi lần quay xong 1 mẻ
- **Thông tin:** Mặt hàng, số con (gia cầm) hoặc số kg, ghi chú
- Gia cầm: gõ số con → máy tự tính kg (VD: 6 con vịt × 2.2 = 13.2 kg)
- Heo/sườn: đặt lên cân, gõ kg
- Nhập xong → tồn kho cộng thêm → POS cập nhật ngay

## Tự động trừ khi bán

- Bán nửa con vịt → trừ 1.1 kg vịt quay
- Bán 3 lạng heo → trừ 0.3 kg heo quay
- Bán cơm vịt → trừ 0.15 kg vịt quay (theo conversion)
- Trừ ngay sau thanh toán

## Cảnh báo sắp hết

- Tồn ≤ ngưỡng → pill vàng "Sắp hết: còn x kg" trên POS
- Tồn = 0 → tự bật "Hết món", disable trên POS; máy ghi giờ bán hết (`sold_out_at`, cột "Hết hàng lúc" ở Kho)
- Nhập thêm → tự mở lại

## Bật/tắt món thủ công

- Quản lý tắt/bật ở Cài đặt > Menu & giá
- Tắt → POS hiện "Hết", không bấm được
- Dùng khi: hết thịt mà chưa kịp quay thêm

## Báo bỏ / hỏng / NV ăn

- **Ai gửi:** NV order hoặc NV chặt
- **Ai duyệt:** Quản lý (xem tận mắt trước khi duyệt)
- Thông tin: mặt hàng, kg, lý do (bắt buộc), loại (bỏ/hỏng hoặc NV ăn)
- Duyệt xong → trừ kho
- Hàng bỏ phải chụp ảnh trên cân gửi chủ trước khi đổ

## Chốt kho cuối ngày

**Ai:** Quản lý tự cân (không giao NV order)

**Quy trình:**
1. Đặt từng loại thịt còn lại lên cân, có NV chặt chứng kiến
2. Phần bỏ cuối ngày: chụp ảnh (bắt buộc)
3. Gõ vào cột "Cân thực" từng mặt hàng
4. Cột nhập là **"Bỏ đi (kg)"**: món không giữ qua đêm → máy tự điền Bỏ đi = Cân thực; món giữ qua đêm → Bỏ đi = 0. Giữ lại một phần → sửa số Bỏ đi. **Giữ sang mai = Cân thực − Bỏ đi** (máy tính, là tồn đầu ngày mai). Món không giữ qua đêm mà vẫn giữ lại → ghi lý do. *(13/12/2026, chủ dự án duyệt làm theo prototype.)*
5. Lệch > 5%: cân lại lần 2, ghi lý do bắt buộc
6. Bấm "Xác nhận chốt kho" → ghi tên người chốt + giờ

**Hao hụt:**
```
Hao hụt = (Máy tính còn - Cân thực) / Tổng nhập trong ngày × 100%
```

| Mức | Ý nghĩa |
|-----|---------|
| < 5% | Bình thường (sai số chặt + bay hơi nước) |
| 5–10% | Cần kiểm tra định lượng chặt |
| > 10% | Có vấn đề (thất thoát, cần kiểm tra) |
| 0% nhiều ngày | Đáng ngờ: có thể cân khống |

**Bảng hao hụt theo ngày:** ma trận như Bảng lương — mỗi mặt hàng 1 hàng, mỗi ngày chốt kho 1 cột (cột tên giữ cố định khi cuộn ngang), cột **TB** (hao hụt trung bình kỳ). Kỳ **7 ngày** (mặc định) / **30 ngày**. Ô tô nền theo mức: vàng 5–10%, đỏ > 10%; 0% từ 3 ngày liền trở lên → viền xám "đáng ngờ". Rê chuột / chạm ô → Máy · Cân · Nhập · ghi chú.

## Gợi ý quay ngày mai

Máy tự tính dựa trên:
- Doanh thu cùng thứ tuần trước
- Nếu hết sớm (trước 17h): tăng 15%
- Nếu hàng bỏ > 5%: giảm 10%
- Hiện: "Vịt quay: 11 con ≈ 24.2 kg"
- Cộng thêm đơn đặt trước ngày mai
- Mỗi món kèm "≈ X · {Thứ} tuần trước bán Y" và ghi chú lý do điều chỉnh: "hết sớm → +15%", "bỏ > 5% → −10%", "đơn hẹn +N g"

## Lịch sử kho

- Bộ lọc: Tất cả / Nhập lò / Bỏ·NV ăn / Chốt kho / Nguyên liệu
- Mỗi dòng: giờ, mặt hàng, loại, số lượng, người làm, người duyệt, ghi chú
- Phiếu "Đã sửa": chữ vàng, hiện số cũ → số mới, ai sửa, lý do
- Phiếu "Đã hủy": gạch ngang, ai hủy, lý do

## Sửa / Hủy phiếu kho

| Vai trò | Quyền |
|---------|-------|
| NV order | Không sửa được |
| Quản lý | Phiếu của mình, trong 30 phút |
| Chủ | Mọi phiếu |

- Sửa: ghi lý do, số cũ vẫn lưu
- Hủy: ghi lý do, phiếu gạch ngang vẫn hiện
- Mọi sửa/hủy ghi nhật ký kiểm soát
