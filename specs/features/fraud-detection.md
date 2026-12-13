# Phát hiện gian lận

> Status: Draft | Priority: P0 | Depends on: audit-log.md, auth-permissions.md
> 13/12/2026 — Chủ dự án duyệt làm giống prototype: Việc chủ cần làm lưu kết quả trên server (đơn app Có / Không có, mua thử + ghi chú); phát hiện từ đơn app / mua thử tính vào tình huống 1; mỗi tình huống có tiền ước tính; Đã xử lý / Mở lại ghi nhật ký.

## Nguyên tắc

- Tab "Gian lận" chỉ chủ xem
- Hệ thống **tự động phát hiện** dấu hiệu từ dữ liệu (không cần chủ tìm thủ công)
- 3 nhóm phát hiện: Tiền (tien), Thịt (thit), Người (nguoi)
- 6 dòng hiện kết quả: Két (ket), Hủy (huy), Kho (kho), Thịt sống (song), Chi (chi), Chờ duyệt (duyet)
- Phòng ngừa bằng quy trình + phân quyền, không phải camera

## Hệ thống phát hiện động (fcFindings)

Máy tự quét dữ liệu và tạo "phát hiện" (finding) + "lưu ý" (notice) + "việc chủ cần làm" (task).

### Nguồn dữ liệu quét:

**Từ đơn hàng:**
- Hóa đơn bị hủy: số lần, ai hủy, ai duyệt, lý do
- Tự duyệt cho mình (self-approval): HĐ hủy + người duyệt = người xin
- Tỷ lệ hủy cao bất thường (>5% đơn/ngày)

**Từ chốt ca:**
- Chênh lệch két: thừa/thiếu bao nhiêu, NV nào, bao nhiêu ca liên tiếp
- Trend lệch két 7 ngày theo NV

**Từ kho thịt:**
- Mua vs Bán + Bỏ → chênh lệch kg
- Hao hụt % (>10% = có vấn đề, 0% nhiều ngày = đáng ngờ)
- Báo bỏ/hỏng: tần suất, ai báo, ai duyệt
- Hàng bỏ + hoàn tiền mặt → cần chủ duyệt (waste+cash)

**Từ thịt sống:**
- Mua bằng tiền mặt (không phải ghi nợ) → cần kiểm tra
- Đếm tủ thiếu con
- Người mua = người nhập lò (cùng 1 người cả 2 đầu)

**Từ nguyên liệu:**
- Điều chỉnh kiểm kê lớn
- Phiếu nhập giá đột biến

**Từ nhân sự:**
- Đổi PIN (ai đổi, cho ai)
- Tích điểm SĐT NV (đã chặn, ghi log)

**Từ chi phí:**
- Chi không có ảnh hóa đơn
- Chi vượt hạn mức
- Tần suất chi bất thường

**Từ thao tác:**
- In lại hóa đơn: số lần (nhiều = đáng ngờ)
- Mở ngăn két không bán hàng
- 2 NV cùng liên quan nhiều lần hủy (staff pair analysis)
- Thanh toán mix (tiền mặt + QR): tần suất bất thường

**Từ kho:**
- Sửa phiếu kho: ai sửa, số cũ → mới, trong 30 phút hay ngoài
- Hủy phiếu kho

## 24+ Tình huống gian lận

### A. Gian lận tiền mặt

#### 1. Bán không ghi hóa đơn
- **Phát hiện:** Thịt quay hết nhanh hơn doanh thu. Chênh lệch kho lớn. Đơn app chủ báo "Không có" trên app (`app:`), mua thử không thấy đơn khớp (`mt:`)
- **Phòng:** Mọi thịt chặt phải có đơn. Khách thấy màn hình (Customer Display)

#### 2. Ghi sai số tiền
- **Phát hiện:** Menu giá cố định, POS tự tính → không ghi tay được
- **Phòng:** Giá trong hệ thống, chỉ chủ sửa. Khách thấy giá trên màn hình

#### 3. Hủy hóa đơn sau thu tiền
- **Phát hiện:** Nhật ký hủy HĐ. Tần suất hủy cao bất thường. Lệch két
- **Phòng:** Hủy HĐ đã thu → cần PIN QL + chặn tự duyệt. Báo chủ realtime

#### 4. Thối dư cho khách quen (chia nhau)
- **Phát hiện:** Két thiếu cuối ca
- **Phòng:** Đối soát két mỗi ca. Lệch > mức lệch két chấp nhận (mặc định 20k) báo chủ

