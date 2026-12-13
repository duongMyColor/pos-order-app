# Hướng dẫn chạy Quán Quay POS trên máy (môi trường dev)

Tài liệu này hướng dẫn chạy toàn bộ hệ thống **trên máy cá nhân** để thử và phát triển. Chưa bao gồm việc đưa lên Cloudflare thật.

Hệ thống gồm 3 phần:

| Phần | Thư mục | Vai trò |
|------|---------|---------|
| Backend | `apps/worker` | API, database D1, realtime, lưu ảnh R2 (chạy giả lập trên máy bằng `wrangler dev`) |
| Giao diện web | `apps/web` | 3 ứng dụng: POS bán hàng, màn hình khách, Quản lý |
| Print Bridge | `apps/print-bridge` | Cầu nối máy in nhiệt (không bắt buộc) |

---

## 1. Chuẩn bị (làm 1 lần)

1. Cài **Node.js 20.19 trở lên** (khuyên dùng Node 22). Kiểm tra:
   ```
   node -v
   ```
2. Mở terminal tại thư mục dự án và cài thư viện:
   ```
   cd "d:\PROJECT OF DUONG\pos-order-app"
   npm install
   ```
3. Tạo file cấu hình dev cho backend (nếu chưa có):
   ```
   cd apps\worker
   copy .dev.vars.example .dev.vars
   ```
   > `.dev.vars` chỉ dùng trên máy, **không commit** lên git.

---

## 2. Tạo database mẫu

Chạy lần đầu, hoặc mỗi khi muốn xóa sạch dữ liệu để thử lại từ đầu:

```
cd "d:\PROJECT OF DUONG\pos-order-app\apps\worker"
npm run db:reset:local
```

Lệnh này xóa database cục bộ, tạo lại bảng và nạp dữ liệu mẫu (quán mẫu, menu, nhân viên).

> Phải **tắt backend** (bước 3) trước khi reset, nếu không sẽ gặp lỗi `EBUSY`.

---

## 3. Chạy hệ thống (mở 2 terminal, giữ chạy song song)

**Terminal 1: Backend** (cổng 8787)
```
cd "d:\PROJECT OF DUONG\pos-order-app"
npm run dev
```
Chạy đúng khi thấy dòng:
```
[wrangler:info] Ready on http://127.0.0.1:8787
```
Dòng `[WARNING] Scheduled Workers are not automatically triggered...` chỉ là cảnh báo, bỏ qua được (xem mục 7).

**Terminal 2: Giao diện web** (cổng 5173)
```
cd "d:\PROJECT OF DUONG\pos-order-app"
npm run dev:web
```
Chạy đúng khi thấy `Local: http://localhost:5173/`.

---

## 4. Mở ứng dụng trên trình duyệt

| Ứng dụng | Địa chỉ |
|----------|---------|
| Máy bán hàng (POS) | http://localhost:5173/pos/ |
| Màn hình khách | http://localhost:5173/display/ |
| Quản lý | http://localhost:5173/manage/ |

---

## 5. Đăng nhập Quản lý và ghép thiết bị

**Quản lý (`/manage/`) không cần mã ghép**: mở trang là thấy ô nhập PIN, nhập PIN Chủ hoặc Quản lý là vào. PIN của nhân viên thường sẽ báo "PIN không đúng".

**POS và Màn hình khách** lần đầu mở sẽ hỏi **mã ghép 6 số**. Cách lấy mã: vào **Quản lý → Thiết bị → Thêm thiết bị**, hoặc mở **Terminal 3**:

```
cd "d:\PROJECT OF DUONG\pos-order-app\apps\worker"
npm run pair:code -- pos "Máy quầy"
npm run pair:code -- display "Màn khách"
```

Mỗi lệnh in ra một mã, ví dụ `Mã ghép (pos · Máy quầy): 482913`. Nhập mã vào đúng trang tương ứng. Mã hết hạn sau vài phút; hết hạn thì tạo mã mới.

> Sau mỗi lần `db:reset:local`, máy POS và màn khách phải ghép lại; Quản lý chỉ cần nhập lại PIN.

---

## 6. Tài khoản mẫu

PIN dưới đây **chỉ có trong dữ liệu mẫu trên máy**, không dùng cho quán thật.

| Nhân viên | Vai trò | PIN |
|-----------|---------|-----|
| Chủ quán | Chủ | `27394` |
| Lan (QL) | Quản lý | `58162` |
| Hà | Nhân viên bán hàng | `40817` |
| Tùng (quay) | Thợ quay | `61503` |
| Bình (chặt) | Thợ chặt (không đăng nhập) | — |

**Thử nhanh một vòng bán hàng:**
1. Mở **Quản lý**, nhập PIN Chủ hoặc Quản lý → mở ca.
2. Mở **POS**, đăng nhập PIN `40817` (Hà) → bán vài đơn, thanh toán tiền mặt / QR.
3. Để **Màn hình khách** mở bên cạnh để thấy giỏ hàng và số thứ tự cập nhật ngay.

