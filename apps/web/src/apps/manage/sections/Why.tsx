/**
 * "❓ Phần này để làm gì?" — giải thích kèm ví dụ ngay tại chỗ (prototype `details.why`).
 * Nội dung là chữ hướng dẫn, không phải nghiệp vụ.
 */
import type { ReactNode } from 'react';

export function Why({ what, example }: { what: ReactNode; example: ReactNode }) {
  return (
    <details className="group my-0.5 text-sm font-normal open:my-1.5 open:rounded-[10px] open:bg-info-soft open:px-3 open:pb-2.5 open:pt-1.5">
      <summary className="inline-block cursor-pointer list-none py-0.5 font-semibold text-info [&::-webkit-details-marker]:hidden">❓ Phần này để làm gì?</summary>
      <p className="m-0 mt-1.5 leading-normal text-fg">{what}</p>
      <p className="m-0 mt-1.5 leading-normal text-fg"><b>Ví dụ:</b> {example}</p>
    </details>
  );
}