#### 5. Không nộp hết tiền cuối ca
- **Phát hiện:** Két phải có = máy tính tự động. So với số đếm
- **Phòng:** NV đếm trước (không thấy số máy tính), QL đếm sau

### B. Gian lận kho / thịt

#### 6. Khai khống số thịt sống mua
- **Phát hiện:** Đếm tủ lạnh ≠ Mua − Quay. Đối chiếu phiếu farm hàng tuần
- **Phòng:** Bắt buộc chụp ảnh phiếu giao. Người mua ≠ Người quay

#### 7. Ăn bớt thịt quay
- **Phát hiện:** Chênh lệch: Nhập lò − Bán − Bỏ ≠ Tồn. Hao hụt > 10%
- **Phòng:** Chốt kho cuối ngày bắt buộc. Ngưỡng chênh lệch cảnh báo

#### 8. Báo hỏng / bỏ khống
- **Phát hiện:** Tần suất báo hỏng cao bất thường. Trend 7 ngày
- **Phòng:** Báo hỏng cần PIN QL duyệt. QL phải xem tận mắt. Hàng bỏ + hoàn tiền mặt → cần chủ duyệt

#### 9. Bán thịt sống ra ngoài
- **Phát hiện:** Đếm tủ lạnh thiếu
- **Phòng:** Đếm tủ hàng ngày. Chỉ NV quay tiếp cận tủ

### C. Gian lận nguyên liệu

#### 10. Khai khống giá mua NL
- **Phát hiện:** So sánh giá mua qua thời gian. Giá đột biến
- **Phòng:** Chụp ảnh hóa đơn mua. Chủ kiểm tra giá định kỳ

#### 11. Khai khống số lượng NL
- **Phát hiện:** Kiểm kê tuần: chênh lệch kiểm kê lớn bất thường (so theo định mức: mở rộng sau)
- **Phòng:** Kiểm kê vật lý hàng tuần

#### 12. Lấy NL về nhà
- **Phát hiện:** Tiêu hao giữa 2 lần kiểm kê tăng bất thường so với doanh số (so định mức: mở rộng sau)
- **Phòng:** Kiểm kê tuần. So sánh tiêu hao vs doanh số

### D. Gian lận thanh toán điện tử

#### 13. Giả QR đã thanh toán
- **Phát hiện:** Đối soát QR với bank statement
- **Phòng:** NV bấm "Đã nhận đủ" (không nhận ảnh chụp). Webhook SePay đối soát tự động: QR đã xác nhận mà 30 phút chưa có tiền khớp → báo Quản lý ([backend/07](../backend/07-payment-webhook.md) PAY-03b)

#### 14. Chuyển vào TK cá nhân
- **Phát hiện:** Doanh thu QR thấp bất thường
- **Phòng:** QR cố định trong hệ thống. Chỉ chủ cài TK ngân hàng

### E. Gian lận khuyến mãi / điểm

#### 15. Tự tạo KM cho bạn bè
- **Phòng:** Chỉ chủ tạo KM. Không có giảm giá thủ công

#### 16. Tích điểm SĐT nhân viên
- **Phát hiện:** Log "Tích điểm SĐT nhân viên"
- **Phòng:** Hệ thống block SĐT NV. Ghi nhật ký mọi lần thử

#### 17. Tích điểm vào SĐT người thân
- **Phát hiện:** 1 SĐT tích điểm quá nhiều. Pattern bất thường
- **Phòng:** Báo cáo top SĐT tích điểm. Chủ review hàng tuần

### F. Gian lận chi phí

#### 18. Phiếu chi khống
- **Phát hiện:** Tần suất chi cao. Không có hóa đơn
- **Phòng:** Hạn mức chi/lần, /ngày. NV bắt buộc ảnh hóa đơn. QL duyệt chi lớn

#### 19. Chi cao hơn thực tế
- **Phát hiện:** So sánh giá với lịch sử
- **Phòng:** Ảnh hóa đơn. Chủ spot-check

### G. Gian lận thời gian / nhân sự

#### 20. Chấm công khống
- **Phát hiện:** Không có log đăng nhập POS
- **Phòng:** PIN đăng nhập = chấm công

#### 21. Cho người ngoài vào bếp
- **Phòng:** Camera. Quy định rõ

### H. Gian lận công nghệ

#### 22-24. Sửa dữ liệu, máy riêng, chụp dữ liệu
- **Phòng:** Chỉ chủ có admin. Phân quyền chặt. Camera

