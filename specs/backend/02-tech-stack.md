# 02 · Công nghệ Backend & Cấu hình Cloudflare

> Status: **Approved** | Version: 0.2 | Cập nhật: 12/12/2026 | Mục lục: [README](README.md)

## Công nghệ

**BTECH-01 — Danh sách:**

| Hạng mục | Chọn dùng | Lý do |
|----------|-----------|-------|
| Runtime | **Cloudflare Workers**, `nodejs_compat` | Như dự án mẫu |
| Framework API | **Hono** (BE2) | ~14 KB, viết cho Workers, có middleware và kiểm tra dữ liệu |
| Ngôn ngữ | **TypeScript** (strict) | Dùng chung kiểu dữ liệu với frontend |
| Kiểm tra dữ liệu vào | **Zod** + `@hono/zod-validator` | Schema đặt ở `packages/shared`, frontend dùng lại |
| Database | **D1** (BE1) | Xem [10](10-database-d1.md) |
| Truy vấn DB | **Drizzle ORM** (`drizzle-orm/d1`) + **drizzle-kit** sinh file SQL migration | Nhẹ, đúng kiểu dữ liệu, ra SQL thuần, áp dụng bằng `wrangler d1 migrations` như dự án mẫu |
| Realtime | **Durable Objects** + WebSocket Hibernation API | Thay Socket.IO; object "ngủ" khi không có tin, không tốn CPU |
| Băm PIN | **Web Crypto PBKDF2-SHA256** (có sẵn trong Workers) | Không cần thư viện |
| ID | **UUIDv7** (sắp theo thời gian), POS tự tạo được khi offline | — |
| Kiểu Cloudflare | `wrangler types` sinh `worker-configuration.d.ts` | Như dự án mẫu (`cf:typegen`) |
| Kiểm thử | **Vitest** + `@cloudflare/vitest-pool-workers` | Chạy test trong môi trường Workers thật, có D1 và DO cục bộ |
| Print Bridge | **Node.js 20** + `node-thermal-printer` (ESC/POS) | Chạy tại quán ([08](08-print-bridge.md)) |

**BTECH-02 — Không dùng:** NestJS, Express, Socket.IO, Prisma (engine nặng, không hợp Workers), thư viện bcrypt native, bất kỳ thư viện nào cần hệ thống file hoặc tiến trình chạy lâu.

## Cấu trúc repo

**BTECH-03 — Monorepo npm workspaces:**

```
pos-order-app/
  apps/
    web/                  # Frontend Vite + React + Tailwind (3 entry: pos, display, manage)
    worker/               # Backend Cloudflare Worker
      src/
        index.ts          # Hono app: /api/v1, /ws, /webhooks + fallback ASSETS
        routes/           # 1 file / module (orders, menu, stock, shift, ...)
        services/         # Nghiệp vụ thuần (tính tiền, KM, điểm, kho) — test được riêng
        db/schema.ts      # Drizzle schema
        do/store-hub.ts   # Durable Object StoreHub
        cron/             # Việc định kỳ
        middleware/       # auth, quyền, idempotency, lỗi, log
      migrations/         # 0001_init.sql, ... (drizzle-kit sinh, wrangler áp dụng)
      wrangler.jsonc
      worker-configuration.d.ts
    print-bridge/         # Node.js, chạy trên máy tại quán
  packages/
    shared/               # Zod schema, kiểu dữ liệu, hằng số nghiệp vụ, hàm tính tiền dùng chung
  specs/
```

**BTECH-04 — Logic tính tiền dùng chung:** tính tổng, khuyến mãi, điểm, quy đổi đơn vị nằm ở `packages/shared`. POS dùng để hiển thị và bán offline; server **tính lại** để kiểm tra. Nếu lệch thì server từ chối và ghi nhật ký.

## Cấu hình `wrangler.jsonc`

**BTECH-05 — Mẫu cấu hình** (theo dự án mẫu, bổ sung DO, R2, cron, rate limit, môi trường):

```jsonc
{
  "$schema": "node_modules/wrangler/config-schema.json",
  "name": "pos-app",
  "main": "src/index.ts",
  "compatibility_date": "2026-12-01",
  "compatibility_flags": ["nodejs_compat"],
  "assets": {
    "directory": "../web/dist",
    "binding": "ASSETS",
    "not_found_handling": "single-page-application",
    "run_worker_first": ["/api/*", "/ws/*", "/webhooks/*"]
  },
  "d1_databases": [
    { "binding": "DB", "database_name": "pos-db", "database_id": "<điền khi tạo>", "migrations_dir": "migrations" }
  ],
  "durable_objects": { "bindings": [{ "name": "STORE_HUB", "class_name": "StoreHub" }] },
  "migrations": [{ "tag": "v1", "new_sqlite_classes": ["StoreHub"] }],
  "r2_buckets": [{ "binding": "FILES", "bucket_name": "pos-files" }],
  "ratelimits": [
    { "name": "RL_PIN",  "namespace_id": "1001", "simple": { "limit": 10,  "period": 60 } },
    { "name": "RL_HOOK", "namespace_id": "1002", "simple": { "limit": 120, "period": 60 } }
  ],
  "triggers": { "crons": ["*/5 * * * *", "0 17 * * *"] },  // 5 phút: nhắc đơn hẹn; 17:00 UTC = 0:00 VN: việc cuối ngày
  "vars": { "APP_ENV": "production", "TZ_BUSINESS": "Asia/Ho_Chi_Minh" },
  "observability": { "enabled": true },
  "env": {
    "staging": { "name": "pos-app-staging" /* D1, R2 riêng cho staging */ }
  }
}
```

- `account_id` **không ghi vào file**. Đọc từ biến môi trường `CLOUDFLARE_ACCOUNT_ID` trong `.env` (đã gitignore), giống cách dự án mẫu dùng `dotenv`.
- Secret (`SEPAY_API_KEY`, `PIN_PEPPER`, `PRINT_BRIDGE_SECRET`…) đặt bằng `wrangler secret put`; khi dev dùng `.dev.vars` (gitignore).

**BTECH-06 — Lệnh npm** (theo dự án mẫu):

| Lệnh | Việc |
|------|------|
| `dev` | Vite (web) + `wrangler dev` (worker) với D1, DO, R2 chạy cục bộ |
| `cf:typegen` | `wrangler types` |
| `db:generate` | `drizzle-kit generate` → file SQL mới trong `migrations/` |
| `db:migrate:local` | `wrangler d1 migrations apply pos-db --local` |
| `db:seed:local` | Nạp dữ liệu mẫu vào D1 cục bộ ([DB-11](10-database-d1.md)) |
| `db:reset:local` | Xóa D1 cục bộ, migrate + seed lại |
| `db:migrate:remote` | `dotenv -e .env -- wrangler d1 migrations apply pos-db --remote` |
| `cf:deploy` | Build web → `dotenv -e .env -- wrangler deploy` |
| `cf:deploy:staging` | Như trên, thêm `--env staging` |
| `test` | Vitest (pool Workers) |

## Lịch sử thay đổi

| Version | Ngày | Nội dung |
|---------|------|----------|
| 0.1 | 12/12/2026 | Bản nháp đầu |
| 0.2 | 12/12/2026 | Chủ dự án duyệt BE1–BE6; tách database thành trên máy (09) và D1 (10) |
