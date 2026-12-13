/**
 * Tạo mã ghép 6 số cho THIẾT BỊ ĐẦU TIÊN của quán (SEC-01): lúc đó chưa có máy nào đăng nhập
 * để vào Quản lý → "Thêm thiết bị". Các máy sau tạo mã trong Quản lý.
 *   npm run pair:code -- <kind> "<tên máy>" [--remote]      kind: pos | display | print_bridge
 * Quản lý (/manage) không cần mã ghép — chỉ nhập PIN Chủ/QL (SEC-04).
 */
import { execSync } from 'node:child_process';
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { PAIRING_CODE_MINUTES, randomDigits } from '@pos/shared';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2);
const remote = args.includes('--remote');
const [kind = 'pos', name = 'Máy quầy'] = args.filter((a) => !a.startsWith('--'));
if (!['pos', 'display', 'print_bridge'].includes(kind)) throw new Error('kind không hợp lệ (pos | display | print_bridge). Quản lý không cần mã ghép.');
const storeId = process.env.STORE_ID ?? '01938a00-0000-7000-8000-000000000001';
const code = randomDigits(6);
const t = Date.now();
const q = (v: string) => `'${v.replace(/'/g, "''")}'`;
const sqlText = `INSERT INTO pairing_codes (code, store_id, kind, name, created_by, expires_at, created_at, updated_at) VALUES (${q(code)}, ${q(storeId)}, ${q(kind)}, ${q(name)}, 'cli', ${t + PAIRING_CODE_MINUTES * 60_000}, ${t}, ${t});`;
const tmp = join(root, '.wrangler', 'tmp-pairing.sql');
mkdirSync(dirname(tmp), { recursive: true });
writeFileSync(tmp, sqlText);
try {
  execSync(`npx wrangler d1 execute pos-db ${remote ? '--remote' : '--local'} --file="${tmp}"`, { cwd: root, stdio: 'ignore' });
} finally {
  rmSync(tmp, { force: true });
}
console.log(`Mã ghép (${kind} · ${name}): ${code} — hết hạn sau ${PAIRING_CODE_MINUTES} phút`);
