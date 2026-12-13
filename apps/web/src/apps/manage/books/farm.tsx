/**
 * Công nợ › "Đối chiếu với trại, trả tiền" (features/raw-meat.md "Đối chiếu với trại & Trả tiền (Chủ)",
 * bookkeeping.md mục 4 "Đối chiếu trại"). Mỗi trại còn phiếu ghi nợ chưa trả là 1 khối: bảng phiếu, dòng "Máy ghi",
 * 2 ô hóa đơn trại + "Đối chiếu & trả". API `GET /raw-meat/purchases?unchecked=1`, `POST /raw-meat/farm-reconcile`.
 */
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import clsx from 'clsx';
import { useMemo, useState } from 'react';
import { formatClock, formatVnd, uuidv7 } from '@pos/shared';
import { Button, EmptyState, Field, InfoBox, Input, Seg, toast } from '../../../design-system/components';
import { api, errorMessage } from '../../../shared/api';
import { PhotoButton } from '../tabs/PhotoField';
import { Card } from './ui';

interface Buy {
  id: string;
  day: string;
  raw_name: string;
  con: number;
  amount: number;
  supplier: string;
  payment: 'debt' | 'cash' | 'bank';
  paid: boolean;
  photo: string;
  staff_name: string | null;
  flag: { invoice_con: number; invoice_amount: number; pos_con: number; pos_amount: number } | null;
  void: boolean;
  created_at: string;
}
const dm = (day: string) => `${day.slice(8, 10)}/${day.slice(5, 7)}`;
const digits = (v: string) => v.replace(/\D/g, '');
const th = 'px-2 py-2 text-left text-xs font-semibold uppercase tracking-[.04em] text-muted';

export function FarmRecon() {
  const q = useQuery({ queryKey: ['raw', 'farm'], queryFn: () => api<{ items: Buy[] }>('GET', '/raw-meat/purchases?unchecked=1') });
  const groups = useMemo(() => {
    const m = new Map<string, Buy[]>();
    const rows = (q.data?.items ?? []).filter((b) => b.payment === 'debt' && !b.paid && !b.void);
    for (const b of rows.sort((a, b) => a.created_at.localeCompare(b.created_at))) m.set(b.supplier, [...(m.get(b.supplier) ?? []), b]);
    return [...m.entries()];
  }, [q.data]);
  return (
    <Card title="Đối chiếu với trại, trả tiền">
      <span className="text-sm text-muted">
        Quản lý ghi phiếu mua (ghi nợ). Khi trả tiền, so tổng số con, tổng tiền máy ghi với hóa đơn của trại. Khớp thì trả. Lệch là có con được khai thiếu hoặc khai thừa.
      </span>
      {!q.data ? (
        <EmptyState>{q.error ? errorMessage(q.error) : 'Đang tải…'}</EmptyState>
      ) : !groups.length ? (
        <div className="rounded border border-dashed border-line p-4 text-center text-muted">Không còn phiếu ghi nợ nào chưa trả.</div>
      ) : (
        groups.map(([supplier, items]) => <FarmBlock key={supplier} supplier={supplier} items={items} />)
      )}
    </Card>
  );
}

