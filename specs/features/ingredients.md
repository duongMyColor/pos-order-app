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

## Định mức (RECIPE) — mở rộng sau

Chủ dự án chốt 12/12/2026: bản này **không** tự trừ nguyên liệu khi bán. Nguyên liệu chỉ tăng khi nhập, giảm/điều chỉnh qua kiểm kê. Bảng định mức và "Xuất theo bán" để bản mở rộng ([DESIGN.md](../DESIGN.md) mục 7).

## Kiểm kê (hàng tuần)

**Ai:** Quản lý, cuối tuần

**Quy trình:**
1. Đếm/cân từng loại nguyên liệu
2. Gõ số thực tế → Lưu kiểm kê
3. Máy tính chênh lệch: máy tính còn − thực tế; tồn kho đặt lại bằng số thực tế

**Cột hiện trên bảng nguyên liệu:**
- Đầu kỳ | + Nhập vào | ± Kiểm kê | = Cuối kỳ | Đủ dùng (ngày)
- "Đủ dùng (ngày)" = Cuối kỳ ÷ lượng dùng trung bình/ngày, lượng dùng tính từ chênh lệch giữa các lần kiểm kê
- Kỳ **Tuần / Tháng**: bảng thành ma trận như Bảng lương — giữa Đầu kỳ và Cuối kỳ có 1 cột cho mỗi ngày: ô ghi lượng nhập (+, xanh) và lượng kiểm kê điều chỉnh (±, đỏ nếu hụt); hàng cuối **Tiền nhập** từng ngày. Cột tên giữ cố định khi cuộn ngang. Kỳ **Ngày** giữ bảng gọn như trên.

## Cảnh báo

- Tồn < mức tối thiểu → pill đỏ "Cần mua" + Tổng quan báo
- "Đủ dùng" < 1 ngày → ưu tiên mua ngay

## Thêm nguyên liệu mới

Thông tin: Tên, đơn vị (kg/lít/lon), mức tối thiểu, tồn ban đầu, giá vốn ước.
