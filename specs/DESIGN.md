# Thiết kế hệ thống POS Order cho quán quay nướng

> Phiên bản: 0.8 · Ngày: 12/12/2026
> Thay đổi so với 0.7: Backend chuyển sang Cloudflare (Workers + Hono, D1, Durable Objects, R2). Thêm thư viện frontend, Tailwind CSS. Chi tiết tại [backend/](backend/README.md) và [design-system/](design-system/README.md).
>
> Thay đổi 0.7: Bỏ KDS (màn hình bếp tablet) khỏi phiên bản đầu — thay bằng phiếu in bếp (NV chặt đọc phiếu giấy, báo xong bằng miệng). Specs KDS tách riêng tại [KDS.md](KDS.md) để triển khai khi mở rộng. Cập nhật thiết bị, bố trí quầy, luồng bán hàng, kiến trúc, lộ trình.

## 1\. Mô hình vận hành

**Loại hình:** Quán vịt quay, gà quay, thịt quay. **80% mang đi, 20% ăn tại chỗ**.

**Nhân sự:** 2 người **cùng đứng tại quầy** — 1 NV thu ngân (nhận order, thu tiền, đưa hàng) + 1 NV chặt (chặt, đóng gói, nấu cơm/bún). Đứng cạnh nhau → giao tiếp bằng lời, không cần chạy vào bếp.

**Đặc thù quán quay nướng:**
- Thành phẩm (vịt, gà, heo) được **quay theo lô trước**, không làm theo từng order.
- NV chặt nhận phiếu chủ yếu để **chặt, chia phần, đóng gói, nấu cơm/bún** — không phải để quay nướng.
- Bán theo nhiều đơn vị: **con, nửa con, 1/4 con, phần, lạng (100g), ký**.
- **Chặt thịt không thể chính xác tuyệt đối**: khách gọi "3 lạng" nhưng thực tế chặt ra 280g hoặc 320g. Đây là đặc thù ngành — tính giá theo số khách gọi, theo dõi hao hụt cuối ca.
- Khách quen hay **đặt trước** số lượng lớn (tiệc, sự kiện).
- Giao dịch nhanh (1–3 phút/khách), giờ cao điểm rất đông.

**3 nguyên tắc vận hành:**

1. **Trả tiền trước, luôn luôn** — Mang đi hay ăn tại chỗ đều trả trước. Chỉ mở bàn (trả sau) khi khách ngồi uống bia gọi thêm nhiều lần. Trả trước = không sót bill.
2. **Không rời quầy** — Cả 2 người đứng tại quầy. Khách ăn tại chỗ trả trước, tự đến quầy nhận khi gọi số. NV không mang ra bàn (trừ lúc vắng).
3. **Chạy dây chuyền** — Thu ngân nhận đơn liên tục → đẩy phiếu cho NV chặt → NV chặt chặt theo thứ tự FIFO. Không ai làm 2 việc cùng lúc.

**Mô hình 1 luồng chính:**

Thay vì 5 kênh riêng (Tại quầy / Ăn tại chỗ / Tại bàn / Đặt trước / Giao hàng), gộp thành **1 luồng bán nhanh** cho 95% đơn. Mặc định = trả trước. Chỉ tách riêng khi: mở bàn (trả sau), đặt trước, giao hàng.

| Loại đơn | Tỷ lệ | Thanh toán | Nhận món |
| :---- | :---- | :---- | :---- |
| **Bán nhanh (mang đi + ăn tại chỗ)** | ~85% | Trả trước | Mang đi: lấy luôn. Ăn tại chỗ: tự đến quầy nhận khi gọi số |
| **Mở bàn (trả sau)** | ~5% | Trả sau khi khách thanh toán | NV gọi số / mang ra (lúc vắng) |
| **Đặt trước** | ~5% | Đặt cọc / trả trước / trả khi lấy | Khách đến lấy theo giờ hẹn |
| **Giao hàng** | ~5% | App trả (Grab/Shopee); COD: mở rộng sau | Đóng gói, giao shipper |

## 2\. Thiết bị & ứng dụng

| Ứng dụng | Thiết bị | Người dùng |
| :---- | :---- | :---- |
| **POS** | 1 tablet 10–11" hoặc laptop ở quầy | NV thu ngân, chủ quán |
| **Máy in phiếu bếp** | Máy in nhiệt 80mm (dùng chung máy in hóa đơn) | NV chặt đọc phiếu giấy |
| **Màn hình Khách** | Màn phụ / tablet cũ quay về khách; TV gọi số (không bắt buộc) | Khách (chỉ xem) |
| **Trang Quản lý** | Điện thoại / máy tính của chủ quán | Chủ quán |

