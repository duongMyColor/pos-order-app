# CLAUDE.md — Quán Quay POS

Hệ thống POS cho quán vịt/gà/heo quay. Toàn bộ nghiệp vụ được mô tả trong thư mục [specs/](specs/) — **spec là nguồn sự thật (source of truth)**.

## Quy tắc bắt buộc: Spec-first

### 1. Luôn đọc spec trước khi code
Trước khi phát triển mới, chỉnh sửa, hoặc sửa lỗi bất kỳ chức năng nào:
- Mở [specs/README.md](specs/README.md) để xác định các file spec liên quan.
- Đọc kỹ các spec liên quan: `features/`, `data-model/entities.md`, `ui/`, `procedures/`, và [DESIGN.md](specs/DESIGN.md) nếu đụng tới kiến trúc.
- Kiểm tra cả các module bị ảnh hưởng gián tiếp (ví dụ: sửa thanh toán → xem thêm ca/két, sổ sách, nhật ký kiểm soát, phân quyền).
- Khi trả lời/báo cáo, nêu rõ đã đối chiếu với spec nào.

### 2. Code phải khớp với spec
- Business rules, tên trường, trạng thái, phân quyền, luồng nghiệp vụ phải theo đúng spec.
- Không tự ý thêm, bớt hoặc diễn giải lại nghiệp vụ khác với spec.
- Nếu spec thiếu, mơ hồ, hoặc mâu thuẫn giữa các file → **dừng lại và hỏi**, không tự đoán.

### 3. Thay đổi spec phải được chấp thuận
Nếu yêu cầu hoặc việc triển khai đòi hỏi thay đổi spec:
1. **KHÔNG được tự sửa bất kỳ file nào trong `specs/`.**
2. Hỏi lại người dùng, trình bày rõ:
   - File và mục spec cần đổi
   - Nội dung hiện tại → nội dung đề xuất
   - Lý do, và các module/spec khác bị ảnh hưởng
3. Chỉ chỉnh sửa spec **sau khi người dùng đồng ý rõ ràng**, và chỉ sửa đúng phạm vi đã được duyệt.
4. Sau khi sửa spec, cập nhật [specs/README.md](specs/README.md) nếu thay đổi ảnh hưởng tới mục lục hoặc bảng Business Rules tóm tắt.
5. Chỉ triển khai code theo spec mới sau khi spec đã được cập nhật.

### 4. Khi code và spec lệch nhau
Nếu phát hiện code hiện có không khớp spec, báo cho người dùng và hỏi nên sửa code theo spec hay cập nhật spec — không tự quyết định.
