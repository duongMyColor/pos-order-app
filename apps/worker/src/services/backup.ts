/**
 * DB-09 — Sao lưu: cron 0:00 giờ VN xuất toàn bộ D1 qua Cloudflare API vào R2 `backups/YYYY-MM-DD.sql`, giữ 90 ngày.
 * Cần secret (wrangler secret put): BACKUP_ACCOUNT_ID, BACKUP_API_TOKEN (quyền D1:Edit), BACKUP_DB_ID.
 * Thiếu secret (VD chạy dev) → bỏ qua, không lỗi.
 */
import type { Env } from '../env';

const KEEP_DAYS = 90;
const API = 'https://api.cloudflare.com/client/v4';

export async function backupD1(env: Env, day: string): Promise<'skipped' | 'done' | 'exists'> {
  const { BACKUP_ACCOUNT_ID: acct, BACKUP_API_TOKEN: token, BACKUP_DB_ID: dbId } = env;
  if (!acct || !token || !dbId) {
    console.warn('DB-09: chưa cấu hình secret sao lưu, bỏ qua');
    return 'skipped';
  }
  const key = `backups/${day}.sql`;
  if (await env.FILES.head(key)) return 'exists';
  const url = `${API}/accounts/${acct}/d1/database/${dbId}/export`;
  const headers = { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' };
  // Export là thao tác dài: gọi lại với bookmark tới khi có signed_url.
  let bookmark: string | undefined;
  let signedUrl: string | undefined;
  for (let i = 0; i < 30 && !signedUrl; i++) {
    const res = await fetch(url, { method: 'POST', headers, body: JSON.stringify({ output_format: 'polling', ...(bookmark ? { current_bookmark: bookmark } : {}) }) });
    const j = (await res.json()) as { success: boolean; result?: { at_bookmark?: string; status?: string; error?: string; result?: { signed_url?: string } }; errors?: unknown };
    if (!j.success || j.result?.status === 'error') throw new Error(`D1 export lỗi: ${JSON.stringify(j.errors ?? j.result?.error)}`);
    bookmark = j.result?.at_bookmark ?? bookmark;
    signedUrl = j.result?.result?.signed_url;
    if (!signedUrl) await new Promise((r) => setTimeout(r, 2000));
  }
  if (!signedUrl) throw new Error('D1 export quá lâu');
  const dump = await fetch(signedUrl);
  if (!dump.ok || !dump.body) throw new Error(`Tải bản export lỗi ${dump.status}`);
  await env.FILES.put(key, dump.body, { httpMetadata: { contentType: 'application/sql' } });
  // Giữ 90 ngày.
  const cutoff = new Date(Date.parse(`${day}T00:00:00Z`) - KEEP_DAYS * 86_400_000).toISOString().slice(0, 10);
  const list = await env.FILES.list({ prefix: 'backups/' });
  const old = list.objects.map((o) => o.key).filter((k) => k.slice(8, 18) < cutoff);
  if (old.length) await env.FILES.delete(old);
  return 'done';
}
