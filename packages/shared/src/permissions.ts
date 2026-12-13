/**
 * Phân quyền — features/auth-permissions.md (6 nhóm quyền) + backend/04 SEC-07.
 * bool: true/false · lvl2: 'yes'|'no' (không = cần duyệt) · lvl3: 'yes'|'ask'|'no' · num: số.
 */
import type { BaseRole } from './types';

export type Level = 'yes' | 'ask' | 'no';
export type PermValue = boolean | Level | number;

export type PermGroup = 'pos' | 'cash' | 'stock' | 'promo' | 'report' | 'staff';

export interface PermDef {
  key: string;
  label: string;
  /** Dòng giải thích ngắn dưới nhãn ở Cài đặt › Phân quyền (theo prototype). */
  desc: string;
  group: PermGroup;
  kind: 'bool' | 'lvl2' | 'lvl3' | 'num';
  /** Nhãn riêng cho từng mức (mặc định: bool Không/Có · lvl2 Cần duyệt/Tự làm · lvl3 Không/Cần duyệt/Tự làm). */
  opts?: Partial<Record<'no' | 'ask' | 'yes', string>>;
  staff: PermValue;
  manager: PermValue;
}

/** 6 nhóm quyền theo thứ tự hiển thị (tên + biểu tượng như prototype). */
export const PERM_GROUPS: Array<{ key: PermGroup; name: string; icon: string }> = [
  { key: 'pos', name: 'Bán hàng', icon: '🧾' },
  { key: 'cash', name: 'Tiền & két', icon: '💵' },
  { key: 'stock', name: 'Kho', icon: '🍖' },
  { key: 'promo', name: 'Menu & khuyến mãi', icon: '📋' },
  { key: 'report', name: 'Báo cáo', icon: '📊' },
  { key: 'staff', name: 'Nhân sự & cài đặt', icon: '👥' },
];

/** Việc cố định, không chỉnh được trong bảng phân quyền (hiện cuối bảng so sánh tất cả vai trò). */
export const PERM_FIXED: Array<[string, string]> = [
  ['Thanh toán bằng thẻ', 'Không nhận (chỉ tiền mặt và QR)'],
  ['Giảm giá tay trên POS', 'Không ai (đã bỏ, chỉ còn khuyến mãi chủ cài)'],
  ['Trừ điểm tích lũy', 'Máy tự trừ khi khách đủ 100 điểm'],
  ['Phân quyền, tài khoản Quản lý', 'Chỉ chủ cửa hàng'],
  ['Giá vốn, tài khoản ngân hàng, thuế, mức lệch két cho phép', 'Chỉ chủ cửa hàng'],
];

