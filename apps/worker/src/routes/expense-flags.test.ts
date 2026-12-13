import { describe, expect, it } from 'vitest';
import { expenseFlags } from './shifts';

const row = (id: string, amount: number, min: number, extra: Partial<Parameters<typeof expenseFlags>[0][number]> = {}) => ({
  id, staff_id: 'linh', category: 'khac', amount, source: 'cash', ref_type: null, voided_at: null, status: 'done', created_at: min * 60_000, ...extra,
});

describe('expenseFlags (Sổ chi: Sát hạn mức / Có thể chia nhỏ)', () => {
  it('gắn nhãn như prototype: 190k + 195k, hạn mức 200k, cách 35 phút', () => {
    const f = expenseFlags([row('a', 190_000, 0), row('b', 195_000, 35)], () => 200_000);
    expect(f.get('a')).toEqual(['near_limit', 'split']);
    expect(f.get('b')).toEqual(['near_limit', 'split']);
  });
  it('khác loại, quá 60 phút, chuyển khoản, đã xóa hoặc Chủ → không gắn', () => {
    const f = expenseFlags(
      [row('a', 150_000, 0), row('b', 150_000, 61), row('c', 150_000, 10, { category: 'da' }), row('d', 150_000, 5, { source: 'bank' }), row('e', 150_000, 6, { voided_at: 1 })],
      () => 200_000,
    );
    expect(f.size).toBe(0);
    expect(expenseFlags([row('a', 199_000, 0)], () => Number.MAX_SAFE_INTEGER).size).toBe(0);
  });
});