> **Màn hình bếp (KDS)** không nằm trong phiên bản đầu. NV chặt đứng cạnh thu ngân → đọc phiếu in + nghe gọi bằng miệng là đủ. Specs KDS lưu tại [KDS.md](KDS.md) để triển khai khi mở rộng (thêm NV, bếp tách xa quầy).

**Bố trí quầy** (nhìn từ phía khách):
```
┌─────────────────────────────────────────────┐
│              KHÁCH XẾP HÀNG                 │
└──────────────────┬──────────────────────────┘
                   │
┌──────────────────▼──────────────────────────┐
│  [Màn khách]   [POS tablet]   [Máy in]       │
│                 NV THU NGÂN    NV CHẶT       │
│                 ◄── cạnh nhau ──►            │
│                [Két tiền]     [Thớt+dao]     │
│                                [Hộp/túi]     │
└─────────────────────────────────────────────┘
│  Phía sau: Lò quay · Nồi cơm · Tủ giữ nóng │
└─────────────────────────────────────────────┘

Quầy giao hàng: ───► [Kệ để số] Khách tự đến lấy
Bàn ăn tại chỗ: bàn gần quầy, khách tự bưng
```

**Tất cả là web app (PWA)**, không làm app iOS/Android riêng. Cài lên màn hình chính như app, chạy toàn màn hình.

## 3\. Luồng nghiệp vụ

### 3.1 Luồng bán nhanh — 95% đơn (mang đi + ăn tại chỗ)

Mang đi hay ăn tại chỗ đều **chung 1 luồng**. Chỉ khác: mang đi lấy luôn, ăn tại chỗ ngồi chờ gọi số.

1. **Khách gọi món** → NV thu ngân bấm POS: chọn món, chọn đơn vị bán (nửa con / lạng / phần) → hệ thống tự tính giá. Màn khách hiện món + giá để khách tự kiểm.
2. **Hỏi tích điểm (trước thu tiền)**: "Anh/chị có tích điểm không ạ?" → Có SĐT → gõ 10 số → POS hiện tên + điểm + gợi ý giảm giá (nếu đủ). Khách mới → tạo tài khoản ngay bằng SĐT. Khách từ chối → bỏ qua.
3. **Thu tiền** (đã áp giảm giá nếu có):
   - **Tiền mặt**: nhập tiền khách đưa → hiện tiền thừa → xác nhận.
   - **QR**: màn khách hiện VietQR có sẵn số tiền → **tiền vào là tự xác nhận** (qua SePay / PayOS / Casso).
   - Nếu khách ăn tại chỗ: tick "Ăn tại chỗ" (1 nút).
4. **Hệ thống tự xử lý** (0.5 giây): In hóa đơn + **in phiếu bếp** (chữ to, chỉ có món + ghi chú) + trừ kho + cộng điểm. Khách mới → màn hình hiện QR Zalo OA. POS **quay về màn bán ngay**.
5. **NV chặt làm theo thứ tự phiếu in**: thu ngân đưa tay phiếu bếp → chặt đọc → chặt → đóng hộp/túi → đẩy ra → nói "Số XX xong!".
6. **Giao cho khách**: Mang đi → thu ngân gọi số, đưa hộp. Ăn tại chỗ → gọi số, **khách tự đến quầy lấy** → tự mang về bàn ngồi.

**Thời gian:** Thu ngân nhận + thu tiền = 30-60 giây. Chặt + đóng gói = 1-3 phút. Thu ngân nhận xong là chuyển sang khách mới ngay → hàng chờ không tắc ở thu ngân.

### 3.2 Mở bàn (trả sau) — chỉ khi cần (~5% đơn)

Chỉ mở bàn khi khách ngồi uống bia gọi thêm nhiều lần hoặc nhóm đông chưa biết gọi gì. **Không mở bàn khi đông khách** — lúc đông tất cả trả trước.

1. POS → "Mở bàn" → chọn bàn từ sơ đồ → nhập món → "Gửi chặt". Không thanh toán.
2. Khách gọi thêm: chọn lại bàn đó → thêm món → "Gửi chặt". Cộng vào đơn đang mở.
3. Khách ra quầy thanh toán → chọn bàn → áp giảm giá (nếu có) → thanh toán → bàn trống.
4. Chống sót bill: bàn mở quá 90 phút hiện cảnh báo; **không cho chốt ca khi còn bàn chưa thanh toán**.

### 3.3 Đặt trước (~5% đơn)

1. Khách gọi điện / nhắn Zalo: "Đặt 3 con vịt quay chiều mai 4h lấy".
2. NV tạo **đơn đặt trước** trên POS: chọn món, số lượng, **ngày giờ lấy**, tên + SĐT khách.
3. Thanh toán: đặt cọc / trả trước / trả khi lấy (tùy NV quyết định).
4. Đơn đặt trước hiện trong **danh sách "Đơn hẹn hôm nay"** trên POS, sắp theo giờ lấy.
5. Trước giờ lấy 30 phút: hệ thống nhắc chuẩn bị; quá giờ 15 phút chưa lấy: nhắc gọi khách ([preorder.md](features/preorder.md)).
6. Khách đến → NV tìm đơn → thanh toán phần còn lại (nếu có) → đưa hàng → hoàn tất.