function FarmBlock({ supplier, items }: { supplier: string; items: Buy[] }) {
  const qc = useQueryClient();
  const [invCon, setInvCon] = useState('');
  const [invAmount, setInvAmount] = useState('');
  const [method, setMethod] = useState<'bank' | 'cash'>('bank');
  const [res, setRes] = useState<{ matched: boolean; message: string; diff_con?: number; diff_amount?: number } | null>(null);
  const sumCon = items.reduce((n, b) => n + b.con, 0);
  const sumAmount = items.reduce((n, b) => n + b.amount, 0);
  const byType = Object.entries(items.reduce<Record<string, number>>((a, b) => ((a[b.raw_name] = (a[b.raw_name] ?? 0) + b.con), a), {}));
  const days = [...new Set(items.map((b) => dm(b.day)))];
  const flagged = items.find((b) => b.flag);
  const m = useMutation({
    mutationFn: () =>
      api<{ matched: boolean; message: string; diff_con?: number; diff_amount?: number }>(
        'POST',
        '/raw-meat/farm-reconcile',
        { supplier, buy_ids: items.map((b) => b.id), invoice_con: Number(invCon), invoice_amount: Number(invAmount), method },
        { idempotencyKey: uuidv7() },
      ),
    onSuccess: (r) => {
      setRes(r);
      toast(r.message, r.matched ? 'default' : 'danger');
      if (r.matched) (setInvCon(''), setInvAmount(''));
      void qc.invalidateQueries({ queryKey: ['raw'] });
      void qc.invalidateQueries({ queryKey: ['books'] });
    },
    onError: (e) => toast(errorMessage(e), 'danger'),
  });
  return (
    <div className={clsx('flex flex-col gap-2 rounded border p-3', flagged ? 'border-danger' : 'border-line')}>
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <b>{supplier}</b>
        <span className="text-sm text-muted">{items.length} phiếu · {days.join(', ')}</span>
      </div>
      <div className="overflow-x-auto">
        <table className="w-full min-w-[640px] text-[15px]">
          <thead>
            <tr className="border-b border-line">
              <th className={th}>Ngày</th>
              <th className={th}>Loại</th>
              <th className={clsx(th, 'text-right')}>Số con</th>
              <th className={clsx(th, 'text-right')}>Tiền</th>
              <th className={th}>Người ghi</th>
              <th className={th}>Phiếu giao</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-line">
            {items.map((b) => (
              <tr key={b.id} className={clsx(b.flag && 'bg-danger-soft')}>
                <td className="whitespace-nowrap p-2">{dm(b.day)} {formatClock(Date.parse(b.created_at))}</td>
                <td className="p-2">{b.raw_name}</td>
                <td className="p-2 text-right">{b.con}</td>
                <td className="whitespace-nowrap p-2 text-right">{formatVnd(b.amount)}</td>
                <td className="p-2">{b.staff_name}</td>
                <td className="p-2"><PhotoButton photoKey={b.photo} title="Ảnh phiếu giao" /></td>
              </tr>
            ))}
            <tr className="font-bold">
              <td className="p-2" colSpan={2}>Máy ghi</td>
              <td className="whitespace-nowrap p-2 text-right">{sumCon} con</td>
              <td className="whitespace-nowrap p-2 text-right">{formatVnd(sumAmount)}</td>
              <td className="p-2 text-sm font-normal text-muted" colSpan={2}>{byType.map(([n, c]) => `${n} ${c}`).join(' · ')}</td>
            </tr>
          </tbody>
        </table>
      </div>
      {flagged?.flag ? (
        <InfoBox tone="danger">
          Lệch với hóa đơn trại: trại tính {flagged.flag.invoice_con} con · {formatVnd(flagged.flag.invoice_amount)}, máy ghi {flagged.flag.pos_con} con · {formatVnd(flagged.flag.pos_amount)}. Hỏi quản lý, xem ảnh phiếu giao.
        </InfoBox>
      ) : null}
      <div className="grid grid-cols-[1fr_1fr_auto] items-end gap-2 max-[760px]:grid-cols-1">
        <Field label="Hóa đơn trại: số con">
          <Input inputMode="numeric" placeholder={String(sumCon)} value={invCon} onChange={(e) => (setInvCon(digits(e.target.value)), setRes(null))} />
        </Field>
        <Field label="Hóa đơn trại: số tiền">
          <Input inputMode="numeric" placeholder={String(sumAmount)} value={invAmount} onChange={(e) => (setInvAmount(digits(e.target.value)), setRes(null))} />
        </Field>
        <div className="flex flex-wrap items-center gap-2">
          <Seg className="flex-none" value={method} onChange={setMethod} options={[{ value: 'bank', label: 'Chuyển khoản' }, { value: 'cash', label: 'Tiền két' }]} />
          <Button variant="primary" className="min-h-[44px]" disabled={invCon === '' || invAmount === '' || m.isPending} onClick={() => m.mutate()}>
            Đối chiếu &amp; trả
          </Button>
        </div>
      </div>
      {res && !res.matched ? (
        <InfoBox tone="danger">
          Lệch với hóa đơn trại{res.diff_con ? ` · số con ${res.diff_con > 0 ? '+' : ''}${res.diff_con}` : ''}
          {res.diff_amount ? ` · tiền ${res.diff_amount > 0 ? '+' : ''}${formatVnd(res.diff_amount)}` : ''} — chưa cho trả. Xem ảnh phiếu giao, hỏi quản lý.
        </InfoBox>
      ) : null}
      {res?.matched ? <InfoBox tone="info">{res.message}</InfoBox> : null}
    </div>
  );
}
