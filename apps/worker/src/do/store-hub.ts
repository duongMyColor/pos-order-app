/**
 * Durable Object StoreHub — 1 object / quán (backend/05 RT-01..RT-08, 08 PRN-03, PRN-06).
 * - WebSocket Hibernation API, gắn tag vai trò (RT-02).
 * - Cấp mã đơn trong ngày + số thứ tự, về 1 lúc 0:00 giờ VN (RT-03, OFF-04).
 * - Hàng đợi lệnh in: đẩy tới Print Bridge, chờ ack, 10 giây chưa ack thì gửi lại (PRN-03).
 * Tin realtime chỉ để báo; dữ liệu gốc ở D1 (RT-06).
 */
import { DurableObject } from 'cloudflare:workers';
import { CLIENT_EVENTS, uuidv7, type HubEvent, type HubMessage } from '@pos/shared';
import type { Env } from '../env';

interface PendingJob {
  job_id: string;
  order_id: string | null;
  payload: string;
  sent_at: number | null;
  tries: number;
}

interface Attachment {
  kind: 'pos' | 'display' | 'manage' | 'print_bridge';
  device_id: string;
  store_id: string;
  /** Giới hạn cart.updated 5 lần/giây (RT-08). */
  last_cart?: number;
}

const RESEND_MS = 10_000;
const MAX_TRIES = 30;
/** Sự kiện chỉ gửi tới loại thiết bị nhất định. */
const TARGETS: Partial<Record<HubEvent['type'], Array<Attachment['kind']>>> = {
  'cart.updated': ['display'],
  'cart.cleared': ['display'],
  'payment.qr_shown': ['display'],
  'print.job': ['print_bridge'],
  'bank.received': ['pos', 'manage'],
  'payment.qr_unmatched': ['manage'],
  'order.voided': ['manage', 'pos', 'display'],
  'stock.changed': ['pos', 'manage'],
  'menu.changed': ['pos', 'manage'],
  'print.status': ['pos', 'manage'],
  'bridge.status': ['pos', 'manage'],
  'order.updated': ['pos', 'manage'],
  'preorder.reminder': ['pos'],
  'approval.requested': ['manage', 'pos'],
  'approval.resolved': ['manage', 'pos'],
};