### 3.4 Giao hàng (~5% đơn)

- Thông tin: tên khách, số điện thoại, địa chỉ, nguồn đơn (GrabFood / ShopeeFood). Giao tự ship qua điện thoại + COD: mở rộng sau.
- Đơn Grab/Shopee **nhập tay**. Có thể đặt **giá riêng theo nguồn**.
- **Giờ cao điểm: để đơn Grab/Shopee lại, nhập khi vãn.** Ưu tiên khách đứng trước mặt.

### 3.5 Trạng thái

```
Phiếu chặt/nấu:  Chờ làm ──► Đang làm ──► Xong
                    └──► Hủy (cần PIN chủ quán nếu đã làm)

Đơn (trả trước):  Mới ──► Đã thanh toán ──► Hoàn tất
                     └──► Hủy

Đơn (mở bàn):  Đang mở ──► Đã thanh toán
                  └──► Hủy

Đơn đặt trước:  Đã đặt ──► Đã cọc ──► Sẵn sàng giao ──► Hoàn tất
                   └──► Hủy (hoàn cọc nếu có)
```

### 3.6 Giờ cao điểm (trưa 11h-13h, chiều 17h-19h)

Quy tắc: **Không ai rời quầy, không làm gì ngoài bán.**

- Không nhận đơn Grab/Shopee (để sau khi vãn).
- Không mở bàn trả sau → tất cả trả trước.
- Không nhập kho, không xem báo cáo.
- 100% năng lượng = chạy dây chuyền bán hàng.
- Tích điểm: hỏi nhanh "Tích điểm không?" → SĐT → xong. Không mời Zalo bằng miệng. Màn hình tự hiện QR OA → ai quét thì quét.

**Năng suất giờ cao điểm:** 6 khách trong 8 phút = trung bình 80 giây/đơn tính cả chặt. Thu ngân chỉ mất 50-60 giây/đơn.

## 4\. Tính năng

### 4.1 POS

- Lưới món theo danh mục, tìm kiếm, ghi chú cho bếp.
- **Chọn đơn vị bán** nhanh cho từng món: mỗi món có nhiều đơn vị (con, nửa con, 1/4 con, phần, lạng, ký) với giá tương ứng. NV chạm 1 lần để chọn.
- Tùy chọn thêm (nước chấm, rau sống, cơm thêm, topping) có giá cộng thêm.
- **1 luồng bán nhanh** mặc định (trả trước). Nút riêng cho: Mở bàn, Đặt trước, Giao hàng.
- **Tích điểm tích hợp**: nhập SĐT → hiện tên + điểm + gợi ý giảm giá → áp trước khi thu tiền.
- **Hiện tồn kho thành phẩm** ngay trên lưới món (ví dụ: "Vịt quay: còn 4 con").
- **Chọn bàn bằng sơ đồ** có màu trạng thái (khi Mở bàn).
- **Danh sách "Đơn hẹn hôm nay"**: đơn đặt trước sắp theo giờ lấy, có nhắc trước 30 phút.
- **Khung thông báo "Chặt xong"** + âm báo.
- Xem trước màn hình khách thu nhỏ ở góc.

### 4.2 Phiếu bếp (in giấy)

Thay vì tablet KDS riêng, phiên bản đầu dùng **phiếu in giấy** cho NV chặt. Đơn giản, nhanh, không cần thêm thiết bị.

- **In tự động** sau khi thanh toán: 2 liên — 1 hóa đơn cho khách, 1 phiếu bếp cho NV chặt.
- **Phiếu bếp in chữ to**, chỉ gồm: số thứ tự, danh sách món (đơn vị + số lượng), ghi chú bếp, loại đơn (mang đi / tại chỗ).
- Thu ngân **đưa tay** phiếu cho NV chặt (đứng cạnh nhau).
- NV chặt xếp phiếu chồng lên nhau = **tự FIFO**.
- Chặt xong → NV chặt nói "Số XX xong!" → Thu ngân gọi khách nhận (hoặc bấm "Xong" trên POS sidebar).
- **Không cần bấm màn hình** → phù hợp NV chặt tay bẩn.

> **Mở rộng sau:** Khi quán mở rộng (thêm NV, bếp tách xa quầy), triển khai KDS tablet. Specs đầy đủ tại [KDS.md](KDS.md).

### 4.3 Màn hình Khách

**a) Màn phụ tại quầy** (đồng bộ với POS):

