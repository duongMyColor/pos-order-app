/**
 * Chuỗi VietQR theo chuẩn EMVCo / NAPAS (PAY-01). Ứng dụng ngân hàng quét được, có sẵn số tiền và nội dung.
 */

function tlv(id: string, value: string): string {
  const len = value.length;
  return `${id}${len < 10 ? '0' : ''}${len}${value}`;
}

/** CRC-16/CCITT-FALSE (poly 0x1021, init 0xFFFF), 4 ký tự hex in hoa. */
export function crc16(data: string): string {
  let crc = 0xffff;
  for (let i = 0; i < data.length; i++) {
    crc ^= data.charCodeAt(i) << 8;
    for (let b = 0; b < 8; b++) {
      crc = crc & 0x8000 ? ((crc << 1) ^ 0x1021) & 0xffff : (crc << 1) & 0xffff;
    }
  }
  return crc.toString(16).toUpperCase().padStart(4, '0');
}

export interface VietQrInput {
  /** Mã BIN ngân hàng 6 số (VD Vietcombank 970436). */
  bankBin: string;
  accountNo: string;
  /** Số tiền (đồng). */
  amount: number;
  /** Nội dung chuyển khoản, VD `QQ1A2B3C4D`. Chỉ chữ/số, không dấu. */
  content: string;
}

export function buildVietQr({ bankBin, accountNo, amount, content }: VietQrInput): string {
  const merchant = tlv('00', 'A000000727') + tlv('01', tlv('00', bankBin) + tlv('01', accountNo)) + tlv('02', 'QRIBFTTA');
  const payload =
    tlv('00', '01') +
    tlv('01', '12') + // QR động (có số tiền)
    tlv('38', merchant) +
    tlv('53', '704') + // VND
    tlv('54', String(Math.round(amount))) +
    tlv('58', 'VN') +
    tlv('62', tlv('08', content)) +
    '6304';
  return payload + crc16(payload);
}
