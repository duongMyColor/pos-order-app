/**
 * Ảnh chứng từ (EP-36): nén ≤ 1600px JPEG → POST /uploads (R2) → khóa ảnh lưu kèm phiếu.
 * Xem ảnh: GET /files/<key> cần header xác thực (SEC-06, không cookie) nên tải bằng fetch rồi hiện qua blob URL.
 */
import { createElement, useEffect, useState, type ImgHTMLAttributes } from 'react';
import { ApiError, errorMessage, getAuth, NetworkError } from './api';

const MAX_SIDE = 1600;
const MAX_BYTES = 2 * 1024 * 1024;

function authHeaders(): Record<string, string> {
  const a = getAuth();
  const h: Record<string, string> = {};
  if (a.device) h['X-Device-Token'] = a.device;
  if (a.session) h.Authorization = `Bearer ${a.session}`;
  return h;
}

async function loadImage(file: Blob): Promise<HTMLImageElement> {
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    img.src = url;
    await img.decode();
    return img;
  } finally {
    // decode() xong là đã có điểm ảnh; giải phóng sau khi vẽ ở compressPhoto.
    setTimeout(() => URL.revokeObjectURL(url), 0);
  }
}

/** Thu nhỏ cạnh dài ≤ 1600px, xuất JPEG; giảm chất lượng dần nếu vẫn > 2 MB. */
export async function compressPhoto(file: Blob): Promise<Blob> {
  const img = await loadImage(file);
  const scale = Math.min(1, MAX_SIDE / Math.max(img.naturalWidth, img.naturalHeight));
  const w = Math.max(1, Math.round(img.naturalWidth * scale));
  const h = Math.max(1, Math.round(img.naturalHeight * scale));
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Máy không hỗ trợ xử lý ảnh');
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, w, h);
  ctx.drawImage(img, 0, 0, w, h);
  for (const q of [0.82, 0.7, 0.55, 0.4]) {
    const blob = await new Promise<Blob | null>((r) => canvas.toBlob(r, 'image/jpeg', q));
    if (blob && blob.size <= MAX_BYTES) return blob;
  }
  throw new Error('Ảnh quá lớn, chụp lại giúp');
}

/** Nén + tải lên. Trả khóa R2 để gửi kèm phiếu (trường `photo`). */
export async function uploadPhoto(file: Blob): Promise<string> {
  const blob = await compressPhoto(file);
  let res: Response;
  try {
    res = await fetch('/api/v1/uploads', { method: 'POST', headers: { ...authHeaders(), 'Content-Type': 'image/jpeg' }, body: blob });
  } catch {
    throw new NetworkError();
  }
  const json = (await res.json().catch(() => null)) as { key?: string; error?: { code: string; message: string } } | null;
  if (!res.ok || !json?.key) throw new ApiError(res.status, json?.error?.code ?? 'INTERNAL', json?.error?.message ?? `Lỗi ${res.status}`);
  return json.key;
}

/** Hook: blob URL của ảnh theo khóa R2 (null khi chưa tải xong / lỗi). */
export function usePhotoUrl(key: string | null | undefined): { url: string | null; error: string | null } {
  const [state, setState] = useState<{ url: string | null; error: string | null }>({ url: null, error: null });
  useEffect(() => {
    if (!key) {
      setState({ url: null, error: null });
      return;
    }
    let url: string | null = null;
    let alive = true;
    const path = key.split('/').map(encodeURIComponent).join('/');
    fetch(`/api/v1/files/${path}`, { headers: authHeaders() })
      .then(async (r) => {
        if (!r.ok) throw new ApiError(r.status, 'NOT_FOUND', 'Không tải được ảnh');
        const b = await r.blob();
        if (!alive) return;
        url = URL.createObjectURL(b);
        setState({ url, error: null });
      })
      .catch((e: unknown) => alive && setState({ url: null, error: errorMessage(e) }));
    return () => {
      alive = false;
      if (url) URL.revokeObjectURL(url);
    };
  }, [key]);
  return state;
}

/** Cỡ mặc định: ảnh thu nhỏ, không bao giờ giãn tràn khung (ảnh nhỏ bị Tailwind kéo theo chiều ngang). */
const PHOTO_THUMB = 'block max-h-40 w-auto max-w-full rounded border border-line object-contain';

/** <img> cho ảnh chứng từ có xác thực. */
export function Photo({ photoKey, alt = 'Ảnh chứng từ', className = PHOTO_THUMB, ...rest }: { photoKey: string | null | undefined } & ImgHTMLAttributes<HTMLImageElement>) {
  const { url, error } = usePhotoUrl(photoKey);
  if (!photoKey) return null;
  if (!url) return createElement('span', { className: 'text-sm text-muted' }, error ?? 'Đang tải ảnh…');
  return createElement('img', { src: url, alt, className, ...rest });
}