| Trạng thái | Khách thấy |
| :---- | :---- |
| Chờ khách | Logo quán + "Chào mừng!" + QR Zalo OA |
| Đang gọi | Danh sách món, đơn vị, tổng tiền |
| Thanh toán | VietQR có sẵn số tiền, hoặc tiền khách đưa và tiền thừa |
| Khách cũ thanh toán | "Cảm ơn chị Lan! +48 điểm (tổng: 568)" + số thứ tự |
| Khách mới thanh toán | "Chào mừng thành viên mới! +45 điểm" + **QR Zalo OA to** + "Quét nhận ưu đãi!" |

Khách mới thấy QR Zalo OA trong lúc chờ chặt (1-3 phút) → rảnh tay, dễ quét.

**b) Bảng gọi số** (TV, không bắt buộc): 2 cột "Đang chuẩn bị" / "Mời nhận món". **Số tự biến mất sau 3 phút**. Đơn có bàn không hiện ở cột "Mời nhận món" (NV mang ra).

### 4.4 Thanh toán & in hóa đơn

- Tiền mặt (gợi ý mệnh giá, tính tiền thừa), **VietQR tự xác nhận**, thẻ (ghi nhận thủ công).
- Giảm giá theo % hoặc số tiền: đơn trả trước áp ở giỏ hàng, **đơn mở bàn áp khi thanh toán bàn**.
- **Giảm giá từ tích điểm**: 100 điểm = giảm 10.000₫, áp trực tiếp trên bill.
- Đơn đặt trước: hỗ trợ **đặt cọc** (ghi nhận số tiền cọc, còn lại thu khi lấy hàng).
- **In chạy ngầm**: sau khi xác nhận, POS về màn bán ngay; thẻ nhỏ ở góc báo "Đang in… / Đã in xong" kèm nút "Xem hóa đơn" và "In lại", tự ẩn sau vài giây.
- Máy in lỗi: thẻ in chuyển đỏ, nút "Thử lại". Đơn **vẫn ghi nhận đã thanh toán**, in lại được từ lịch sử.
- Khổ 80mm/58mm. Đơn tại quầy in số thứ tự to.
- Cài đặt: số liên (1/2), bật/tắt tự in.

### 4.5 Menu & đơn vị bán

- Danh mục → Món → **Đơn vị bán** (mỗi món có nhiều đơn vị với giá riêng).
- Ví dụ món "Vịt quay":
  - 1 con: 650,000đ
  - Nửa con: 330,000đ
  - 1/4 con: 170,000đ
  - 1 lạng (100g): 65,000đ
- Nhóm tùy chọn (chọn 1 / chọn nhiều, có giá cộng thêm): nước chấm, rau sống, cơm, bún.
- **Bật/tắt "Hết món"** tức thì trên mọi màn hình. Tự động tắt khi kho thành phẩm về 0.
- Giá riêng theo nguồn (Grab/Shopee) để không phải sửa giá từng đơn.

### 4.6 Kho thành phẩm

Quản lý **số con/ký thành phẩm còn lại**.

- **Danh sách thành phẩm**: Vịt quay, Gà quay, Heo quay, Sườn quay… Mỗi loại có đơn vị tồn (con hoặc ký).
- **Nhập tồn**: Sáng quay xong 1 lò → NV nhập "Vịt quay: +10 con". Quay thêm lò chiều → nhập thêm.
- **Tự động trừ khi bán**: bán nửa con vịt → trừ 0.5 con. Bán 3 lạng thịt quay → trừ 0.3 ký.
- **Hiện tồn trên POS**: NV nhìn thấy ngay "Vịt: còn 4 con" → trả lời khách không cần hỏi.
- **Cảnh báo sắp hết**: khi tồn dưới ngưỡng → hiện cảnh báo → chủ quán quyết định quay thêm hay bật "Hết món".
- **Tự bật "Hết món"** khi tồn = 0, **tự mở lại** khi nhập thêm.
- Kho nguyên liệu (gạo, rau, nước chấm…) ở dạng đơn giản: nhập số tồn, cảnh báo sắp hết.

**Hao hụt chặt thịt — đặc thù quán quay nướng:**

Khi bán theo lạng/ký, NV chặt không thể chặt chính xác tuyệt đối (gọi 3 lạng → thực tế 280g hoặc 320g). Vì thu tiền trước và thu ngân đã chuyển sang khách mới, **không ai sửa lại khối lượng được**.

Giải pháp: **tính giá theo số khách gọi, kiểm kê thực tế cuối ca**.

| Thời điểm | Hành động | Ai |
| :---- | :---- | :---- |
| Bán hàng | POS trừ kho theo số khách gọi (3 lạng = 0.3 ký) | Tự động |
| Chốt ca | NV cân thành phẩm còn lại → nhập tồn thực tế | Thu ngân |
| Báo cáo | Hệ thống tính: hao hụt = tồn POS − tồn thực | Tự động |

