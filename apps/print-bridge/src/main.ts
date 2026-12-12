/**
 * Print Bridge (backend/08-print-bridge.md).
 *   npm run pair -- <mã 6 số> [tên máy] [--server https://...]   ghép thiết bị (mã tạo ở Quản lý → Thiết bị, loại "Máy in")
 *   npm run test-print                                            in trang thử
 *   npm start                                                     chạy: nối StoreHub + trang cấu hình localhost:9100
 */
import { Bridge } from './bridge';
import { loadConfig, saveConfig, type Config } from './config';
import { sendToPrinter, testPage } from './printer';
import { startUi } from './ui';

async function pair(args: string[]): Promise<void> {
  const cfg = loadConfig();
  const si = args.indexOf('--server');
  if (si >= 0) {
    cfg.server = (args[si + 1] ?? '').replace(/\/$/, '');
    args.splice(si, 2);
  }
  const [code, ...nameParts] = args;
  if (!code || !/^\d{6}$/.test(code)) throw new Error('Cần mã ghép 6 số: npm run pair -- 123456 "Máy in quầy"');
  const name = nameParts.join(' ') || 'Print Bridge';
  const res = await fetch(`${cfg.server}/api/v1/auth/pair`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ code, name }),
  });
  const body = (await res.json()) as { token?: string; device?: { kind: string; name: string }; error?: { message: string } };
  if (!res.ok || !body.token) throw new Error(body.error?.message ?? `Ghép thất bại (${res.status})`);
  if (body.device?.kind !== 'print_bridge') throw new Error(`Mã này dành cho loại "${body.device?.kind}", không phải Print Bridge`);
  saveConfig({ ...cfg, token: body.token });
  console.log(`Đã ghép "${body.device.name}". Chạy: npm start`);
}

async function main(): Promise<void> {
  const [cmd, ...rest] = process.argv.slice(2);
  if (cmd === 'pair') return pair(rest);
  if (cmd === 'test') {
    await sendToPrinter(loadConfig().printer, testPage(), 'test');
    console.log('Đã gửi trang in thử');
    return;
  }
  let cfg: Config = loadConfig();
  const getConfig = () => cfg;
  const bridge = new Bridge(getConfig);
  const setConfig = (c: Config) => {
    cfg = c;
    saveConfig(c);
  };
  startUi(getConfig, setConfig, bridge);
  bridge.start();
  const bye = () => {
    bridge.stop();
    process.exit(0);
  };
  process.on('SIGINT', bye);
  process.on('SIGTERM', bye);
}

main().catch((e) => {
  console.error(e instanceof Error ? e.message : e);
  process.exit(1);
});
