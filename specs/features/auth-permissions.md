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

> 13/12/2026 — Chủ dự án duyệt làm giống prototype: thêm cột Nhãn + Giải thích (hiện ở Cài đặt › Phân quyền), `loyalty.create` chuyển sang Nhóm 1, sắp lại thứ tự Nhóm 1 và 4, nhãn mức của `cash.close`, bảng so sánh tất cả vai trò.

Chủ cài ở Cài đặt > Phân quyền. Mỗi quyền hiện nhãn + 1 dòng giải thích. Mỗi hành động có nhiều mức:
- **bool**: Có/Không
- **lvl2**: Có/Không (cần duyệt nếu Không)
- **lvl3**: Tự làm/Cần duyệt/Không được
- **num**: Giá trị số (hạn mức)

### Nhóm 1: Bán hàng (pos)
| Quyền | Nhãn | Giải thích | Kiểu | NV | QL |
|--------|------|------------|------|----|----|
| pos.sell | Bán hàng, thu tiền, in hóa đơn | Đăng nhập máy quầy POS để bán. Không có quyền thì không chọn được tên ở máy quầy. | bool | ✓ | ✓ |
| pos.preorder | Nhận đơn hẹn (đặt trước), nhận cọc | Tạo đơn đặt trước trên POS. | bool | ✓ | ✓ |
| pos.voidNew | Bớt món trong giỏ (chưa gửi bếp) | Món chưa in phiếu chặt nên không mất hàng. | bool | ✓ | ✓ |
| pos.itemVoid | Hủy món đã gửi bếp | Món đã in phiếu chặt (khách trả lại, đổi ý). "Cần duyệt" = phải có PIN quản lý ngay tại quầy. | lvl3 | ask | yes |
| pos.preCancel | Hủy đơn hẹn, hoàn cọc | Tiền cọc hoàn từ két. "Cần duyệt" = PIN quản lý. | lvl3 | ask | yes |
| pos.voidBill | Hủy hóa đơn đã thu tiền | Máy trừ doanh thu, cộng hàng lại kho và luôn báo chủ. | lvl3 | ask | yes |
| pos.reprint | In lại hóa đơn | Bản in lại có dòng BẢN IN LẠI và được ghi nhật ký. "Cần duyệt" = PIN quản lý. | lvl3 | ask | yes |
| loyalty.create | Tạo thành viên tích điểm mới | Không ai tích điểm được vào SĐT của nhân viên (máy tự chặn). | bool | ✓ | ✓ |
| pos.soldOut | Bật/tắt "Đang bán" (báo hết món) | Ở Cài đặt › Menu & giá. Không đổi giá. | bool | ✗ | ✓ |

### Nhóm 2: Tiền & két (cash)
| Quyền | Nhãn | Giải thích | Kiểu | NV | QL |
|--------|------|------------|------|----|----|
| cash.expense | Chi từ két | Ghi khoản chi lấy tiền két (đi chợ, mua đồ). Ảnh hóa đơn bắt buộc với NV. | bool | ✓ | ✓ |
| cash.expDelete | Xóa khoản chi trong Sổ chi | Lần xóa vẫn ghi vào nhật ký. | bool | ✗ | ✓ |
| cash.close | Chốt ca | "Chỉ đếm két" = gõ số đếm, không thấy số máy tính, chờ quản lý xác nhận. "Đối soát" = thấy Két phải có và bấm xác nhận. | lvl2 (no = **Chỉ đếm két**, yes = **Đối soát, xác nhận**) | Chỉ đếm két | Đối soát, xác nhận |
| cash.approve | Duyệt yêu cầu, xem nhật ký kiểm soát | Thấy mục Chờ duyệt và Nhật ký, bấm Duyệt / Từ chối. | bool | ✗ | ✓ |
| cash.expLimit | Hạn mức chi mỗi lần | Khoản chi lớn hơn số này phải chờ duyệt. Để 0 thì khoản nào cũng phải duyệt. | num | 200.000 | 2.000.000 |
| cash.dayLimit | Tổng chi từ két mỗi ngày | Cộng các khoản người này đã chi từ két hôm nay. Vượt thì khoản mới phải chờ duyệt, kể cả khi từng khoản nhỏ. | num | 400.000 | 5.000.000 |

