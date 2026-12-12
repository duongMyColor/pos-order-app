/** Gửi dữ liệu ESC/POS (đã dựng sẵn ở server — PRN-04) ra máy in. */
import { appendFileSync, mkdirSync, writeFileSync } from 'node:fs';
import { connect } from 'node:net';
import { join } from 'node:path';
import type { PrinterConfig } from './config';

const TCP_TIMEOUT_MS = 8_000;

export async function sendToPrinter(p: PrinterConfig, data: Buffer, name = 'job'): Promise<void> {
  if (p.type === 'tcp') return sendTcp(p.host, p.port, data);
  if (p.type === 'file') {
    // Thiết bị in USB/chia sẻ: ghi nối tiếp như 1 luồng byte thô.
    appendFileSync(p.path, data);
    return;
  }
  mkdirSync(p.path, { recursive: true });
  writeFileSync(join(p.path, `${Date.now()}-${name}.bin`), data);
}

function sendTcp(host: string, port: number, data: Buffer): Promise<void> {
  return new Promise((resolve, reject) => {
    const sock = connect({ host, port });
    let done = false;
    const finish = (e?: Error) => {
      if (done) return;
      done = true;
      sock.destroy();
      if (e) reject(e);
      else resolve();
    };
    sock.setTimeout(TCP_TIMEOUT_MS, () => finish(new Error('Máy in không phản hồi (hết thời gian chờ)')));
    sock.on('error', (e: NodeJS.ErrnoException) =>
      finish(new Error(e.code === 'ECONNREFUSED' || e.code === 'EHOSTUNREACH' ? 'Không kết nối được máy in' : e.message)),
    );
    sock.on('connect', () => sock.end(data, () => finish()));
  });
}

/** Trang in thử (cấu hình ở localhost — PRN-07). ASCII không dấu như các mẫu in của server. */
export function testPage(): Buffer {
  const ESC = 0x1b;
  const GS = 0x1d;
  const line = (s: string) => Buffer.from(s + '\n', 'ascii');
  return Buffer.concat([
    Buffer.from([ESC, 0x40]), // khởi tạo
    Buffer.from([ESC, 0x61, 1]), // căn giữa
    Buffer.from([GS, 0x21, 0x11]), // chữ to
    line('IN THU'),
    Buffer.from([GS, 0x21, 0x00]),
    line('Print Bridge - Quan Quay POS'),
    line(new Date().toLocaleString('en-GB')),
    line('-'.repeat(42)),
    line('May in hoat dong binh thuong'),
    Buffer.from('\n\n\n', 'ascii'),
    Buffer.from([GS, 0x56, 0x42, 0x00]), // cắt giấy
  ]);
}