Ví dụ cuối ca:
```
Heo quay:
  Tồn đầu ca:     12.0 ký (nhập từ lò)
  POS ghi bán:     8.5 ký (cộng dồn từ các đơn)
  Tồn theo POS:    3.5 ký
  Tồn thực (cân):  3.2 ký  ← NV cân cuối ca
  Hao hụt:         0.3 ký (= 2.5%)
```

Mức hao hụt tham khảo:
- **< 5%**: bình thường (sai số chặt + hao tự nhiên do bay hơi nước, mỡ chảy)
- **5–10%**: cần nhắc NV chặt cẩn thận hơn
- **> 10%**: có vấn đề (chặt quá tay, thất thoát)

Chủ quán xem **báo cáo hao hụt hàng ngày** trên điện thoại → phát hiện bất thường sớm.

### 4.7 Khách hàng & Tích điểm

**Mục tiêu:** tích điểm giảm giá → thu SĐT → follow Zalo OA → vào nhóm Zalo → chăm sóc lâu dài.

**Quy tắc tích điểm:**

| Hạng mục | Chi tiết |
| :---- | :---- |
| Tích điểm | **10.000₫ = 1 điểm** (đơn 450k → 45 điểm). Cộng tự động sau khi thu tiền |
| Đổi điểm | **100 điểm = giảm 10.000₫**. POS tự gợi ý khi đủ. Giảm trực tiếp trên bill |
| Mốc thưởng | Lần thứ 5 → giảm 10%. Lần thứ 10 → giảm 15%. Lần thứ 20 → tặng 1 phần cơm |
| Thông tin | Tại quầy: chỉ cần **SĐT**. Tên + ngày sinh → thu qua Zalo OA sau |
| Hết hạn | Điểm hết hạn sau 12 tháng không giao dịch |

**Luồng khách cũ (đã có SĐT):**
1. Chọn món xong → "Có tích điểm không?" → SĐT → POS hiện tên + điểm + gợi ý giảm giá.
2. Khách muốn dùng điểm → "Dùng điểm" → tổng bill giảm → thu tiền số mới.
3. Không dùng → thu tiền bình thường. Điểm đơn này tự cộng sau.

**Luồng khách mới (chưa có SĐT):**
1. "Chưa có" → "Cho em SĐT, em tạo thẻ tích điểm miễn phí, lần sau được giảm giá!"
2. Tạo tài khoản bằng SĐT. Cộng điểm đơn đầu tiên. Chưa có tên/ngày sinh — thu sau qua Zalo.
3. Thu tiền bình thường (lần đầu chưa có điểm để giảm).
4. Sau thanh toán → màn hình khách hiện QR follow Zalo OA (trong lúc chờ chặt 1-3 phút).

**Zalo OA + Nhóm Zalo:**

| | Zalo OA (nhắn riêng) | Nhóm Zalo (cộng đồng) |
| :---- | :---- | :---- |
| Vai trò | Nhắn tin riêng tự động cho từng khách | Chủ quán đăng bài cho tất cả khách |
| Nội dung | Tin chào, link nhóm, nhắc sinh nhật, thông báo điểm, ưu đãi riêng | Menu hàng ngày, flash sale, món mới, hình ảnh |
| Chi phí | Gói Cơ bản miễn phí. Nâng cấp khi cần API (~208k/tháng) | Miễn phí |

Khách tại quầy chỉ cần 1 thao tác: quét QR follow OA → OA tự gửi tin chào + link nhóm + hỏi sinh nhật.

**Chăm sóc sau bán:**

| Sự kiện | POS làm gì | Zalo làm gì |
| :---- | :---- | :---- |
| Sinh nhật khách | Hiện nhắc: "Hôm nay sinh nhật chị Lan" | OA gửi: "Chúc mừng sinh nhật! Tặng giảm 20%!" |
| 30 ngày không mua | Hiện nhắc: "Anh Minh 30 ngày chưa ghé" | OA gửi: "Lâu rồi chưa ghé, tặng giảm 15%!" |
| Đạt mốc thưởng | Hiện ngay khi khách mua: "Lần thứ 10!" | OA gửi: "Chúc mừng lần mua thứ 10! Giảm 15%!" |
| Flash sale, menu mới | — | Nhóm Zalo: chủ quán đăng bài + hình |

**Giai đoạn đầu (gói OA miễn phí):** OA gửi tin chào tự động. Sinh nhật + nhắc quay lại → POS nhắc, chủ quán vào OA admin gõ tay gửi. Khi lên 200+ khách → nâng gói Tăng trưởng (~208k/tháng) để POS gọi API OA gửi tự động.

**Báo cáo khách hàng:**

