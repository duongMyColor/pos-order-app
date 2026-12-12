/** Gọi Durable Object StoreHub của quán (RT-01: idFromName(store_id)). */
import type { HubEvent } from '@pos/shared';
import type { Env } from '../env';

export interface PrintJobMsg {
  job_id: string;
  order_id: string | null;
  payload: string;
}

export function hubStub(env: Env, storeId: string) {
  return env.STORE_HUB.get(env.STORE_HUB.idFromName(storeId));
}

async function call<T>(env: Env, storeId: string, path: string, body: unknown): Promise<T> {
  const res = await hubStub(env, storeId).fetch(`https://hub${path}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-Store-Id': storeId },
    body: JSON.stringify(body),
  });
  if (!res.ok) throw new Error(`StoreHub ${path} ${res.status}`);
  return (await res.json()) as T;
}

export const hub = {
  /** RT-03: cấp mã đơn trong ngày + số thứ tự (nếu đơn có gọi số). */
  nextNumbers: (env: Env, storeId: string, day: string, withQueue: boolean) =>
    call<{ seq: number; queue_no: number | null }>(env, storeId, '/numbers/next', { day, withQueue }),
  /** OFF-04: đơn offline giữ số đã in; StoreHub nâng bộ đếm lên số lớn nhất đã thấy. */
  seenQueue: (env: Env, storeId: string, day: string, queue_no: number) =>
    call<{ seq: number }>(env, storeId, '/numbers/seen', { day, queue_no }),
  broadcast: (env: Env, storeId: string, events: HubEvent[], roles?: string[]) =>
    call<{ ok: true }>(env, storeId, '/broadcast', { events, roles }),
  pushPrint: (env: Env, storeId: string, jobs: PrintJobMsg[]) =>
    call<{ ok: true }>(env, storeId, '/print/push', { jobs }),
};
