/**
 * Trang cấu hình tại http://localhost:9100 (PRN-07): xem trạng thái, chọn máy in, in thử.
 * Chỉ nghe trên 127.0.0.1; POST chỉ nhận từ chính trang này (chặn trang web lạ gửi lệnh — CSRF).
 */
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import type { Bridge } from './bridge';
import { describePrinter, type Config, type PrinterConfig } from './config';
import { sendToPrinter, testPage } from './printer';

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

function page(cfg: Config, b: Bridge, msg = ''): string {
  const p = cfg.printer;
  const st = b.status;
  const rows = st.recent
    .map((r) => `<tr><td>${new Date(r.at).toLocaleTimeString('vi-VN')}</td><td><code>${esc(r.job_id.slice(-8))}</code></td><td class="${r.status}">${r.status === 'done' ? 'Đã in' : 'Lỗi: ' + esc(r.error ?? '')}</td></tr>`)
    .join('');
  return `<!doctype html><html lang="vi"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Print Bridge</title><style>
body{font:16px/1.5 system-ui,sans-serif;max-width:640px;margin:24px auto;padding:0 16px;color:#1c1917}
h1{font-size:22px}.card{border:1px solid #e7e5e4;border-radius:12px;padding:16px;margin:12px 0}
label{display:block;margin:8px 0 4px;font-weight:600}input,select{font:inherit;padding:8px;width:100%;box-sizing:border-box;border:1px solid #d6d3d1;border-radius:8px}
button{font:inherit;font-weight:600;padding:10px 16px;border-radius:8px;border:0;background:#c2410c;color:#fff;margin-top:12px;cursor:pointer}
.ok{color:#15803d}.bad,.error{color:#b91c1c}.done{color:#15803d}.msg{background:#fef3c7;padding:8px 12px;border-radius:8px}
table{width:100%;border-collapse:collapse}td{padding:4px 6px;border-top:1px solid #f5f5f4}</style></head><body>
<h1>Print Bridge — Quán Quay POS</h1>
${msg ? `<p class="msg">${esc(msg)}</p>` : ''}
<div class="card"><b>Máy chủ:</b> ${esc(cfg.server)}<br>
<b>Kết nối:</b> ${st.connected ? '<span class="ok">Đang kết nối</span>' : `<span class="bad">Mất kết nối</span>${st.last_error ? ' — ' + esc(st.last_error) : ''}`}<br>
<b>Máy in:</b> ${esc(describePrinter(p))}<br><b>Đã in:</b> ${st.printed} · <b>Lỗi:</b> ${st.failed}</div>
<form class="card" method="post" action="/printer"><b>Chọn máy in</b>
<label>Kiểu kết nối</label><select name="type">
<option value="tcp"${p.type === 'tcp' ? ' selected' : ''}>LAN / WiFi (cổng 9100)</option>
<option value="file"${p.type === 'file' ? ' selected' : ''}>USB / máy in chia sẻ</option>
<option value="dir"${p.type === 'dir' ? ' selected' : ''}>Thư mục (thử nghiệm)</option></select>
<label>Địa chỉ IP (LAN)</label><input name="host" value="${p.type === 'tcp' ? esc(p.host) : ''}" placeholder="192.168.1.100">
<label>Cổng (LAN)</label><input name="port" inputmode="numeric" value="${p.type === 'tcp' ? p.port : 9100}">
<label>Đường dẫn (USB/thư mục)</label><input name="path" value="${p.type !== 'tcp' ? esc(p.path) : ''}" placeholder="\\\\localhost\\POS80">
<button>Lưu</button></form>
<form class="card" method="post" action="/test"><b>In thử</b><br><button>In trang thử</button></form>
<div class="card"><b>Lệnh in gần đây</b><table>${rows || '<tr><td>Chưa có</td></tr>'}</table></div>
</body></html>`;
}

function readForm(req: IncomingMessage): Promise<URLSearchParams> {
  return new Promise((resolve, reject) => {
    let s = '';
    req.on('data', (c) => {
      s += c;
      if (s.length > 10_000) req.destroy();
    });
    req.on('end', () => resolve(new URLSearchParams(s)));
    req.on('error', reject);
  });
}

export function parsePrinter(f: URLSearchParams): PrinterConfig | null {
  const type = f.get('type');
  if (type === 'tcp') {
    const host = (f.get('host') ?? '').trim();
    const port = Number(f.get('port') ?? 9100);
    if (!/^[\w.-]{1,253}$/.test(host) || !Number.isInteger(port) || port < 1 || port > 65535) return null;
    return { type, host, port };
  }
  if (type === 'file' || type === 'dir') {
    const path = (f.get('path') ?? '').trim();
    return path ? { type, path } : null;
  }
  return null;
}

export function startUi(getConfig: () => Config, setConfig: (c: Config) => void, bridge: Bridge): void {
  const cfg0 = getConfig();
  const origin = `http://localhost:${cfg0.ui_port}`;
  const send = (res: ServerResponse, code: number, html: string) => {
    res.writeHead(code, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store', 'x-frame-options': 'DENY' });
    res.end(html);
  };
  const server = createServer(async (req, res) => {
    const url = new URL(req.url ?? '/', origin);
    if (req.method === 'GET' && url.pathname === '/') return send(res, 200, page(getConfig(), bridge));
    if (req.method === 'GET' && url.pathname === '/status') {
      res.writeHead(200, { 'content-type': 'application/json' });
      return res.end(JSON.stringify(bridge.status));
    }
    if (req.method !== 'POST') return send(res, 404, 'Not found');
    const from = req.headers.origin;
    if (from !== origin && from !== `http://127.0.0.1:${cfg0.ui_port}`) return send(res, 403, 'Forbidden');
    if (url.pathname === '/printer') {
      const p = parsePrinter(await readForm(req));
      if (!p) return send(res, 400, page(getConfig(), bridge, 'Thông tin máy in không hợp lệ'));
      setConfig({ ...getConfig(), printer: p });
      return send(res, 200, page(getConfig(), bridge, 'Đã lưu máy in'));
    }
    if (url.pathname === '/test') {
      try {
        await sendToPrinter(getConfig().printer, testPage(), 'test');
        return send(res, 200, page(getConfig(), bridge, 'Đã gửi trang in thử'));
      } catch (e) {
        return send(res, 200, page(getConfig(), bridge, 'In thử lỗi: ' + (e instanceof Error ? e.message : String(e))));
      }
    }
    return send(res, 404, 'Not found');
  });
  server.on('error', (e) => console.error(`[ui] không mở được cổng ${cfg0.ui_port}: ${e.message}`));
  server.listen(cfg0.ui_port, '127.0.0.1', () => console.log(`[ui] trang cấu hình: ${origin}`));
}
