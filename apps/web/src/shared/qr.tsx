/** Vẽ mã QR (VietQR, Zalo OA) bằng qrcode-generator → SVG. */
import qrcode from 'qrcode-generator';
import { useMemo } from 'react';

export function QrCode({ text, size = 160 }: { text: string; size?: number }) {
  const svg = useMemo(() => {
    const qr = qrcode(0, 'M');
    qr.addData(text, 'Byte');
    qr.make();
    return qr.createSvgTag({ cellSize: 4, margin: 2, scalable: true });
  }, [text]);
  return <div className="bg-white p-1" style={{ width: size, height: size }} dangerouslySetInnerHTML={{ __html: svg }} />;
}
