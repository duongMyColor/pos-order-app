/**
 * Phân quyền — features/auth-permissions.md (6 nhóm quyền) + backend/04 SEC-07.
 * bool: true/false · lvl2: 'yes'|'no' (không = cần duyệt) · lvl3: 'yes'|'ask'|'no' · num: số.
 */
import type { BaseRole } from './types';

export type Level = 'yes' | 'ask' | 'no';
export type PermValue = boolean | Level | number;

export interface PermDef {
  key: string;
  label: string;
  group: 'pos' | 'cash' | 'stock' | 'promo' | 'report' | 'staff';
  kind: 'bool' | 'lvl2' | 'lvl3' | 'num';
  staff: PermValue;
  manager: PermValue;
}

export const PERMISSIONS: PermDef[] = [
  { key: 'pos.sell', label: 'Bán hàng, thu tiền', group: 'pos', kind: 'bool', staff: true, manager: true },
  { key: 'pos.voidNew', label: 'Bớt món khỏi giỏ chưa TT', group: 'pos', kind: 'bool', staff: true, manager: true },
  { key: 'pos.soldOut', label: 'Bật/tắt hết món', group: 'pos', kind: 'bool', staff: false, manager: true },
  { key: 'pos.reprint', label: 'In lại hóa đơn', group: 'pos', kind: 'lvl3', staff: 'ask', manager: 'yes' },
  { key: 'pos.voidBill', label: 'Hủy HĐ đã thu', group: 'pos', kind: 'lvl3', staff: 'ask', manager: 'yes' },
  { key: 'pos.itemVoid', label: 'Hủy món đã gửi bếp', group: 'pos', kind: 'lvl3', staff: 'ask', manager: 'yes' },
  { key: 'pos.preCancel', label: 'Hủy đơn hẹn', group: 'pos', kind: 'lvl3', staff: 'ask', manager: 'yes' },
  { key: 'pos.preorder', label: 'Nhận đơn hẹn', group: 'pos', kind: 'bool', staff: true, manager: true },

  { key: 'cash.expense', label: 'Chi từ két', group: 'cash', kind: 'bool', staff: true, manager: true },
  { key: 'cash.expDelete', label: 'Xóa khoản chi', group: 'cash', kind: 'bool', staff: false, manager: true },
  { key: 'cash.close', label: 'Chốt ca (xác nhận)', group: 'cash', kind: 'lvl2', staff: 'no', manager: 'yes' },
  { key: 'cash.approve', label: 'Duyệt yêu cầu', group: 'cash', kind: 'bool', staff: false, manager: true },
  { key: 'cash.expLimit', label: 'Hạn mức chi/lần', group: 'cash', kind: 'num', staff: 200_000, manager: 2_000_000 },
  { key: 'cash.dayLimit', label: 'Hạn mức chi/ngày', group: 'cash', kind: 'num', staff: 400_000, manager: 5_000_000 },

  { key: 'stock.in', label: 'Nhập lò / nhập tồn', group: 'stock', kind: 'bool', staff: false, manager: true },
  { key: 'stock.edit', label: 'Sửa phiếu kho', group: 'stock', kind: 'lvl2', staff: 'no', manager: 'yes' },
  { key: 'stock.void', label: 'Hủy phiếu kho', group: 'stock', kind: 'lvl2', staff: 'no', manager: 'yes' },
  { key: 'stock.close', label: 'Chốt kho', group: 'stock', kind: 'bool', staff: false, manager: true },
  { key: 'stock.discard', label: 'Ghi hàng bỏ', group: 'stock', kind: 'lvl3', staff: 'ask', manager: 'yes' },
  { key: 'stock.raw', label: 'Nhập thịt sống', group: 'stock', kind: 'bool', staff: false, manager: true },

  { key: 'promo.edit', label: 'Bật/tắt khuyến mãi', group: 'promo', kind: 'bool', staff: false, manager: false },
  { key: 'menu.price', label: 'Sửa giá', group: 'promo', kind: 'bool', staff: false, manager: false },

  { key: 'report.revenue', label: 'Xem doanh thu', group: 'report', kind: 'bool', staff: false, manager: true },
  { key: 'report.profit', label: 'Xem lãi lỗ', group: 'report', kind: 'bool', staff: false, manager: false },
  { key: 'report.fraud', label: 'Xem Gian lận', group: 'report', kind: 'bool', staff: false, manager: false },

  { key: 'staff.clock', label: 'Chấm công', group: 'staff', kind: 'bool', staff: false, manager: true },
  { key: 'staff.create', label: 'Tạo tài khoản', group: 'staff', kind: 'bool', staff: false, manager: false },
  { key: 'staff.resetPin', label: 'Đặt lại PIN', group: 'staff', kind: 'bool', staff: false, manager: false },
  { key: 'loyalty.create', label: 'Tạo thành viên mới', group: 'staff', kind: 'bool', staff: true, manager: true },
];

export type PermMatrix = Record<string, PermValue>;

/** Ma trận mặc định của vai trò gốc. Chủ: toàn quyền, hạn mức không giới hạn. */
export function defaultMatrix(base: BaseRole): PermMatrix {
  const m: PermMatrix = {};
  for (const p of PERMISSIONS) {
    if (base === 'owner') {
      m[p.key] = p.kind === 'num' ? Number.MAX_SAFE_INTEGER : p.kind === 'bool' ? true : 'yes';
    } else {
      m[p.key] = base === 'manager' ? p.manager : p.staff;
    }
  }
  return m;
}

/** Ma trận vai trò NV quay (roaster): chỉ Nhập lò + Ghi hàng bỏ cần duyệt. */
export function roasterMatrix(): PermMatrix {
  const m = defaultMatrix('staff');
  for (const k of Object.keys(m)) {
    const def = PERMISSIONS.find((p) => p.key === k)!;
    m[k] = def.kind === 'num' ? 0 : def.kind === 'bool' ? false : 'no';
  }
  m['stock.in'] = true;
  m['stock.discard'] = 'ask';
  return m;
}

/** Kết quả kiểm tra quyền: được làm / cần duyệt / không được. */
export function checkPerm(matrix: PermMatrix, key: string, base: BaseRole | 'none'): Level {
  if (base === 'owner') return 'yes';
  const v = matrix[key];
  if (v === undefined) return 'no';
  if (typeof v === 'boolean') return v ? 'yes' : 'no';
  if (typeof v === 'number') return v > 0 ? 'yes' : 'no';
  const def = PERMISSIONS.find((p) => p.key === key);
  // lvl2: "no" nghĩa là cần người khác duyệt (auth-permissions.md: Có/Không (cần duyệt nếu Không)).
  if (def?.kind === 'lvl2' && v === 'no') return 'ask';
  return v;
}

export function numPerm(matrix: PermMatrix, key: string, base: BaseRole | 'none'): number {
  if (base === 'owner') return Number.MAX_SAFE_INTEGER;
  const v = matrix[key];
  return typeof v === 'number' ? v : 0;
}

/** SELF_BLOCK: hành động không được tự duyệt (approval-workflow.md). */
export const SELF_BLOCK_ACTIONS = new Set([
  'pos.voidBill',
  'pos.itemVoid',
  'pos.preCancel',
  'pos.reprint',
  'pos.clearCart',
  'stock.discard',
  'cash.overLimit',
  'cash.expDelete',
  'preorder.refund',
]);
