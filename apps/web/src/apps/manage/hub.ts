/**
 * Kết nối realtime cho màn Quản lý (backend/05 RT-02): session (Quản lý web không có device token — SEC-04).
 * Một kết nối dùng chung cho mọi tab; tab nào cần thì đăng ký nghe sự kiện.
 */
import { useEffect, useRef } from 'react';
import type { HubEvent, HubEventType } from '@pos/shared';
import { getAuth } from '../../shared/api';
import { connectHub, type HubConn } from '../../shared/socket';

let conn: HubConn | null = null;

export function manageHub(): HubConn {
  if (conn) return conn;
  conn = connectHub(() => {
    const a = getAuth();
    // SEC-04: Quản lý web chỉ có phiên (không device token).
    return a.session ? { token: a.device ?? '', session: a.session } : null;
  });
  return conn;
}

/** Nghe các loại sự kiện hub; callback luôn là bản mới nhất. */
export function useHubEvent(types: HubEventType[], cb: (e: HubEvent) => void) {
  const ref = useRef(cb);
  ref.current = cb;
  const key = types.join(',');
  useEffect(() => {
    const set = new Set(key.split(','));
    return manageHub().on((e) => {
      if (set.has(e.type)) ref.current(e);
    });
  }, [key]);
}
