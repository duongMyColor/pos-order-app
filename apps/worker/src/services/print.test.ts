import { describe, expect, it } from 'vitest';
import { ascii, buildKitchen, COLS } from './print';

const text = (b64: string) => Buffer.from(b64, 'base64').toString('latin1');

describe('print (PRN-04)', () => {
  it('bỏ dấu tiếng Việt và ký tự đặc biệt thành ASCII', () => {
    expect(ascii('PHIẾU BẾP — NẤU CƠM/BÚN · Đơn “A” 1.000₫')).toBe('PHIEU BEP - NAU COM/BUN . Don "A" 1.000d');
  });

  it('phiếu bếp có số thứ tự, món, ghi chú, lệnh cắt giấy, không ký tự lạ', () => {
    const out = text(
      buildKitchen({
        station_name: 'Nấu cơm/bún',
        queue_no: 7,
        code: '20261212-007',
        at: Date.UTC(2026, 11, 12, 3, 5),
        channel_label: 'Quầy',
        is_dine_in: false,
        lines: [{ item_name: 'Cơm vịt quay', unit_name: 'Phần', qty: 2, unit_price: 45000, options: [{ name: 'Thêm cơm' }], note: 'ít mỡ' }] as never,
      }),
    );
    expect(out).toContain('PHIEU BEP - NAU COM/BUN');
    expect(out).toContain('So 7');
    expect(out).toContain('Don #20261212-007 | 10:05 | Quay');
    expect(out).toContain('[x2] Com vit quay Phan');
    expect(out).toContain('+ Them com');
    expect(out).toContain('>> it mo');
    expect(out).toContain('='.repeat(COLS));
    expect(out).not.toContain('?');
    expect(out.endsWith('\x1dVB\x00')).toBe(true);
  });
});
