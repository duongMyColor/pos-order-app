/**
 * Realtime qua StoreHub (backend/05). partysocket tự nối lại, chờ lâu dần 1s → 30s (RT-07).
 * Gửi "ping" mỗi 30 giây (StoreHub tự trả "pong", không đánh thức object).
 */
import { WebSocket as ReconnectingWebSocket } from 'partysocket';
import type { HubEvent, HubMessage } from '@pos/shared';

type Handler = (e: HubEvent) => void;

export interface HubConn {
  send: (e: HubEvent) => void;
  close: () => void;
  on: (h: Handler) => () => void;
  onStatus: (h: (online: boolean) => void) => () => void;
}

export function connectHub(getUrlParams: () => { token: string; session?: string | null } | null): HubConn {
  const handlers = new Set<Handler>();
  const statusHandlers = new Set<(online: boolean) => void>();
  const url = () => {
    const p = getUrlParams();
    if (!p) return '';
    const proto = location.protocol === 'https:' ? 'wss:' : 'ws:';
    const q = new URLSearchParams({ ...(p.token ? { token: p.token } : {}), ...(p.session ? { session: p.session } : {}) });
    return `${proto}//${location.host}/ws?${q.toString()}`;
  };
  const ws = new ReconnectingWebSocket(url, [], { minReconnectionDelay: 1000, maxReconnectionDelay: 30000, reconnectionDelayGrowFactor: 1.6 });
  const ping = setInterval(() => {
    if (ws.readyState === 1) ws.send('ping');
  }, 30000);
  ws.addEventListener('open', () => statusHandlers.forEach((h) => h(true)));
  ws.addEventListener('close', () => statusHandlers.forEach((h) => h(false)));
  ws.addEventListener('message', (ev: MessageEvent) => {
    if (typeof ev.data !== 'string' || ev.data === 'pong') return;
    try {
      const m = JSON.parse(ev.data) as HubMessage;
      const e = { type: m.type, data: m.data } as HubEvent;
      handlers.forEach((h) => h(e));
    } catch {
      /* bỏ qua tin hỏng */
    }
  });
  return {
    send: (e) => {
      if (ws.readyState === 1) ws.send(JSON.stringify({ type: e.type, id: '', at: new Date().toISOString(), data: e.data }));
    },
    close: () => {
      clearInterval(ping);
      ws.close();
    },
    on: (h) => {
      handlers.add(h);
      return () => handlers.delete(h);
    },
    onStatus: (h) => {
      statusHandlers.add(h);
      return () => statusHandlers.delete(h);
    },
  };
}