| Chỉ số | Ý nghĩa |
| :---- | :---- |
| Tỷ lệ tích điểm | % đơn có nhập SĐT / tổng đơn. Mục tiêu: >40% |
| Khách quay lại | Số khách mua lần 2+ trong 30 ngày. Mục tiêu: >25% |
| Zalo OA follower | Số người follow OA + thành viên nhóm |
| Top khách VIP | 10 khách chi nhiều nhất |
| Điểm đã đổi | Tổng điểm khách đã dùng = chi phí khuyến mãi thực tế |

### 4.8 Báo cáo & chốt ca

- Doanh thu theo ngày / loại đơn / phương thức; món bán chạy; món bị hủy.
- **Báo cáo thành phẩm**: nhập bao nhiêu, bán bao nhiêu, tồn cuối ngày, hao hụt (%), cảnh báo nếu hao hụt > 5%.
- **Báo cáo hao hụt**: mỗi loại thành phẩm hiện tồn POS vs tồn thực vs % hao hụt. Biểu đồ trend hao hụt theo ngày để chủ quán phát hiện bất thường.
- Chủ quán xem báo cáo từ xa trên điện thoại.

**Chốt ca (2 bước, ~2 phút):**

1. **Cân thành phẩm còn lại**: mỗi loại (vịt, gà, heo…) → cân → nhập tồn thực. Hệ thống tự tính hao hụt = tồn POS − tồn thực. Hiện cảnh báo nếu hao hụt bất thường.
2. **Đếm tiền mặt**: hệ thống tính tiền mặt phải có (đầu ca + thu mặt) → NV nhập tiền đếm được → lệch bao nhiêu.

Chặn chốt ca nếu còn bàn chưa thanh toán.

### 4.9 Phân quyền

| Vai trò | Quyền |
| :---- | :---- |
| **Chủ quán** | Tất cả; PIN chủ dùng để duyệt hủy món đã làm, hủy hóa đơn, điều chỉnh kho |
| **Nhân viên** | Bán hàng, thanh toán, giảm giá trong giới hạn (ví dụ tối đa 10%), chốt ca, nhập tồn kho thành phẩm |

Màn hình khách **không cần đăng nhập**: ghép thiết bị một lần bằng mã.

### 4.10 Offline

- POS lưu dữ liệu vào IndexedDB, mất mạng vẫn bán được (tiền mặt). Chi tiết: [backend/09-database-local.md](backend/09-database-local.md).
- Hàng đợi đồng bộ: đơn tạo offline tự đẩy lên server khi có mạng lại. Chi tiết: [backend/06-offline-sync.md](backend/06-offline-sync.md).
- In: lệnh in đi qua cloud tới Print Bridge tại quán. Mất internet → lệnh in xếp hàng, có mạng in bù; phiếu bếp thu ngân gọi miệng. Bản sau: in trực tiếp qua LAN. Chi tiết: [backend/08-print-bridge.md](backend/08-print-bridge.md).

## 5\. Kiến trúc kỹ thuật

```
 ┌─────────┐  ┌───────────────┐  ┌────────────┐
 │   POS   │  │ Màn hình Khách│  │  Quản lý   │
 └────┬────┘  └───────┬───────┘  └─────┬──────┘
      └──── Web app React (PWA), 1 codebase ───┘
                      │ HTTPS (REST) + WebSocket
 ┌────────────────────▼────────── CLOUDFLARE ──────────────┐
 │  Worker "pos-app" (Hono): frontend + /api + /webhooks   │
 │     │                 │                    │            │
 │  ┌──▼───┐   ┌─────────▼────────┐   ┌───────▼────┐       │
 │  │  D1  │   │ Durable Object   │   │ R2 (ảnh,   │       │
 │  │(SQL) │   │ StoreHub: realtime│  │  sao lưu)  │       │
 │  └──────┘   │ số thứ tự, in    │   └────────────┘       │
 │             └─────────┬────────┘                        │
 └──────▲────────────────┼─────────────────────────────────┘
  webhook│                │ WebSocket (lệnh in)
 ┌──────┴──────┐  ┌──────▼───────────┐
 │ SePay       │  │ Print Bridge     │ (chạy ở máy tại quán,
 │ (báo có NH) │  │ ESC/POS → máy in │  tự kết nối ra cloud)
 └─────────────┘  └──────────────────┘
         ┌───────────────┐
         │  Zalo OA API  │ (giai đoạn sau, khi 200+ khách)
         └───────────────┘
```