---

### Nạp dữ liệu vận hành mẫu (tùy chọn)

Dữ liệu mẫu ở bước 2 chỉ có menu, nhân viên, bàn (tồn kho = 0, chưa có đơn). Để có ngay một ngày bán hàng mẫu, **khi backend đang chạy**, mở terminal khác:

```
cd "d:\PROJECT OF DUONG\pos-order-app\apps\worker"
npm run db:demo
```

Lệnh này đi qua API thật nên kho, két, sổ sách, nhật ký đều khớp, và tạo cho **hôm nay**:
- Nhập lò vịt, gà, heo, sườn; mở ca sáng (đầu ca 1.000.000, thu ngân Hà) nếu chưa có ca
- Chấm công vào ca cho Hà, Tùng, Bình
- 5 khách thành viên, 12 đơn bán nhanh (tiền mặt + QR), 3 bàn (1 đã thanh toán, 2 đang ăn)
- 2 đơn hẹn (1 có cọc), 2 đơn GrabFood / ShopeeFood
- Phiếu chi đá cây (xong), phiếu chi than 400.000 (**chờ duyệt**: vào Quản lý → Chờ duyệt để thử)
- Mua nguyên liệu, mua vịt sống ghi nợ trại

Chạy lại lệnh thì có thêm một lượt bán nữa. Lệnh tự ghép một thiết bị tên "Máy nạp dữ liệu mẫu" (thấy trong Quản lý → Thiết bị). Muốn xóa hết: `npm run db:reset:local` (tắt backend trước).

---

## 7. Thử các việc chạy theo giờ (cron)

Khi chạy trên máy, các việc chạy tự động theo giờ (nhắc đơn hẹn, chốt cuối ngày, hết hạn yêu cầu duyệt, sao lưu) **không tự chạy**. Muốn thử, gọi tay:

```
curl "http://127.0.0.1:8787/cdn-cgi/local/scheduled?cron=*/5+*+*+*+*"
curl "http://127.0.0.1:8787/cdn-cgi/local/scheduled?cron=0+17+*+*+*"
```

- `*/5 * * * *`: chạy mỗi 5 phút (nhắc đơn hẹn, hết hạn duyệt).
- `0 17 * * *`: chạy cuối ngày (17:00 UTC = 0:00 giờ Việt Nam).

---

## 8. Máy in nhiệt (không bắt buộc)

```
cd "d:\PROJECT OF DUONG\pos-order-app\apps\print-bridge"
copy config.example.json config.json
```
Sửa `config.json` theo máy in, rồi tạo mã ghép loại `print_bridge` (ở Terminal 3 hoặc trong Quản lý → Thiết bị):
```
cd "d:\PROJECT OF DUONG\pos-order-app\apps\worker"
npm run pair:code -- print_bridge "Máy in quầy"
```
Quay lại thư mục `apps\print-bridge`:
```
npm run pair        (nhập mã ghép vừa tạo)
npm run test-print  (in thử)
npm start           (chạy cầu nối)
```

---

## 9. Kiểm tra code

Chạy tại thư mục gốc dự án:

```
npm run typecheck     # kiểm tra kiểu TypeScript toàn bộ
npm test              # chạy unit test
npm run build         # build giao diện web
```

---

## 10. Lỗi thường gặp

| Hiện tượng | Nguyên nhân / cách xử lý |
|------------|--------------------------|
| Trang web báo lỗi mạng, không đăng nhập được | Terminal 1 (backend) chưa chạy hoặc đã tắt |
| `EBUSY` khi `db:reset:local` | Backend vẫn đang chạy → nhấn `Ctrl+C` ở Terminal 1 rồi reset lại |
| `Thiếu PIN_PEPPER trong .dev.vars` | Chưa tạo `.dev.vars` → làm bước 1.3 |
| Mã ghép báo sai / hết hạn | Tạo mã mới; mã chỉ dùng 1 lần và có hạn vài phút |
| Đăng nhập PIN bị khóa tạm | POS: sai PIN 5 lần → khóa 5 phút. Quản lý: sai 20 lần trong 15 phút → khóa đăng nhập Quản lý 15 phút. Chờ rồi thử lại (hoặc `db:reset:local`) |
| Sau khi reset database, app vẫn hiện dữ liệu cũ | Trình duyệt còn dữ liệu offline cũ → xóa dữ liệu trang (DevTools → Application → Clear site data) rồi ghép lại |
| Cổng 8787 hoặc 5173 đã bị dùng | Có một bản đang chạy ở terminal khác → tắt bản đó |

**Tắt hệ thống:** nhấn `Ctrl+C` ở Terminal 1 và Terminal 2.
