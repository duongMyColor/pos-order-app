# 01 · Kiến trúc

> Status: **Approved** | Version: 0.3 | Cập nhật: 12/12/2026 | Mục lục: [README](README.md)

## Sơ đồ

**ARC-01 — Toàn bộ hệ thống:**

```
        TẠI QUÁN                                   CLOUDFLARE
┌──────────────────────┐          ┌──────────────────────────────────────────┐
│ POS (PWA)            │──HTTPS──►│  Worker "pos-app"  (1 Worker duy nhất)   │
│  └ IndexedDB outbox  │◄──WSS───►│  ├ Static Assets: pos / display / manage │
│ Màn hình khách (PWA) │◄──WSS───►│  ├ /api/v1/*   API (Hono)                │
│                      │          │  ├ /ws/*       → Durable Object          │
│ Print Bridge (Node)  │◄──WSS───►│  └ /webhooks/* SePay                     │
│  └ Máy in 80mm (LAN) │          │                                          │
└──────────────────────┘          │  Durable Object "StoreHub" (1 / quán)    │
                                  │   realtime, số thứ tự, hàng đợi in       │
┌──────────────────────┐          │                                          │
│ Điện thoại chủ / QL  │──HTTPS──►│  D1  "pos-db"     dữ liệu nghiệp vụ      │
│ (Quản lý, PWA)       │◄──WSS───►│  R2  "pos-files"  ảnh chứng từ, backup   │
└──────────────────────┘          │  Cron Triggers    việc định kỳ           │
                                  │  Rate Limiting    chống dò PIN, spam     │
          SePay ──webhook────────►│                                          │
                                  └──────────────────────────────────────────┘
```

## Thành phần Cloudflare

**ARC-02 — Vai trò từng dịch vụ:**

| Dịch vụ | Binding | Dùng cho |
|---------|---------|----------|
| **Workers** | — | API REST, phục vụ file frontend, nhận webhook. 1 Worker cho cả frontend và backend, giống dự án mẫu |
| **Workers Static Assets** | `ASSETS` | 3 ứng dụng frontend (Vite build): `/pos`, `/display`, `/manage` |
| **D1** | `DB` | Toàn bộ dữ liệu nghiệp vụ ([10](10-database-d1.md)) |
| **Durable Objects** | `STORE_HUB` | Mỗi quán 1 object: giữ kết nối WebSocket, phát sự kiện realtime, cấp số thứ tự, hàng đợi in ([05](05-realtime.md)) |
| **R2** | `FILES` | Ảnh phiếu giao thịt, ảnh chứng từ chi; file sao lưu hằng đêm |
| **Cron Triggers** | — | Hết hạn điểm, nhắc đơn hẹn, tổng hợp báo cáo ngày, sao lưu |
| **Rate Limiting** | `RL_PIN`, `RL_HOOK` | Giới hạn số lần nhập PIN, chặn spam webhook |

**ARC-03 — Không dùng:** máy chủ Node riêng, Redis, PostgreSQL ngoài, Socket.IO. Không cần, vì Durable Object đã làm thay phần realtime và khóa tuần tự.

## Luồng chính

**ARC-04 — Bán nhanh, trả tiền mặt (có mạng):**
1. POS gửi `POST /api/v1/orders`, kèm `Idempotency-Key` = id đơn do POS tạo ([API-05](03-api-conventions.md)).
2. Worker kiểm tra quyền, lấy số thứ tự từ StoreHub, rồi ghi D1 trong **1 batch nguyên tử**: đơn + món + thanh toán + trừ kho + cộng điểm + nhật ký.
3. Worker báo StoreHub → StoreHub phát `order.paid` tới màn khách và Quản lý, và đẩy lệnh in tới Print Bridge.
4. POS nhận phản hồi rồi về màn bán. In chạy ngầm, POS không chờ ([CMP-P-22](../design-system/11-components-pos.md)).

**ARC-05 — Thanh toán QR:** POS hiện VietQR có mã đơn trên màn khách → khách chuyển → NV nghe loa/app báo, bấm **"Đã nhận đủ"** → POS gửi đơn như ARC-04. SePay gọi webhook → Worker lưu giao dịch, khớp với đơn để **đối soát**; QR đã xác nhận mà không có tiền khớp thì báo Quản lý ([07](07-payment-webhook.md)).

**ARC-06 — Mất mạng:** POS lưu đơn vào hàng đợi IndexedDB và vẫn bán tiền mặt. Có mạng lại thì gửi lần lượt; server bỏ qua đơn đã nhận nhờ `Idempotency-Key` ([06](06-offline-sync.md)).

**ARC-07 — Múi giờ:** server lưu thời gian dạng UTC. "Ngày kinh doanh", ca, báo cáo ngày đều tính theo **Asia/Ho_Chi_Minh** (UTC+7).

## Lịch sử thay đổi

| Version | Ngày | Nội dung |
|---------|------|----------|
| 0.1 | 12/12/2026 | Bản nháp đầu |
| 0.2 | 12/12/2026 | Chủ dự án duyệt BE1–BE6; tách database thành trên máy (09) và D1 (10) |
| 0.3 | 12/12/2026 | Chủ dự án chốt: NV bấm "Đã nhận đủ" để xác nhận QR; webhook dùng để đối soát |