| Thành phần | Công nghệ | Lý do |
| :---- | :---- | :---- |
| Frontend | **React + TypeScript + Vite, PWA**, 1 codebase cho 4 màn hình | Không cần app di động, tiết kiệm công |
| Giao diện | **Tailwind CSS v3.4** + CSS variables; font Be Vietnam Pro + Lexend tự host | Nhẹ, chạy trên mọi thiết bị phổ biến từ Chrome 87 / Safari 14.5 (máy cấu hình thấp) |
| Thư viện frontend | Zustand (state), TanStack Query (Quản lý), Dexie (offline), wouter (router), react-virtual (danh sách dài), qrcode-generator | Chọn thư viện nhỏ; chi tiết tại [design-system/02-tech-stack.md](design-system/02-tech-stack.md) |
| Hạ tầng | **Cloudflare** (Workers Paid ~$5/tháng) | Không cần thuê máy chủ; chi tiết [backend/](backend/README.md) |
| Backend | **Cloudflare Workers + Hono** (TypeScript) | Nhẹ, viết riêng cho Workers |
| Realtime | **Durable Objects** (WebSocket), mỗi quán 1 object | Thay Socket.IO; còn cấp số thứ tự và giữ hàng đợi in |
| CSDL | **Cloudflare D1** (SQLite) + Drizzle ORM; ghi nguyên tử bằng batch | Giao dịch tiền nhất quán; dữ liệu 1 quán rất nhỏ |
| Lưu file | **Cloudflare R2** | Ảnh chứng từ, sao lưu hằng đêm |
| Báo có ngân hàng | **SePay** (webhook) | Tự xác nhận chuyển khoản |
| Offline | IndexedDB (Dexie) + hàng đợi đồng bộ ở POS | Mất mạng vẫn bán được (tiền mặt) |
| In | Print Bridge (Node, tại quán) → máy in nhiệt LAN/USB | Rẻ, phổ biến, in được từ mọi thiết bị |
| Zalo OA | API Zalo OA (gói Tăng trưởng ~208k/tháng) | Gửi tin tự động cho khách |

## 6\. Mô hình dữ liệu

```
Store(id, name, address, phone, tax_rate, wifi_note)
Staff(id, name, role[owner|staff], pin_hash, active)
Area(id, name)
Table(id, area_id, name, seats)
Category(id, name, sort)
Station(id, name)                                -- trạm bếp (chặt, nấu cơm/bún)

-- Menu & đơn vị bán
MenuItem(id, category_id, station_id, name, default_unit_id, available, image)
MenuItemUnit(id, item_id, unit_name, price, conversion_to_stock)
  -- unit_name: "con", "nửa con", "1/4 con", "phần", "lạng", "ký"
  -- conversion_to_stock: hệ số quy đổi về đơn vị tồn kho
ChannelPrice(unit_id, source, price)             -- giá riêng Grab/Shopee theo đơn vị
OptionGroup(id, name, multi)
Option(id, group_id, name, extra_price)
MenuItemOptionGroup(item_id, group_id)

-- Kho thành phẩm
FinishedProduct(id, item_id, stock_unit, stock_qty, low_threshold)
StockLog(id, product_id, type[in|out|adjust], qty, reason, staff_id, created_at)
StockCheck(id, shift_id, product_id, pos_qty, actual_qty, variance, variance_pct)
  -- pos_qty: tồn theo POS (đầu ca + nhập − bán)
  -- actual_qty: tồn thực tế (NV cân cuối ca)
  -- variance: pos_qty − actual_qty (dương = hao hụt, âm = dư)
  -- variance_pct: variance / (tổng nhập trong ca) × 100

-- Kho nguyên liệu (đơn giản)
Ingredient(id, name, unit, stock, low_threshold)

-- Khách hàng & Tích điểm
Customer(id, phone, name?, birthday?, zalo_oa_id?,
         total_points, used_points, visit_count,
         last_visit_at, created_at)
  -- phone: SĐT (unique), dùng để tra cứu tại quầy
  -- zalo_oa_id: ID follower trên Zalo OA (null nếu chưa follow)
  -- total_points: tổng điểm đã tích (không trừ khi dùng)
  -- used_points: tổng điểm đã đổi
  -- available_points = total_points - used_points
PointLog(id, customer_id, order_id?, type[earn|redeem|expire|bonus],
         points, balance_after, created_at)
  -- earn: cộng điểm khi mua (10.000₫ = 1 điểm)
  -- redeem: đổi điểm giảm giá (100 điểm = 10.000₫)
  -- expire: hết hạn sau 12 tháng không giao dịch
  -- bonus: thưởng mốc (lần thứ 5, 10, 20)
MilestoneReward(id, visit_count, reward_type[percent|item], value, description)
  -- visit_count=5: giảm 10%
  -- visit_count=10: giảm 15%
  -- visit_count=20: tặng 1 phần cơm

-- Đơn hàng
Order(id, code, type[quick|table|preorder|delivery], source,
      table_id?,               -- bàn (khi mở bàn trả sau)
      customer_id?,            -- khách hàng (nếu có tích điểm)
      customer_name?, phone?, address?,
      pickup_at?,              -- giờ hẹn lấy (đơn đặt trước)
      deposit?,                -- tiền cọc (đơn đặt trước)
      is_dine_in?,             -- ăn tại chỗ (đơn bán nhanh)
      queue_no?,
      status[new|paid|ready|completed|void],
      staff_id, created_at, ready_at?, closed_at)
OrderItem(id, order_id, item_id, unit_id, qty, unit_price, options_json, note,
          status[new|preparing|ready|served|void], void_reason?,
          stock_deducted)
Payment(id, order_id, method[cash|qr|card], amount, received, change,
        bank_ref?, is_deposit,
        points_redeemed?)      -- số điểm đã dùng cho thanh toán này
Discount(id, order_id, type[percent|amount|points|milestone], value, staff_id)
PrintJob(id, order_id, type[receipt|kitchen], status[pending|done|error], tries)
Shift(id, staff_id, opened_at, opening_cash, closed_at, expected_cash, counted_cash)
```