### Nhóm 3: Kho (stock)
| Quyền | Nhãn | Giải thích | Kiểu | NV | QL |
|--------|------|------------|------|----|----|
| stock.in | Nhập lò (ghi mẻ ra lò) | Ghi số con / số kg vừa quay xong. | bool | ✗ | ✓ |
| stock.edit | Sửa phiếu kho | Sửa số nhập lò, hàng bỏ khi gõ nhầm. "Cần duyệt" = gửi quản lý duyệt. Phiếu chốt kho không ai sửa được. | lvl2 | no | yes (30 phút) |
| stock.void | Hủy phiếu kho | Hủy phiếu nhập lò, hàng bỏ ghi nhầm. "Cần duyệt" = gửi quản lý duyệt. | lvl2 | no | yes |
| stock.close | Cân và chốt kho cuối ngày | Cân thực tế từng món, máy so với tồn trên máy và ghi hao hụt. | bool | ✗ | ✓ |
| stock.discard | Ghi hàng bỏ, cho NV ăn | "Cần duyệt" = gửi quản lý duyệt rồi mới trừ kho. | lvl3 | ask | yes |
| stock.raw | Ghi mua thịt sống, đếm tủ | Thấy phần Thịt sống trong Dòng thịt hôm nay. | bool | ✗ | ✓ |

### Nhóm 4: Menu & khuyến mãi (promo)
| Quyền | Nhãn | Giải thích | Kiểu | NV | QL |
|--------|------|------------|------|----|----|
| menu.price | Thêm, sửa, xóa món và giá | Không có quyền thì chỉ xem menu. | bool | ✗ | ✗ (chỉ chủ) |
| promo.edit | Tạo, bật/tắt khuyến mãi | Khuyến mãi máy tự áp, không ai giảm giá tay. | bool | ✗ | ✗ (chỉ chủ) |

### Nhóm 5: Báo cáo (report)
| Quyền | Nhãn | Giải thích | Kiểu | NV | QL |
|--------|------|------------|------|----|----|
| report.revenue | Xem doanh thu toàn quán | Thấy doanh thu, số đơn toàn quán ở Tổng quan và doanh thu từng người ở Chấm công. | bool | ✗ | ✓ |
| report.profit | Xem lãi lỗ, giá vốn | Hiện khung Lãi lỗ hôm nay ở Tổng quan. | bool | ✗ | ✗ (chỉ chủ) |
| report.fraud | Xem tab Gian lận | Tài liệu cách gian lận và cách phát hiện. | bool | ✗ | ✗ (chỉ chủ) |

### Nhóm 6: Nhân sự & cài đặt (staff)
| Quyền | Nhãn | Giải thích | Kiểu | NV | QL |
|--------|------|------------|------|----|----|
| staff.clock | Chấm công cho nhân viên | Bấm Chấm vào / Chấm ra. Không ai tự chấm cho mình. | bool | ✗ | ✓ |
| staff.create | Tạo, sửa, khóa tài khoản nhân viên | Ở Cài đặt › Tài khoản: thêm nhân viên, đổi vai trò, khóa tài khoản. | bool | ✗ | ✗ (chỉ chủ) |
| staff.resetPin | Đặt lại PIN | Đặt PIN mới khi nhân viên quên. Máy chỉ cho chủ cửa hàng làm việc này. | bool | ✗ | ✗ (chỉ chủ) |

## Quản lý vai trò (Role CRUD)

Chủ có thể:
- **Tạo vai trò mới** — đặt tên, chọn từng quyền
- **Sao chép vai trò** — từ vai trò có sẵn, sửa tên + điều chỉnh quyền
- **Xóa vai trò** — nếu không còn ai đang dùng
- **Đổi tên vai trò**
- **Bảng so sánh tất cả vai trò** — mọi quyền × mọi vai trò cạnh nhau, cuối bảng có mục **"Cố định, không chỉnh được"**: không nhận thanh toán thẻ; không ai giảm giá tay trên POS; máy tự trừ điểm khi khách đủ 100 điểm; phân quyền, tài khoản Quản lý chỉ Chủ; giá vốn, tài khoản ngân hàng, thuế, mức lệch két chấp nhận chỉ Chủ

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
