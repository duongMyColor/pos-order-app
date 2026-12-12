/**
 * Định dạng hiển thị — design-system/04-typography.md TYP-05, TYP-06.
 * Đối tượng Intl tạo 1 lần, dùng lại.
 */
const nf = new Intl.NumberFormat('vi-VN', { maximumFractionDigits: 0 });
const nf1 = new Intl.NumberFormat('vi-VN', { maximumFractionDigits: 1 });

/** `165000` → `"165.000"` (giỏ hàng, ô món, màn khách). */
export function formatMoney(vnd: number): string {
  return nf.format(vnd);
}

/** `194400` → `"194.400₫"` (tổng tiền, tiền thừa, hóa đơn). */
export function formatVnd(vnd: number): string {
  return `${nf.format(vnd)}₫`;
}

/** `12500000` → `"12,5tr"`, `143000` → `"143k"` (KPI Quản lý). */
export function formatMoneyShort(vnd: number): string {
  const abs = Math.abs(vnd);
  if (abs >= 1_000_000) return `${nf1.format(vnd / 1_000_000)}tr`;
  if (abs >= 1_000) return `${nf.format(Math.round(vnd / 1_000))}k`;
  return nf.format(vnd);
}

/** Gram → `"3,5 kg"`; dưới 1 kg hiện gram: `"300 g"`. */
export function formatWeight(grams: number): string {
  if (Math.abs(grams) >= 1000) return `${nf1.format(grams / 1000)} kg`;
  return `${nf.format(grams)} g`;
}

/** Phần nghìn → `"2,5%"`. */
export function formatPermille(permille: number): string {
  return `${nf1.format(permille / 10)}%`;
}

/** SĐT che giữa: `0947123456` → `"0947***456"` (SEC-14). */
export function maskPhone(phone: string): string {
  if (phone.length < 7) return phone;
  return `${phone.slice(0, 4)}***${phone.slice(-3)}`;
}

/** Bỏ dấu tiếng Việt để tìm kiếm: "Cơm vịt" → "com vit". */
export function foldVietnamese(text: string): string {
  return text
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'D')
    .toLowerCase()
    .trim();
}

/** Tìm mờ không dấu: mọi từ của truy vấn phải xuất hiện trong tên. */
export function matchesSearch(name: string, query: string): boolean {
  const q = foldVietnamese(query);
  if (!q) return true;
  const n = foldVietnamese(name);
  return q.split(/\s+/).every((word) => n.includes(word));
}