export class StoreHub extends DurableObject<Env> {
  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    // RT-07: client gửi "ping" mỗi 30 giây, trả "pong" mà không đánh thức object.
    ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair('ping', 'pong'));
  }

  override async fetch(req: Request): Promise<Response> {
    const url = new URL(req.url);
    if (url.pathname === '/ws') return this.accept(req);
    if (req.method !== 'POST') return new Response('not found', { status: 404 });
    const body = (await req.json()) as any;
    switch (url.pathname) {
      case '/numbers/next':
        return Response.json(await this.nextNumbers(body.day, body.withQueue));
      case '/numbers/seen':
        return Response.json(await this.seenQueue(body.day, body.queue_no));
      case '/broadcast':
        for (const e of body.events as HubEvent[]) this.send(e);
        return Response.json({ ok: true });
      case '/print/push':
        await this.pushPrint(body.jobs);
        return Response.json({ ok: true });
      default:
        return new Response('not found', { status: 404 });
    }
  }

  // ------------------------------------------------------------ WebSocket
  private accept(req: Request): Response {
    if (req.headers.get('Upgrade') !== 'websocket') return new Response('expected websocket', { status: 426 });
    const att: Attachment = {
      kind: req.headers.get('X-Device-Kind') as Attachment['kind'],
      device_id: req.headers.get('X-Device-Id')!,
      store_id: req.headers.get('X-Store-Id')!,
    };
    const pair = new WebSocketPair();
    const [client, server] = [pair[0], pair[1]];
    this.ctx.acceptWebSocket(server, [att.kind, att.device_id]);
    server.serializeAttachment(att);
    if (att.kind === 'print_bridge') {
      this.send({ type: 'bridge.status', data: { online: true } });
      this.ctx.waitUntil(this.flushPrint(true));
    } else {
      // Thiết bị mới nối: báo ngay trạng thái máy in.
      server.send(this.msg({ type: 'bridge.status', data: { online: this.ctx.getWebSockets('print_bridge').length > 0 } }));
    }
    return new Response(null, { status: 101, webSocket: client });
  }

  override async webSocketMessage(ws: WebSocket, raw: string | ArrayBuffer): Promise<void> {
    if (typeof raw !== 'string') return;
    let m: HubMessage;
    try {
      m = JSON.parse(raw);
    } catch {
      return;
    }
    const att = ws.deserializeAttachment() as Attachment;
    if (!CLIENT_EVENTS.has(m.type)) return;
    // Màn khách chỉ nghe (SEC-05).
    if (att.kind === 'display') return;

    if (m.type === 'print.ack') {
      if (att.kind !== 'print_bridge') return;
      await this.onPrintAck(m.data as { job_id: string; status: 'done' | 'error'; error?: string });
      return;
    }
    if (m.type === 'cart.updated') {
      const t = Date.now();
      if (att.last_cart && t - att.last_cart < 200) return;
      att.last_cart = t;
      ws.serializeAttachment(att);
    }
    // POS → màn khách: đi thẳng, không ghi DB (RT-08).
    this.send({ type: m.type, data: m.data } as HubEvent, ws);
  }

  override async webSocketClose(ws: WebSocket): Promise<void> {
    const att = ws.deserializeAttachment() as Attachment;
    if (att?.kind === 'print_bridge' && this.ctx.getWebSockets('print_bridge').filter((x) => x !== ws).length === 0) {
      // PRN-06: POS tự hiện cảnh báo nếu mất kết nối quá 1 phút.
      this.send({ type: 'bridge.status', data: { online: false } });
    }
  }

  override async webSocketError(ws: WebSocket): Promise<void> {
    await this.webSocketClose(ws);
  }

  private msg(e: HubEvent): string {
    return JSON.stringify({ type: e.type, id: uuidv7(), at: new Date().toISOString(), data: e.data });
  }

  /** Phát sự kiện tới thiết bị phù hợp (trừ `except`). */
  private send(e: HubEvent, except?: WebSocket) {
    const text = this.msg(e);
    const kinds = TARGETS[e.type];
    const sockets = kinds ? kinds.flatMap((k) => this.ctx.getWebSockets(k)) : this.ctx.getWebSockets();
    for (const ws of sockets) {
      if (ws === except) continue;
      try {
        ws.send(text);
      } catch {
        /* socket đã đóng */
      }
    }
  }

  // ------------------------------------------------------------ Số thứ tự (RT-03)
  private async nextNumbers(day: string, withQueue: boolean) {
    const key = `n:${day}`;
    const cur = ((await this.ctx.storage.get(key)) as { seq: number; queue: number } | undefined) ?? { seq: 0, queue: 0 };
    cur.seq += 1;
    if (withQueue) cur.queue += 1;
    await this.ctx.storage.put(key, cur);
    await this.cleanupDays(day);
    return { seq: cur.seq, queue_no: withQueue ? cur.queue : null };
  }

  /** OFF-04: giữ số đã in cho khách khi offline; bộ đếm = số lớn nhất đã thấy. */
  private async seenQueue(day: string, queueNo: number) {
    const key = `n:${day}`;
    const cur = ((await this.ctx.storage.get(key)) as { seq: number; queue: number } | undefined) ?? { seq: 0, queue: 0 };
    cur.seq += 1;
    cur.queue = Math.max(cur.queue, queueNo);
    await this.ctx.storage.put(key, cur);
    return { seq: cur.seq };
  }

  private async cleanupDays(today: string) {
    const keys = await this.ctx.storage.list({ prefix: 'n:' });
    for (const k of keys.keys()) if (k < `n:${today}` && k.length === today.length + 2) {
      // Giữ 3 ngày gần nhất cho đơn offline đồng bộ trễ.
      const d = k.slice(2);
      if (Date.parse(today) - Date.parse(d) > 3 * 86_400_000) await this.ctx.storage.delete(k);
    }
  }

  // ------------------------------------------------------------ Hàng đợi in (PRN-03)
  private async pushPrint(jobs: Array<{ job_id: string; order_id: string | null; payload: string }>) {
    for (const j of jobs) {
      await this.ctx.storage.put(`p:${j.job_id}`, { ...j, sent_at: null, tries: 0 } satisfies PendingJob);
    }
    await this.flushPrint(false);
  }

  private async flushPrint(all: boolean) {
    const bridges = this.ctx.getWebSockets('print_bridge');
    const jobs = await this.ctx.storage.list<PendingJob>({ prefix: 'p:' });
    if (!jobs.size) return;
    const t = Date.now();
    if (bridges.length) {
      for (const [k, j] of jobs) {
        if (!all && j.sent_at && t - j.sent_at < RESEND_MS) continue;
        if (j.tries >= MAX_TRIES) {
          await this.ctx.storage.delete(k);
          await this.updateJob(j.job_id, 'error', 'Quá số lần gửi');
          this.send({ type: 'print.status', data: { job_id: j.job_id, order_id: j.order_id ?? '', status: 'error', error: 'Máy in không phản hồi' } });
          continue;
        }
        const text = this.msg({ type: 'print.job', data: { job_id: j.job_id, payload: j.payload } });
        for (const b of bridges) {
          try {
            b.send(text);
          } catch {
            /* bỏ qua */
          }
        }
        await this.ctx.storage.put(k, { ...j, sent_at: t, tries: j.tries + 1 });
      }
    }
    // Chưa ack sau 10 giây → gửi lại (cũng thử lại định kỳ khi chưa có Print Bridge).
    await this.ctx.storage.setAlarm(t + RESEND_MS);
  }

  override async alarm(): Promise<void> {
    await this.flushPrint(false);
  }

  private async onPrintAck(a: { job_id: string; status: 'done' | 'error'; error?: string }) {
    const j = await this.ctx.storage.get<PendingJob>(`p:${a.job_id}`);
    await this.ctx.storage.delete(`p:${a.job_id}`);
    await this.updateJob(a.job_id, a.status, a.error ?? null);
    this.send({ type: 'print.status', data: { job_id: a.job_id, order_id: j?.order_id ?? '', status: a.status, error: a.error } });
  }

  private async updateJob(jobId: string, status: 'done' | 'error', error: string | null) {
    await this.env.DB.prepare('UPDATE print_jobs SET status = ?, error = ?, tries = tries + 1, updated_at = ? WHERE id = ?')
      .bind(status, error, Date.now(), jobId)
      .run();
  }
}
