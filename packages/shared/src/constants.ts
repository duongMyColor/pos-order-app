/**
 * Hằng số nghiệp vụ — nguồn: specs/README.md (Business Rules tóm tắt) và các file features/*.
 * Đơn vị theo backend/03-api-conventions.md API-03: tiền = đồng, khối lượng = gram,
 * phần trăm = phần nghìn (‰).
 */

/** Múi giờ kinh doanh (ARC-07). Việt Nam không có giờ mùa hè nên cố định UTC+7. */
export const BUSINESS_TZ = 'Asia/Ho_Chi_Minh';
export const BUSINESS_UTC_OFFSET_MS = 7 * 60 * 60 * 1000;

/** Tích điểm — customer-loyalty.md (chủ dự án chốt 12/12/2026). */
export const POINTS = {
  /** 10.000₫ khách thực trả = 1 điểm, làm tròn xuống. */
  EARN_PER_VND: 10_000,
  /** Mỗi đơn chỉ dùng đúng 100 điểm. */
  REDEEM_POINTS: 100,
  /** 100 điểm = giảm 10.000₫. */
  REDEEM_VALUE: 10_000,
  /** Hết hạn sau 12 tháng không giao dịch. */
  EXPIRE_MONTHS: 12,
} as const;

/** Mốc thưởng theo lần mua — customer-loyalty.md. Là 1 loại KM (promotions.md mục 6), không cộng dồn. */
export const MILESTONES: ReadonlyArray<
  { visit: number; kind: 'pct'; permille: number } | { visit: number; kind: 'gift' }
> = [
  { visit: 5, kind: 'pct', permille: 100 },
  { visit: 10, kind: 'pct', permille: 150 },
  { visit: 20, kind: 'gift' },
];

/** Ngưỡng — specs/README.md. */
export const LIMITS = {
  CASH_DIFF_ALERT: 20_000,
  SHRINK_WARN_PERMILLE: 50,
  SHRINK_DANGER_PERMILLE: 100,
  VOID_CART_FREE_PER_DAY: 3,
  TABLE_WARN_MINUTES: 90,
  CLEAR_CART_UNDO_SECONDS: 20,
  /** preorder.md (chủ dự án chốt 12/12/2026): nhắc 30 phút trước, quá giờ 15 phút. */
  PREORDER_REMIND_MINUTES: 30,
  PREORDER_LATE_MINUTES: 15,
  /** Yêu cầu chờ duyệt quá 24h tự hết hạn (approval-workflow.md). */
  APPROVAL_EXPIRE_HOURS: 24,
  /** Sửa phiếu kho: QL chỉ sửa phiếu của mình trong 30 phút (inventory.md). */
  STOCK_EDIT_MINUTES: 30,
  /** Phiếu nhập nguyên liệu > 2.000.000₫ gửi chủ duyệt (ingredients.md). */
  INGREDIENT_OWNER_APPROVE: 2_000_000,
} as const;

/** Giờ cao điểm — DESIGN.md 3.6. [giờ bắt đầu, giờ kết thúc) theo giờ VN. */
export const PEAK_HOURS: ReadonlyArray<readonly [number, number]> = [
  [11, 13],
  [17, 19],
];

/** PIN — features/auth-permissions.md + backend/04 SEC-02. */
export const PIN_LENGTH = 5;
export const PIN_MAX_FAILS = 5;
export const PIN_LOCK_MINUTES = 5;
export const SESSION_HOURS = 14;
export const PAIRING_CODE_MINUTES = 10;
export const APPROVER_TOKEN_SECONDS = 120;
