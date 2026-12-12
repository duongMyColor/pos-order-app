/** Cấu hình Print Bridge — lưu ở config.json cạnh chương trình (không đưa lên git: chứa device token). */
import { existsSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

export type PrinterConfig =
  | { type: 'tcp'; host: string; port: number } // máy in LAN/WiFi (cổng RAW 9100)
  | { type: 'file'; path: string } // USB: \\localhost\<tên máy in chia sẻ> (Windows) hoặc /dev/usb/lp0 (Linux)
  | { type: 'dir'; path: string }; // thử nghiệm: ghi mỗi lệnh in thành 1 file .bin

export interface Config {
  server: string;
  token: string;
  printer: PrinterConfig;
  ui_port: number;
}

export const DATA_DIR = process.env.PRINT_BRIDGE_DIR ?? process.cwd();
const FILE = join(DATA_DIR, 'config.json');

const DEFAULTS: Config = {
  server: 'http://127.0.0.1:8787',
  token: '',
  printer: { type: 'tcp', host: '192.168.1.100', port: 9100 },
  ui_port: 9100,
};

export function loadConfig(): Config {
  if (!existsSync(FILE)) return { ...DEFAULTS };
  const raw = JSON.parse(readFileSync(FILE, 'utf8')) as Partial<Config>;
  return { ...DEFAULTS, ...raw, printer: raw.printer ?? DEFAULTS.printer };
}

/** Ghi file tạm rồi đổi tên — không làm hỏng config khi mất điện giữa chừng. */
export function saveConfig(c: Config): void {
  writeFileSync(FILE + '.tmp', JSON.stringify(c, null, 2));
  renameSync(FILE + '.tmp', FILE);
}

export function describePrinter(p: PrinterConfig): string {
  return p.type === 'tcp' ? `LAN ${p.host}:${p.port}` : p.type === 'file' ? `USB/chia sẻ ${p.path}` : `Thư mục thử ${p.path}`;
}