## Mua thử bí mật (Mystery Shopping)

Chủ tự test quy trình:
1. Vào Quản lý › Tiền & Két › Đối chiếu của chủ › "Mua thử bí mật"
2. Nhập: giờ mua (HH:MM) + số tiền đã trả + ghi chú (tùy chọn)
3. Máy tìm đơn khớp trong ±10 phút so với giờ nhập, số tiền lệch ≤ 1.000đ
4. Khớp = OK, NV ghi đơn đúng
5. Không tìm thấy = NV có thể bán không ghi → thẻ Khẩn cấp ở Tổng quan (tình huống 1)

Mỗi lần mua thử **lưu trên server** (kèm ghi chú, đơn khớp, NV order), ghi nhật ký `fraud.mystery`. Thẻ hiện "Đã mua thử N lần, M lần có đơn" + 5 kết quả gần nhất.

## Việc chủ cần làm (fcTasks)

Hệ thống tạo task cho chủ:
1. **Xác nhận cọc QR**: Đơn hẹn cọc QR → chủ kiểm tra ngân hàng → xác nhận
2. **Xác nhận đơn app**: Đơn Grab/Shopee hôm nay + hôm qua chưa so → chủ đối chiếu với app → đánh dấu **Có trên app** / **Không có** (lưu server: `Order.app_check`, ghi nhật ký `owner.app_check`). Không có → thẻ Khẩn cấp ở Tổng quan (tình huống 1)
3. **Mua thử**: Nhắc chủ làm mua thử bí mật định kỳ; kết quả lưu server (mục trên)

## Kiểm tra sức khỏe quán (Owner Health Check)

Tab Tổng quan hiện "Hôm nay quán có ổn không?" với 6 chỉ số:
1. **Két tiền**: Chênh lệch két hôm nay
2. **Kho thịt**: Hao hụt % hôm nay
3. **Thịt sống**: Đếm tủ có thiếu con không
4. **Hủy/Xóa**: Số lần hủy HĐ + xóa đơn hôm nay
5. **Sổ chi**: Khoản chi bất thường
6. **Chờ duyệt**: Yêu cầu chờ chủ duyệt

Mỗi chỉ số hiện: OK (xanh) / Cần xem (vàng) / Có vấn đề (đỏ)

**Cách hiển thị (từ 13/12/2026, theo prototype):** chỉ số và tình huống (24 tình huống bên dưới) ở mức **Có vấn đề** hiện thành thẻ **Khẩn cấp**, mức **Cần xem** thành thẻ **Nên xem**. Mỗi thẻ có: nhóm (Tiền / Thịt / Người), số tiền ước tính (mỗi tình huống đều có ước tính tiền), tiêu đề, **Vì sao** (dấu hiệu), **Nên làm** (cách kiểm tra), nút [Xem chỗ gốc →] và [Đã xử lý]. [Đã xử lý] → chủ chọn kết quả Không sao / Có sai phạm + ghi chú (≥ 3 ký tự), lưu server (FindingResolution), ghi nhật ký `owner.finding_done`; thẻ đã xử lý vào danh sách "Đã xử lý", [Mở lại] → ghi nhật ký `owner.finding_reopen`. Xem [ui/management-panel.md › Tổng quan](../ui/management-panel.md).

## Dashboard Gian lận (chỉ Chủ)

Nằm cuối **Quản lý › Tổng quan** của Chủ (khối "Chi tiết 24 tình huống gian lận", thu gọn mặc định). Tab "Gian lận" ở nhóm Tài liệu là trang hướng dẫn tĩnh ([ui/docs.md](../ui/docs.md)).

### Cảnh báo tự động:
- 🔴 Lệch két > mức lệch két chấp nhận (mặc định 20.000₫)
- 🔴 Lệch kho > ngưỡng
- 🔴 Tự duyệt cho mình (self-approval)
- 🔴 Hàng bỏ + hoàn tiền mặt
- 🟡 Hủy HĐ > 3 lần/ngày/NV
- 🟡 Báo hỏng > 2 lần/ngày
- 🟡 Tích điểm SĐT NV
- 🟡 1 NV thiếu két nhiều ca liên tiếp
- 🟡 Hao hụt = 0% nhiều ngày (đáng ngờ)
- 🟡 Mua thịt sống bằng tiền mặt (không ghi nợ)
- 🟡 In lại HĐ nhiều lần
- 🟡 2 NV cùng liên quan nhiều lần hủy
