# Luồng duyệt (Approval Workflow)

> Status: Draft | Priority: P0 | Depends on: auth-permissions.md

## Nguyên tắc

- Mọi hành động nhạy cảm đều cần duyệt → ghi nhật ký
- Duyệt tại quầy = nhập PIN trực tiếp (quản lý đứng cạnh)
- Duyệt từ xa = thông báo trên màn hình quản lý → Duyệt / Từ chối + lý do
- **Chặn tự duyệt (SELF_BLOCK):** Người xin ≠ Người duyệt. Nếu chỉ có 1 QL → escalate lên Chủ

## Danh sách hành động cần duyệt

### Tại quầy (PIN quản lý)

| Hành động | Điều kiện | Người duyệt |
|-----------|-----------|-------------|
| Hủy món đã gửi bếp | Luôn | QL / Chủ |
| Hủy hóa đơn đã thu tiền | Luôn | QL / Chủ |
| Hủy đơn hẹn | Luôn | QL / Chủ |
| In lại hóa đơn | Luôn | QL / Chủ |
| Xóa đơn (từ lần 4/ngày) | 3 lần/ngày miễn phí | QL / Chủ |
| Báo bỏ / hỏng / NV ăn (kho) | Luôn | QL / Chủ |

### Từ xa (thông báo)

| Hành động | Điều kiện | Người duyệt |
|-----------|-----------|-------------|
| Chi > 200.000₫ (NV order) | Vượt hạn mức | QL |
| Chi > 400.000₫/ngày (NV order) | Vượt hạn mức ngày | QL |
| Chi > 2.000.000₫ (QL) | Vượt hạn mức | Chủ |
| Chi > 5.000.000₫/ngày (QL) | Vượt hạn mức ngày | Chủ |
| Chỉnh sửa phiếu kho | Luôn | QL / Chủ |
| Void phiếu kho | Luôn | QL / Chủ |

### Escalate lên chủ (bắt buộc)

| Hành động | Lý do |
|-----------|-------|
| Hàng bỏ + hoàn tiền mặt (waste+cash) | Rủi ro gian lận cao |
| Tự duyệt bị chặn (SELF_BLOCK) | Chỉ có 1 QL, không ai duyệt |
| QL chi cho bản thân | Không tự duyệt cho mình |

## Chặn tự duyệt (SELF_BLOCK)

Hệ thống tự phát hiện và chặn khi người duyệt = người xin cho các hành động:

Pattern: `Hủy|Trả lại|Xóa|In lại|bỏ|Chi vượt|NV ăn|hoàn cọc`

Khi bị chặn:
1. Hiện "Không tự duyệt được. Cần người khác duyệt"
2. Nếu còn QL khác → gửi cho QL đó
3. Nếu chỉ có 1 QL → escalate lên Chủ
4. Chủ luôn duyệt được (không bị chặn)

## Luồng duyệt tại quầy

```
NV bấm hành động
  → Màn hình popup: "Cần PIN quản lý"
  → Hiện: lý do chi tiết + số tiền
  → QL ra quầy, xem thông tin tận mắt
  → Nhập PIN QL
  → Hệ thống kiểm tra SELF_BLOCK
  → Duyệt: thực hiện hành động
     Từ chối: hủy, NV thấy "Bị từ chối"
  → Ghi nhật ký: ai xin, ai duyệt/từ chối, lý do, thời gian
```

## Hủy hóa đơn đã thu (Bill Void)

Khi duyệt hủy HĐ, cần chọn 2 quyết định:

### 1. Hàng (stock mode):
- **Cộng lại kho** (back): Hàng còn nguyên, trả về kho → tồn kho cộng lại
- **Ghi hàng bỏ** (waste): Đã chặt/ăn, không trả kho → ghi vào hàng bỏ

### 2. Tiền (refund mode):
- **Trả tiền mặt** (cash): Trả lại từ két
- **Chuyển khoản** (ck): Chuyển khoản trả lại
- **Tiền mặt + CK** (mix): Trả một phần mặt, một phần CK
- **Trả qua app** (app): Đơn app, hoàn trên app
- **Không hoàn** (none): Khách không lấy lại tiền

**Lưu ý đặc biệt:** Hàng bỏ + Trả tiền mặt (waste + cash) → cần **Chủ duyệt** (rủi ro gian lận: NV hủy HĐ, bỏ túi tiền, nói hàng đã bỏ).

## Luồng duyệt từ xa

```
NV gửi yêu cầu (VD: phiếu chi 500.000₫)
  → Trạng thái: "Chờ duyệt"
  → QL nhận thông báo trên màn hình quản lý
  → QL mở xem chi tiết
  → Duyệt: thực hiện + ghi sổ
     Từ chối: ghi lý do bắt buộc
  → Ghi nhật ký
```

## Hàng đợi duyệt

Quản lý thấy ở Quản lý > Chờ duyệt:
- Badge đếm số chờ
- Sắp xếp theo thời gian (cũ nhất trước)
- Mỗi yêu cầu: ai gửi, loại, số tiền, lý do, thời gian gửi
- Nút: Duyệt | Từ chối (bắt buộc ghi lý do)

## Hết hạn

- Yêu cầu chờ duyệt quá 24h → tự hết hạn
- NV phải gửi lại nếu vẫn cần

## Quy tắc bổ sung

- QL không tự duyệt chi cho mình → phải có chủ duyệt
- Chốt ca: không được nếu còn yêu cầu chờ duyệt
- Mọi Duyệt/Từ chối đều ghi nhật ký không xóa được
