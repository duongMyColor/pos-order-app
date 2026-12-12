# Đăng nhập & Phân quyền

> Status: Draft | Priority: P0 | Depends on: data-model/entities.md

## Đăng nhập

- Đăng nhập bằng **PIN 5 số** trên máy quầy và trên điện thoại Quản lý
- Mỗi người 1 PIN riêng
- Nút "Đổi người" ở header POS
- Mọi thao tác sau đó ghi đúng tên người đang đăng nhập
- Gõ sai PIN → ghi nhật ký
- Tự khóa máy khi không dùng vài phút (bản thật)

## 5 Vai trò

### 1. Chủ cửa hàng (owner)
- **login:** Có (PIN)
- **Toàn quyền:** Lãi lỗ, giá vốn, menu & giá, khuyến mãi, phân quyền, tài khoản, ngân hàng, Sổ sách
- **Tab riêng:** Gian lận, Sổ sách
- Duyệt khoản chi > 2.000.000₫
- Mọi lần hủy HĐ, lệch két, thiếu thịt sống đều báo về Tổng quan
- Nhật ký: chủ cũng không xóa được

### 2. Quản lý (manager)
- **login:** Có (PIN)
- **Giống chủ nhưng:** Không xem lãi lỗ, giá vốn, thiết lập ngân hàng, tab Gian lận, Sổ sách
- **Quyền chính:** Duyệt yêu cầu NV, chốt kho, chốt ca, nhập kho, kho thịt sống
- **Hạn mức:** Chi tối đa 2.000.000₫/lần, 5.000.000₫/ngày. Vượt → chờ chủ
- **Không được:** Sửa giá (chỉ chủ), tự duyệt cho mình

### 3. NV order (staff)
- **login:** Có (PIN)
- **Tab:** Ca của tôi, Sổ chi & Két, Kho (giới hạn)
- **POS:** Bán hàng, thu tiền, tích điểm
- **Hủy:** Món chưa gửi bếp = tự do (3 lần/ngày). Món đã gửi = cần PIN QL
- **Chi:** Tối đa 200.000₫/lần, 400.000₫/ngày. Vượt → gửi QL duyệt
- **Không được:** Nhập lò, chốt kho, sửa phiếu kho, xem doanh thu (trước chốt ca)

### 4. NV quay (roast)
- **login:** Có (PIN)
- **Quyền duy nhất:** Kho > Nhập lò (stock.in) + Ghi hàng bỏ cần duyệt (stock.discard = ask)
- Bấm Nhập lò sau mỗi mẻ quay
- Không thấy POS bán hàng, không thấy doanh thu

### 5. NV chặt (chop)
- **login:** Không (không đăng nhập POS)
- **Chỉ chấm công** — QL chấm công hộ
- Đọc phiếu in bếp, báo xong bằng miệng

## 6 Nhóm phân quyền (PERM_GROUPS)

Chủ cài ở Cài đặt > Phân quyền. Mỗi hành động có nhiều mức:
- **bool**: Có/Không
- **lvl2**: Có/Không (cần duyệt nếu Không)
- **lvl3**: Tự làm/Cần duyệt/Không được
- **num**: Giá trị số (hạn mức)

### Nhóm 1: Bán hàng (pos)
| Quyền | Mô tả | Kiểu | NV | QL |
|--------|-------|------|----|----|
| pos.sell | Bán hàng, thu tiền | bool | ✓ | ✓ |
| pos.voidNew | Bớt món khỏi giỏ chưa TT | bool | ✓ | ✓ |
| pos.soldOut | Bật/tắt hết món | bool | ✗ | ✓ |
| pos.reprint | In lại hóa đơn | lvl3 | ask | yes |
| pos.voidBill | Hủy HĐ đã thu | lvl3 | ask | yes |
| pos.itemVoid | Hủy món đã gửi bếp | lvl3 | ask | yes |
| pos.preCancel | Hủy đơn hẹn | lvl3 | ask | yes |
| pos.preorder | Nhận đơn hẹn | bool | ✓ | ✓ |

### Nhóm 2: Tiền & két (cash)
| Quyền | Mô tả | Kiểu | NV | QL |
|--------|-------|------|----|----|
| cash.expense | Chi từ két | bool | ✓ | ✓ |
| cash.expDelete | Xóa khoản chi | bool | ✗ | ✓ |
| cash.close | Chốt ca (xác nhận) | lvl2 | no | yes |
| cash.approve | Duyệt yêu cầu | bool | ✗ | ✓ |
| cash.expLimit | Hạn mức chi/lần | num | 200.000 | 2.000.000 |
| cash.dayLimit | Hạn mức chi/ngày | num | 400.000 | 5.000.000 |

