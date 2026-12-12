import { create } from 'zustand';
import type { PermMatrix } from '@pos/shared';

export interface ManageSession {
  token: string;
  staff: { id: string; name: string; role_id: string; base: string };
  permissions: PermMatrix;
}

export const useManage = create<{ session: ManageSession | null; storeName: string }>(() => ({ session: null, storeName: 'Quán Quay' }));

export function can(key: string): 'yes' | 'ask' | 'no' {
  const s = useManage.getState().session;
  if (!s) return 'no';
  if (s.staff.base === 'owner') return 'yes';
  const v = s.permissions[key];
  if (v === true || v === 'yes') return 'yes';
  if (v === 'ask') return 'ask';
  if (typeof v === 'number') return v > 0 ? 'yes' : 'no';
  return 'no';
}

export const isManager = () => ['owner', 'manager'].includes(useManage.getState().session?.staff.base ?? '');
