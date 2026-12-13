/** Quản lý › Kho (ui/management-panel.md v0.2 › Kho), bố cục theo prototype. */
import { useQuery } from '@tanstack/react-query';
import { lazy, Suspense, useState } from 'react';
import { Tabs } from '../../../design-system/components';
import { api } from '../../../shared/api';
import { can, isManager } from '../session';
import type { StockView } from '../tabs/Stock';
import { loading } from './Panel';

const Stock = lazy(() => import('../tabs/Stock'));
const RawMeat = lazy(() => import('../tabs/RawMeat'));
const Ingredients = lazy(() => import('../tabs/Ingredients'));

type KhoTab = StockView | 'ing';

/** Số đỏ trên tab Nguyên liệu = số nguyên liệu cần mua (management-panel.md › Kho). */
function useNeedBuy(enabled: boolean) {
  const q = useQuery({
    queryKey: ['ing', 'need-buy'],
    enabled,
    queryFn: () => api<{ items: Array<{ off: boolean; need_buy: boolean; urgent: boolean }> }>('GET', '/ingredients'),
    staleTime: 60_000,
  });
  return q.data?.items.filter((i) => !i.off && (i.need_buy || i.urgent)).length ?? 0;
}

export function StockSection() {
  const [tab, setTab] = useState<KhoTab>('today');
  const [product, setProduct] = useState<string | null>(null);
  const mgr = isManager();
  const needBuy = useNeedBuy(mgr);
  const tabs: Array<{ value: KhoTab; label: string; count?: number }> = [
    { value: 'today', label: 'Dòng thịt hôm nay' },
    { value: 'count', label: 'Chốt kho cuối ngày' },
    { value: 'ing', label: 'Nguyên liệu', count: needBuy },
    { value: 'history', label: 'Lịch sử kho' },
    { value: 'catalog', label: 'Danh mục & ngưỡng' },
  ];
  return (
    <div className="flex flex-col gap-3.5">
      <div className="max-w-full self-start">
        <Tabs value={tab} onChange={(v) => (setTab(v), setProduct(null))} tabs={tabs} />
      </div>
      <Suspense fallback={loading}>
        {tab === 'ing' ? (
          <Ingredients />
        ) : (
          <Stock
            view={tab}
            product={product}
            onProduct={setProduct}
            onGo={(v, pid) => {
              setTab(v);
              setProduct(pid ?? null);
              window.scrollTo({ top: 0 });
            }}
            after={mgr && can('stock.raw') !== 'no' ? <Suspense fallback={loading}><RawMeat /></Suspense> : null}
          />
        )}
      </Suspense>
    </div>
  );
}
