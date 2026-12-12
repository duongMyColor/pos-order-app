/**
 * Âm báo (CMP-P-23) bằng Web Audio API — tạo tiếng "ting" bằng oscillator, không cần tải file.
 * Bật/tắt trong Cài đặt.
 */
const KEY = 'qq-sound';
let ctx: AudioContext | null = null;

export const soundEnabled = () => localStorage.getItem(KEY) !== 'off';
export const setSoundEnabled = (on: boolean) => localStorage.setItem(KEY, on ? 'on' : 'off');

export function ting() {
  if (!soundEnabled()) return;
  try {
    const AC = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AC) return;
    ctx = ctx ?? new AC();
    const t = ctx.currentTime;
    for (const [freq, start] of [
      [1318.5, 0],
      [1760, 0.12],
    ] as const) {
      const o = ctx.createOscillator();
      const g = ctx.createGain();
      o.type = 'sine';
      o.frequency.value = freq;
      g.gain.setValueAtTime(0.0001, t + start);
      g.gain.exponentialRampToValueAtTime(0.3, t + start + 0.01);
      g.gain.exponentialRampToValueAtTime(0.0001, t + start + 0.45);
      o.connect(g).connect(ctx.destination);
      o.start(t + start);
      o.stop(t + start + 0.5);
    }
  } catch {
    /* thiết bị không hỗ trợ âm thanh */
  }
}
