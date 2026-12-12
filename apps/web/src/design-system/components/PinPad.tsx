/**
 * CMP-P-14 PinPad — 5 chấm (PIN 5 số), tự gửi khi đủ 5 số; phím 3 cột 76×54px chữ 19px.
 * Gõ được bằng bàn phím thật (LAY-11): số, Backspace.
 */
import clsx from 'clsx';
import { useEffect, useState } from 'react';
import { PIN_LENGTH } from '@pos/shared';

export function PinPad({ onSubmit, busy, error }: { onSubmit: (pin: string) => void; busy?: boolean; error?: string | null }) {
  const [pin, setPin] = useState('');

  useEffect(() => {
    if (error) setPin('');
  }, [error]);

  const press = (d: string) => {
    if (busy) return;
    const next = (pin + d).slice(0, PIN_LENGTH);
    if (next.length === PIN_LENGTH) {
      setPin('');
      onSubmit(next);
    } else setPin(next);
  };
  const back = () => setPin((p) => p.slice(0, -1));

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (/^\d$/.test(e.key)) press(e.key);
      else if (e.key === 'Backspace') back();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  return (
    <div className="flex flex-col items-center gap-4">
      <div className="flex gap-3" aria-label={`Đã nhập ${pin.length} số`}>
        {Array.from({ length: PIN_LENGTH }, (_, i) => (
          <span key={i} className={clsx('h-3.5 w-3.5 rounded-full border-2', i < pin.length ? 'border-accent bg-accent' : 'border-line')} />
        ))}
      </div>
      {error ? <div className="text-sm font-semibold text-danger">{error}</div> : <div className="h-[18px]" />}
      <div className="grid grid-cols-3 gap-2.5">
        {['1', '2', '3', '4', '5', '6', '7', '8', '9'].map((d) => (
          <button key={d} type="button" disabled={busy} onClick={() => press(d)} className="h-[54px] w-[76px] rounded-btn border border-line bg-surface text-[19px] font-semibold hover:bg-surface-2 active:bg-surface-2">
            {d}
          </button>
        ))}
        <span />
        <button type="button" disabled={busy} onClick={() => press('0')} className="h-[54px] w-[76px] rounded-btn border border-line bg-surface text-[19px] font-semibold hover:bg-surface-2">
          0
        </button>
        <button type="button" aria-label="Xóa" onClick={back} className="h-[54px] w-[76px] rounded-btn text-[19px] text-muted hover:bg-surface-2">
          ⌫
        </button>
      </div>
    </div>
  );
}