### Nhóm 3: Kho (stock)
| Quyền | Mô tả | Kiểu | NV | QL |
|--------|-------|------|----|----|
| stock.in | Nhập lò / nhập tồn | bool | ✗ | ✓ |
| stock.edit | Sửa phiếu kho | lvl2 | no | yes (30 phút) |
| stock.void | Hủy phiếu kho | lvl2 | no | yes |
| stock.close | Chốt kho | bool | ✗ | ✓ |
| stock.discard | Ghi hàng bỏ | lvl3 | ask | yes |
| stock.raw | Nhập thịt sống | bool | ✗ | ✓ |

### Nhóm 4: Menu & khuyến mãi (promo)
| Quyền | Mô tả | Kiểu | NV | QL |
|--------|-------|------|----|----|
| promo.edit | Bật/tắt khuyến mãi | bool | ✗ | ✗ (chỉ chủ) |
| menu.price | Sửa giá | bool | ✗ | ✗ (chỉ chủ) |

### Nhóm 5: Báo cáo (report)
| Quyền | Mô tả | Kiểu | NV | QL |
|--------|-------|------|----|----|
| report.revenue | Xem doanh thu | bool | ✗ | ✓ |
| report.profit | Xem lãi lỗ | bool | ✗ | ✗ (chỉ chủ) |
| report.fraud | Xem Gian lận | bool | ✗ | ✗ (chỉ chủ) |

### Nhóm 6: Nhân sự & cài đặt (staff)
| Quyền | Mô tả | Kiểu | NV | QL |
|--------|-------|------|----|----|
| staff.clock | Chấm công | bool | ✗ | ✓ |
| staff.create | Tạo tài khoản | bool | ✗ | ✗ (chỉ chủ) |
| staff.resetPin | Đặt lại PIN | bool | ✗ | ✗ (chỉ chủ) |
| loyalty.create | Tạo thành viên mới | bool | ✓ | ✓ |

## Quản lý vai trò (Role CRUD)

Chủ có thể:
- **Tạo vai trò mới** — đặt tên, chọn từng quyền
- **Sao chép vai trò** — từ vai trò có sẵn, sửa tên + điều chỉnh quyền
- **Xóa vai trò** — nếu không còn ai đang dùng
- **Đổi tên vai trò**
- **So sánh 2 vai trò** — bảng so sánh cạnh nhau

## Chặn tự duyệt (SELF_BLOCK)

Quy tắc: Người xin ≠ Người duyệt. Hệ thống chặn tự duyệt cho các hành động:
- Hủy (HĐ, món, đơn hẹn)
- Trả lại / Hoàn tiền
- Xóa (đơn, khoản chi)
- In lại
- Bỏ / NV ăn (kho)
- Chi vượt hạn mức
- Hoàn cọc

Pattern chặn: `Hủy|Trả lại|Xóa|In lại|bỏ|Chi vượt|NV ăn|hoàn cọc`

Nếu chỉ có 1 QL → escalate lên Chủ duyệt. Chủ luôn duyệt được.

## Hạn mức chi theo vai trò

| Vai trò | Chi mỗi lần | Chi mỗi ngày |
|---------|------------|-------------|
| NV order | 200.000₫ | 400.000₫ |
| Quản lý | 2.000.000₫ | 5.000.000₫ |
| Chủ | Không giới hạn | Không giới hạn |

Vượt hạn mức → khoản chi gửi lên cấp trên duyệt.
NV ảnh hóa đơn bắt buộc. QL khuyến khích.

## Duyệt tại quầy (PIN)

Khi NV order làm việc cần duyệt:
1. Màn hình hiện ô nhập PIN
2. Hiện lý do chi tiết (VD: "Hủy món: Gà quay 1/2 — khách đổi ý · 180.000₫")
3. Quản lý ra xem tận mắt
4. Nhập PIN quản lý
5. Hệ thống kiểm tra SELF_BLOCK → nếu cùng người → từ chối
6. Duyệt hoặc Từ chối
7. Ghi nhật ký: ai xin, ai duyệt/từ chối, lý do, thời gian

**Việc cần PIN quản lý tại quầy:**
- Hủy món đã gửi bếp
- Hủy hóa đơn đã thu
- Hủy đơn hẹn
- In lại hóa đơn
- Xóa đơn từ lần thứ 4/ngày

## Chặn SĐT nhân viên

- Ghi SĐT NV vào hồ sơ
- Tích điểm vào SĐT NV → bị chặn + ghi nhật ký
- Tạo thành viên bằng SĐT NV → bị chặn

## Quản lý tài khoản

- Chủ tạo tài khoản cho mỗi NV (tên, vai trò, PIN, SĐT)
- Gán vai trò
- Ghi SĐT NV (chặn tích điểm)
- Đặt lại PIN (chỉ chủ)
- Khóa tài khoản (NV nghỉ việc → khóa ngay trong ngày)

## Quy tắc bảo mật

1. PIN chủ không đưa ai
2. Quản lý không đặt lại PIN cho người khác (chỉ chủ)
3. NV nghỉ: khóa TK ngay + đổi PIN QL nếu từng biết
4. Tự khóa máy khi không dùng (bản thật)
5. Giới hạn số lần nhập sai PIN (bản thật)
