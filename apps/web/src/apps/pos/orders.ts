/**
 * Bàn đang mở / đơn hẹn / Grab-Shopee — dữ liệu dùng chung cho badge tab và các màn (pos-order.md "Tabs POS").
 * Làm mới khi có order.updated / order.voided / order.ready (backend/05), nhắc đơn hẹn qua preorder.reminder (preorder.md "Nhắc nhở").
 */
import { formatClock, type HubEvent } from '@pos/shared';
import { toast } from '../../design-system/components';
import { api } from '../../shared/api';
import { ting } from '../../shared/sound';
import { usePos, type PreorderRow, type TablesData } from './store';

export async function refreshTables(): Promise<void> {
  const r = await api<TablesData>('GET', '/tables');
  usePos.setState({ tables: r });
}

export async function refreshPreorders(): Promise<void> {
  const r = await api<{ items: PreorderRow[] }>('GET', '/preorders');
  usePos.setState({ preorders: r.items });
}

export function refreshOrderLists() {
  void refreshTables().catch(() => undefined);
  void refreshPreorders().catch(() => undefined);
}

// Gộp nhiều sự kiện liên tiếp thành 1 lần tải (VD gửi bếp → order.updated + stock.changed).
const pending = { tables: false, preorders: false };
let timer: ReturnType<typeof setTimeout> | null = null;
function schedule(kind: 'tables' | 'preorders' | 'both') {
  if (kind !== 'preorders') pending.tables = true;
  if (kind !== 'tables') pending.preorders = true;
  if (timer) return;
  timer = setTimeout(() => {
    timer = null;
    if (pending.tables) void refreshTables().catch(() => undefined);
    if (pending.preorders) void refreshPreorders().catch(() => undefined);
    pending.tables = pending.preorders = false;
  }, 300);
}

/** Đơn hẹn đang chờ lấy (chưa hoàn tất / chưa hủy) — badge "Đơn hẹn (n)". */
export function activePreorders(rows: PreorderRow[] | null): PreorderRow[] {
  return (rows ?? []).filter((p) => p.stage !== 'done' && p.stage !== 'cancelled');
}

export function onOrderHubEvent(e: HubEvent) {
  switch (e.type) {
    case 'order.updated':
      schedule(e.data.type === 'table' ? 'tables' : e.data.type === 'preorder' ? 'preorders' : 'both');
      break;
    case 'order.voided':
      schedule('both');
      break;
    case 'order.ready':
      if (e.data.preorder) schedule('preorders');
      break;
    case 'preorder.reminder': {
      const at = formatClock(Date.parse(e.data.pickup_at));
      const name = e.data.name || 'khách';
      if (e.data.kind === 'soon') toast(`Chuẩn bị đơn hẹn #${e.data.code} — ${name} lấy lúc ${at}`, 'default', 15_000);
      else toast(`Đơn hẹn #${e.data.code} quá giờ (${at}) — gọi ${name}`, 'danger', 15_000);
      ting();
      schedule('preorders');
      break;
    }
    default:
      break;
  }
}

/** Mở POS trên đơn Grab/Shopee: thêm vào danh sách bếp (chờ shipper). */
export function deliveryLabel(source: string | null, appCode: string | null): string {
  return `${source ?? 'App'} #${appCode ?? ''}`;
}
