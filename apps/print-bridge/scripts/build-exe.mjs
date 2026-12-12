/**
 * PRN-07 — đóng gói Print Bridge thành 1 file chạy được bằng Node SEA (Single Executable Application).
 *   npm run build:exe -w apps/print-bridge   →   dist/print-bridge(.exe)
 * Các bước: esbuild gộp thành 1 file CJS → tạo blob SEA → chép node → tiêm blob bằng postject.
 * Chạy trên Windows để ra .exe (SEA không build chéo hệ điều hành).
 */
import { execFileSync } from 'node:child_process';
import { copyFileSync, mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const dist = join(root, 'dist');
mkdirSync(dist, { recursive: true });

const bundle = join(dist, 'bridge.cjs');
await build({
  entryPoints: [join(root, 'src/main.ts')],
  bundle: true,
  platform: 'node',
  target: 'node22',
  format: 'cjs',
  outfile: bundle,
  // ws có phần native tùy chọn — không có vẫn chạy.
  external: ['bufferutil', 'utf-8-validate'],
  logLevel: 'info',
});

const blob = join(dist, 'sea-prep.blob');
const seaConfig = join(dist, 'sea-config.json');
writeFileSync(seaConfig, JSON.stringify({ main: bundle, output: blob, disableExperimentalSEAWarning: true }, null, 2));
execFileSync(process.execPath, ['--experimental-sea-config', seaConfig], { stdio: 'inherit' });

const isWin = process.platform === 'win32';
const exe = join(dist, isWin ? 'print-bridge.exe' : 'print-bridge');
copyFileSync(process.execPath, exe);
const args = [exe, 'NODE_SEA_BLOB', blob, '--sentinel-fuse', 'NODE_SEA_FUSE_fce680ab2cc467b6e072b8b5df1996b2'];
if (process.platform === 'darwin') args.push('--macho-segment-name', 'NODE_SEA');
execFileSync(isWin ? 'npx.cmd' : 'npx', ['--yes', 'postject@1.0.0-alpha.6', ...args], { stdio: 'inherit', shell: isWin });
console.log(`\nĐã tạo ${exe}\nChạy: print-bridge pair <mã ghép>  rồi  print-bridge run`);
