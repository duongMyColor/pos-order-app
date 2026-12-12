/**
 * Lớp tương thích: các tab Chờ duyệt / Ca-Két / Kho dùng tên cũ; mọi xử lý ảnh nằm ở shared/photo.ts + tabs/PhotoField.tsx.
 */
import { Photo, uploadPhoto } from '../../shared/photo';
import { PhotoField } from './tabs/PhotoField';

export { uploadPhoto };
export const PhotoInput = PhotoField;
export function AuthPhoto({ k, className }: { k: string; className?: string }) {
  return <Photo photoKey={k} className={className} />;
}
