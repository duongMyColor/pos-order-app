/** DB-11: xóa D1 cục bộ (.wrangler/state) → migrate → sinh seed → nạp seed. */
import { execSync } from 'node:child_process';
import { rmSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const run = (cmd: string) => execSync(cmd, { cwd: root, stdio: 'inherit' });

rmSync(join(root, '.wrangler', 'state'), { recursive: true, force: true });
run('npx wrangler d1 migrations apply pos-db --local');
run('npx tsx scripts/gen-seed.ts');
run('npx wrangler d1 execute pos-db --local --file=seed/seed.sql');
console.log('Đã đặt lại D1 cục bộ.');