export const PERMISSIONS: PermDef[] = [
  { key: 'pos.sell', label: 'Bán hàng, thu tiền, in hóa đơn', desc: 'Đăng nhập máy quầy POS để bán. Không có quyền thì không chọn được tên ở máy quầy.', group: 'pos', kind: 'bool', staff: true, manager: true },
  { key: 'pos.preorder', label: 'Nhận đơn hẹn (đặt trước), nhận cọc', desc: 'Tạo đơn đặt trước trên POS.', group: 'pos', kind: 'bool', staff: true, manager: true },
  { key: 'pos.voidNew', label: 'Bớt món trong giỏ (chưa gửi bếp)', desc: 'Món chưa in phiếu chặt nên không mất hàng.', group: 'pos', kind: 'bool', staff: true, manager: true },
  { key: 'pos.itemVoid', label: 'Hủy món đã gửi bếp', desc: 'Món đã in phiếu chặt (khách trả lại, đổi ý). "Cần duyệt" = phải có PIN quản lý ngay tại quầy.', group: 'pos', kind: 'lvl3', staff: 'ask', manager: 'yes' },
  { key: 'pos.preCancel', label: 'Hủy đơn hẹn, hoàn cọc', desc: 'Tiền cọc hoàn từ két. "Cần duyệt" = PIN quản lý.', group: 'pos', kind: 'lvl3', staff: 'ask', manager: 'yes' },
  { key: 'pos.voidBill', label: 'Hủy hóa đơn đã thu tiền', desc: 'Máy trừ doanh thu, cộng hàng lại kho và luôn báo chủ.', group: 'pos', kind: 'lvl3', staff: 'ask', manager: 'yes' },
  { key: 'pos.reprint', label: 'In lại hóa đơn', desc: 'Bản in lại có dòng BẢN IN LẠI và được ghi nhật ký. "Cần duyệt" = PIN quản lý.', group: 'pos', kind: 'lvl3', staff: 'ask', manager: 'yes' },
  { key: 'loyalty.create', label: 'Tạo thành viên tích điểm mới', desc: 'Không ai tích điểm được vào SĐT của nhân viên (máy tự chặn).', group: 'pos', kind: 'bool', staff: true, manager: true },
  { key: 'pos.soldOut', label: 'Bật/tắt "Đang bán" (báo hết món)', desc: 'Ở Cài đặt › Menu & giá. Không đổi giá.', group: 'pos', kind: 'bool', staff: false, manager: true },

  { key: 'cash.expense', label: 'Chi từ két', desc: 'Ghi khoản chi lấy tiền két (đi chợ, mua đồ). Ảnh hóa đơn bắt buộc với NV.', group: 'cash', kind: 'bool', staff: true, manager: true },
  { key: 'cash.expLimit', label: 'Hạn mức chi mỗi lần', desc: 'Khoản chi lớn hơn số này phải chờ duyệt. Để 0 thì khoản nào cũng phải duyệt.', group: 'cash', kind: 'num', staff: 200_000, manager: 2_000_000 },
  { key: 'cash.dayLimit', label: 'Tổng chi từ két mỗi ngày', desc: 'Cộng các khoản người này đã chi từ két hôm nay. Vượt thì khoản mới phải chờ duyệt, kể cả khi từng khoản nhỏ.', group: 'cash', kind: 'num', staff: 400_000, manager: 5_000_000 },
  { key: 'cash.expDelete', label: 'Xóa khoản chi trong Sổ chi', desc: 'Lần xóa vẫn ghi vào nhật ký.', group: 'cash', kind: 'bool', staff: false, manager: true },
  { key: 'cash.close', label: 'Chốt ca', desc: '"Chỉ đếm két" = gõ số đếm, không thấy số máy tính, chờ quản lý xác nhận. "Đối soát" = thấy Két phải có và bấm xác nhận.', group: 'cash', kind: 'lvl2', opts: { no: 'Chỉ đếm két', yes: 'Đối soát, xác nhận' }, staff: 'no', manager: 'yes' },
  { key: 'cash.approve', label: 'Duyệt yêu cầu, xem nhật ký kiểm soát', desc: 'Thấy mục Chờ duyệt và Nhật ký, bấm Duyệt / Từ chối.', group: 'cash', kind: 'bool', staff: false, manager: true },

  { key: 'stock.in', label: 'Nhập lò (ghi mẻ ra lò)', desc: 'Ghi số con / số kg vừa quay xong.', group: 'stock', kind: 'bool', staff: false, manager: true },
  { key: 'stock.edit', label: 'Sửa phiếu kho', desc: 'Sửa số nhập lò, hàng bỏ khi gõ nhầm. "Cần duyệt" = gửi quản lý duyệt. Phiếu chốt kho không ai sửa được.', group: 'stock', kind: 'lvl2', staff: 'no', manager: 'yes' },
  { key: 'stock.void', label: 'Hủy phiếu kho', desc: 'Hủy phiếu nhập lò, hàng bỏ ghi nhầm. "Cần duyệt" = gửi quản lý duyệt.', group: 'stock', kind: 'lvl2', staff: 'no', manager: 'yes' },
  { key: 'stock.discard', label: 'Ghi hàng bỏ, cho NV ăn', desc: '"Cần duyệt" = gửi quản lý duyệt rồi mới trừ kho.', group: 'stock', kind: 'lvl3', staff: 'ask', manager: 'yes' },
  { key: 'stock.close', label: 'Cân và chốt kho cuối ngày', desc: 'Cân thực tế từng món, máy so với tồn trên máy và ghi hao hụt.', group: 'stock', kind: 'bool', staff: false, manager: true },
  { key: 'stock.raw', label: 'Ghi mua thịt sống, đếm tủ', desc: 'Thấy phần Thịt sống trong Dòng thịt hôm nay.', group: 'stock', kind: 'bool', staff: false, manager: true },

  { key: 'menu.price', label: 'Thêm, sửa, xóa món và giá', desc: 'Không có quyền thì chỉ xem menu.', group: 'promo', kind: 'bool', staff: false, manager: false },
  { key: 'promo.edit', label: 'Tạo, bật/tắt khuyến mãi', desc: 'Khuyến mãi máy tự áp, không ai giảm giá tay.', group: 'promo', kind: 'bool', staff: false, manager: false },

  { key: 'report.revenue', label: 'Xem doanh thu toàn quán', desc: 'Thấy doanh thu, số đơn toàn quán ở Tổng quan và doanh thu từng người ở Chấm công.', group: 'report', kind: 'bool', staff: false, manager: true },
  { key: 'report.profit', label: 'Xem lãi lỗ, giá vốn', desc: 'Hiện khung Lãi lỗ hôm nay ở Tổng quan.', group: 'report', kind: 'bool', staff: false, manager: false },
  { key: 'report.fraud', label: 'Xem tab Gian lận', desc: 'Tài liệu cách gian lận và cách phát hiện.', group: 'report', kind: 'bool', staff: false, manager: false },

  { key: 'staff.clock', label: 'Chấm công cho nhân viên', desc: 'Bấm Chấm vào / Chấm ra. Không ai tự chấm cho mình.', group: 'staff', kind: 'bool', staff: false, manager: true },
  { key: 'staff.create', label: 'Tạo, sửa, khóa tài khoản nhân viên', desc: 'Ở Cài đặt › Tài khoản: thêm nhân viên, đổi vai trò, khóa tài khoản.', group: 'staff', kind: 'bool', staff: false, manager: false },
  { key: 'staff.resetPin', label: 'Đặt lại PIN', desc: 'Đặt PIN mới khi nhân viên quên. Máy chỉ cho chủ cửa hàng làm việc này.', group: 'staff', kind: 'bool', staff: false, manager: false },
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
