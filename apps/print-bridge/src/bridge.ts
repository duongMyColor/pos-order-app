/**
 * Kết nối StoreHub (PRN-02): WebSocket đi ra, xác thực bằng device token loại print_bridge.
 * Nhận `print.job` → in → `print.ack` (PRN-03). Tự nối lại với độ trễ tăng dần.
 */
import WebSocket from 'ws';
import type { Config } from './config';
import { sendToPrinter } from './printer';
import { PrintedLog } from './state';

interface PrintJobMsg {
  type: 'print.job';
  data: { job_id: string; payload: string };
}

export interface BridgeStatus {
  connected: boolean;
  since: number | null;
  last_error: string | null;
  printed: number;
  failed: number;
  recent: Array<{ job_id: string; at: number; status: 'done' | 'error'; error?: string }>;
}

const PING_MS = 30_000;

export class Bridge {
  status: BridgeStatus = { connected: false, since: null, last_error: null, printed: 0, failed: 0, recent: [] };
  private ws: WebSocket | null = null;
  private retry = 0;
  private timer: NodeJS.Timeout | null = null;
  private ping: NodeJS.Timeout | null = null;
  private chain: Promise<void> = Promise.resolve();
  private inFlight = new Set<string>();
  private stopped = false;

  constructor(
    private getConfig: () => Config,
    private log = new PrintedLog(),
  ) {}

  start(): void {
    this.stopped = false;
    this.connect();
  }

  stop(): void {
    this.stopped = true;
    if (this.timer) clearTimeout(this.timer);
    if (this.ping) clearInterval(this.ping);
    this.ws?.close();
  }

  /** Đổi cấu hình (VD đổi server/token) → nối lại. */
  restart(): void {
    this.stop();
    this.retry = 0;
    this.start();
  }

  private connect(): void {
    const cfg = this.getConfig();
    if (!cfg.token) {
      this.status.last_error = 'Chưa ghép thiết bị (chạy: npm run pair -- <mã 6 số>)';
      return;
    }
    const url = cfg.server.replace(/^http/, 'ws').replace(/\/$/, '') + '/ws?token=' + encodeURIComponent(cfg.token);
    const ws = new WebSocket(url);
    this.ws = ws;
    ws.on('open', () => {
      this.retry = 0;
      this.status.connected = true;
      this.status.since = Date.now();
      this.status.last_error = null;
      console.log(`[bridge] đã kết nối ${cfg.server}`);
      this.ping = setInterval(() => ws.readyState === WebSocket.OPEN && ws.send('ping'), PING_MS);
    });
    ws.on('message', (raw) => this.onMessage(String(raw)));
    ws.on('unexpected-response', (_req, res) => {
      this.status.last_error = res.statusCode === 401 ? 'Token không hợp lệ hoặc thiết bị đã bị thu hồi' : `Server trả ${res.statusCode}`;
    });
    ws.on('error', (e) => {
      this.status.last_error ??= e.message;
    });
    ws.on('close', () => {
      if (this.ping) clearInterval(this.ping);
      this.status.connected = false;
      this.ws = null;
      if (this.stopped) return;
      const delay = Math.min(30_000, 1000 * 2 ** this.retry++);
      console.log(`[bridge] mất kết nối, thử lại sau ${Math.round(delay / 1000)}s`);
      this.timer = setTimeout(() => this.connect(), delay);
    });
  }

  private onMessage(raw: string): void {
    if (raw === 'pong') return;
    let m: { type?: string };
    try {
      m = JSON.parse(raw);
    } catch {
      return;
    }
    if (m.type === 'print.job') this.enqueue((m as PrintJobMsg).data);
  }

  /** In tuần tự từng lệnh — máy in nhiệt chỉ nhận 1 luồng một lúc. */
  enqueue(job: { job_id: string; payload: string }): void {
    if (this.log.has(job.job_id)) {
      // Đã in rồi (server gửi lại do chưa nhận ack) → chỉ báo lại, không in trùng.
      this.ack(job.job_id, 'done');
      return;
    }
    if (this.inFlight.has(job.job_id)) return;
    this.inFlight.add(job.job_id);
    this.chain = this.chain.then(async () => {
      try {
        await sendToPrinter(this.getConfig().printer, Buffer.from(job.payload, 'base64'), job.job_id);
        this.log.add(job.job_id);
        this.record(job.job_id, 'done');
        this.ack(job.job_id, 'done');
      } catch (e) {
        const error = e instanceof Error ? e.message : String(e);
        this.record(job.job_id, 'error', error);
        this.ack(job.job_id, 'error', error);
      } finally {
        this.inFlight.delete(job.job_id);
      }
    });
  }

  private record(job_id: string, status: 'done' | 'error', error?: string): void {
    if (status === 'done') this.status.printed++;
    else this.status.failed++;
    this.status.recent.unshift({ job_id, at: Date.now(), status, error });
    this.status.recent.length = Math.min(this.status.recent.length, 20);
    console.log(`[print] ${job_id} ${status}${error ? ': ' + error : ''}`);
  }

  private ack(job_id: string, status: 'done' | 'error', error?: string): void {
    const ws = this.ws;
    if (!ws || ws.readyState !== WebSocket.OPEN) return; // server sẽ gửi lại, lệnh đã in được nhận ra nhờ PrintedLog
    ws.send(JSON.stringify({ type: 'print.ack', data: { job_id, status, ...(error ? { error } : {}) } }));
  }
}
