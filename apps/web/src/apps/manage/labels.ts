/** Nhãn tiếng Việt dùng chung cho các tab Quản lý (expense.md "7 Danh mục chi", approval-workflow.md). */
export const EXPENSE_CATS = [
  ['nhapthit', 'Nhập thịt'],
  ['nhapphu', 'Nhập phụ'],
  ['than', 'Than, gas'],
  ['da', 'Đá'],
  ['dien', 'Điện nước'],
  ['luong', 'Lương'],
  ['khac', 'Khác'],
] as const;
export const EXPENSE_CAT_LABEL: Record<string, string> = Object.fromEntries(EXPENSE_CATS);

export const APPROVAL_TYPE_LABEL: Record<string, string> = {
  expense: 'Chi vượt hạn mức',
  stock_edit: 'Sửa phiếu kho',
  stock_void: 'Hủy phiếu kho',
  ingredient_purchase: 'Nhập nguyên liệu',
};