**Lưu ý:**
- Giá món và tùy chọn được **chụp lại vào OrderItem** khi bán, để đổi giá menu không làm sai hóa đơn cũ.
- `MenuItemUnit.conversion_to_stock` liên kết đơn vị bán với kho thành phẩm: bán 1 "nửa con" tự động trừ 0.5 khỏi `FinishedProduct.stock_qty`.
- `Order.type` đổi từ `channel` (5 kênh) sang 4 loại đơn giản: `quick` (bán nhanh, 95%), `table` (mở bàn), `preorder`, `delivery`. Ăn tại chỗ dùng `is_dine_in` flag trên đơn `quick`.
- `Customer.phone` là khóa tra cứu chính tại quầy. Tên + ngày sinh thu sau qua Zalo OA.
- `StockCheck` ghi lại kiểm kê cuối ca. Khi chốt ca, NV cân từng loại thành phẩm → nhập `actual_qty` → hệ thống tính `variance` (hao hụt). Tồn kho POS được reset về `actual_qty` sau khi chốt ca.

## 7\. Lộ trình

Triển khai đầy đủ trong **1 bản duy nhất**, không chia giai đoạn.

| Nhóm tính năng | Nội dung | Ước lượng |
| :---- | :---- | :---- |
| **Bán hàng (lõi)** | Menu (đơn vị bán, giá theo đơn vị), POS 1 luồng bán nhanh + mở bàn + đặt trước + giao hàng, sơ đồ bàn, kho thành phẩm (nhập/trừ/cảnh báo), thanh toán tiền mặt + VietQR tự xác nhận, in ngầm (hóa đơn + phiếu bếp) | 5–6 tuần |
| **Khách hàng** | Tích điểm (SĐT, cộng/đổi điểm, mốc thưởng), báo cáo khách hàng, QR Zalo OA trên màn khách | 2 tuần |
| **Vận hành** | Chốt ca, báo cáo (doanh thu + thành phẩm + khách hàng), kho nguyên liệu đơn giản, offline, chuyển bàn | 2–3 tuần |
| **Màn hình khách** | Màn phụ tại quầy (đồng bộ POS, QR Zalo OA, hiện điểm), bảng gọi số (TV) | 1 tuần |
| **Tổng** | | **10–12 tuần** |

### Mở rộng sau

Khách quét QR tự gọi món, **màn hình bếp KDS tablet** (specs tại [KDS.md](KDS.md)), định lượng kho (trừ nguyên liệu theo công thức — bảng RECIPE ở [ingredients.md](features/ingredients.md)), gộp/tách bill, tích hợp API Grab/Shopee, hóa đơn điện tử, Zalo OA API tự động (gói Tăng trưởng), nhắn Zalo nhắc đơn đặt trước, giao tự ship + COD (người giao thu hộ), cân điện tử kết nối POS (tự đọc khối lượng thực tế, giảm hao hụt).

## 8\. Câu hỏi còn mở

1. ~~Bếp dùng tablet (KDS) hay máy in phiếu bếp?~~ → **Đã quyết định: phiếu in bếp.** KDS để phiên bản sau ([KDS.md](KDS.md)).
2. Tài khoản ngân hàng nào để tạo VietQR và kết nối báo có?
3. Thành phẩm quản lý theo **con** hay **ký** (hay cả hai tùy loại)?
4. Có bao nhiêu loại thành phẩm chính (vịt quay, gà quay, heo quay, sườn quay…)?
5. Đơn đặt trước có cần **bắt buộc đặt cọc** không, hay tùy NV quyết định?
6. Quán có bao nhiêu bàn, có chia khu vực không?
7. Có cần **hóa đơn điện tử (VAT)** không?
8. Zalo OA đã tạo chưa? Dùng gói nào (Cơ bản miễn phí hay Tăng trưởng)?
