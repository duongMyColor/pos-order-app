/** Chụp / chọn ảnh chứng từ → tải lên R2 (EP-36) → trả khóa ảnh. Xem ảnh có xác thực qua shared/photo.ts. */
import { useRef, useState } from 'react';
import { Button, Modal } from '../../../design-system/components';
import { errorMessage } from '../../../shared/api';
import { Photo, uploadPhoto } from '../../../shared/photo';

export function PhotoField({ value, onChange, label = 'Chụp ảnh' }: { value: string | null; onChange: (key: string | null) => void; label?: string }) {
  const ref = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  return (
    <div className="flex flex-col gap-2">
      <input
        ref={ref}
        type="file"
        accept="image/*"
        capture="environment"
        className="hidden"
        onChange={async (e) => {
          const f = e.target.files?.[0];
          e.target.value = '';
          if (!f) return;
          setBusy(true);
          setError(null);
          try {
            onChange(await uploadPhoto(f));
          } catch (x) {
            setError(x instanceof Error && !('status' in x) ? x.message : errorMessage(x));
          } finally {
            setBusy(false);
          }
        }}
      />
      {value ? <Photo photoKey={value} className="max-h-40 w-fit rounded border border-line object-contain" /> : null}
      <div className="flex gap-2">
        <Button size="sm" disabled={busy} onClick={() => ref.current?.click()}>
          {busy ? 'Đang tải ảnh…' : value ? 'Chụp lại' : label}
        </Button>
        {value ? (
          <Button size="sm" variant="ghost" onClick={() => onChange(null)}>
            Bỏ ảnh
          </Button>
        ) : null}
      </div>
      {error ? <span className="text-sm text-danger">{error}</span> : null}
    </div>
  );
}

/** Nút "Ảnh" mở ảnh chứng từ trong modal. */
export function PhotoButton({ photoKey, title = 'Ảnh chứng từ' }: { photoKey: string | null | undefined; title?: string }) {
  const [open, setOpen] = useState(false);
  if (!photoKey) return null;
  return (
    <>
      <Button size="sm" variant="ghost" onClick={() => setOpen(true)}>
        Ảnh
      </Button>
      {open ? (
        <Modal title={title} wide onClose={() => setOpen(false)}>
          <Photo photoKey={photoKey} className="mx-auto max-h-[70vh] w-auto rounded object-contain" />
        </Modal>
      ) : null}
    </>
  );
}
