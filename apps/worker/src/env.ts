/** Binding Cloudflare (backend/01 ARC-02) + biến môi trường. */
import type { BaseRole, PermMatrix } from '@pos/shared';
import type { DB } from './db/client';

export interface Env {
  DB: D1Database;
  STORE_HUB: DurableObjectNamespace;
  FILES: R2Bucket;
  ASSETS: Fetcher;
  RL_PIN: RateLimit;
  RL_HOOK: RateLimit;
  APP_ENV: 'development' | 'staging' | 'production';
  /** Secret (wrangler secret put). */
  PIN_PEPPER: string;
  SEPAY_API_KEY: string;
  /** SEC-04: quán dùng cho đăng nhập Quản lý chỉ bằng PIN (tùy chọn; mặc định lấy quán duy nhất trong database). */
  STORE_ID?: string;
  /** DB-09 sao lưu D1 → R2 (tùy chọn; thiếu thì bỏ qua). */
  BACKUP_ACCOUNT_ID?: string;
  BACKUP_API_TOKEN?: string;
  BACKUP_DB_ID?: string;
}

export interface DeviceCtx {
  id: string;
  store_id: string;
  kind: 'pos' | 'display' | 'manage' | 'print_bridge';
  name: string;
  offline_salt: string;
}

export interface SessionCtx {
  token_hash: string;
  staff_id: string;
  staff_name: string;
  role_id: string;
  base: BaseRole | 'none';
  perms: PermMatrix;
}

/** API-07: bối cảnh mỗi request lấy từ phiên, không nhận từ body. */
export interface Vars {
  db: DB;
  device: DeviceCtx;
  session: SessionCtx;
  /** Người duyệt (SEC-08) nếu request kèm X-Approver-Token hợp lệ. */
  approver: { id: string; name: string } | null;
}

export type AppEnv = { Bindings: Env; Variables: Vars };
