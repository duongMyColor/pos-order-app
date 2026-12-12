/** CMP-P-05 ItemPickerModal: đơn vị → tùy chọn → ghi chú → số lượng → [Thêm vào giỏ]. */
import clsx from 'clsx';
import { useState } from 'react';
import { formatMoney, formatVnd, type MenuItem } from '@pos/shared';
import { Button, Input, Modal, QtyStepper } from '../../design-system/components';
import { addLine, unitPriceFor, unitState, usePos } from './store';
import { sendCartMirror } from './sync';

const NOTE_CHIPS = ['Chặt nhỏ', 'Không da', 'Để riêng nước chấm', 'Ít cơm'];

export function ItemPicker({ item, onClose }: { item: MenuItem; onClose: () => void }) {
  const catalog = usePos((s) => s.catalog)!;
  // Đơn Grab/Shopee hiện giá kênh; giỏ hàng tự áp giá kênh khi tính (delivery.md).
  const source = usePos((s) => (s.orderType === 'delivery' ? s.source : null));
  const units = catalog.units.filter((u) => u.item_id === item.id);
  const groups = catalog.option_groups.filter((g) => item.option_group_ids.includes(g.id));
  const firstSellable = units.find((u) => unitState(u, item, catalog.stock).sellable);
  const [unitId, setUnitId] = useState(firstSellable && item.default_unit_id && unitState(units.find((u) => u.id === item.default_unit_id)!, item, catalog.stock).sellable ? item.default_unit_id : firstSellable?.id ?? '');
  const [opts, setOpts] = useState<string[]>([]);
  const [note, setNote] = useState('');
  const [qty, setQty] = useState(1);
  const unit = units.find((u) => u.id === unitId);
  const chosen = catalog.options.filter((o) => opts.includes(o.id));
  const each = (unit ? unitPriceFor(unit, source) : 0) + chosen.reduce((a, o) => a + o.extra_price, 0);

  const toggle = (groupId: string, optionId: string, multi: boolean) => {
    setOpts((cur) => {
      if (multi) return cur.includes(optionId) ? cur.filter((x) => x !== optionId) : [...cur, optionId];
      const others = cur.filter((x) => catalog.options.find((o) => o.id === x)?.group_id !== groupId);
      return cur.includes(optionId) ? others : [...others, optionId];
    });
  };

  const add = () => {
    if (!unit) return;
    addLine({
      item_id: item.id,
      unit_id: unit.id,
      item_name: item.name,
      unit_name: unit.name,
      qty,
      unit_price: unit.price,
      options: chosen.map((o) => ({ id: o.id, name: o.name, extra_price: o.extra_price })),
      note: note.trim(),
    });
    sendCartMirror();
    onClose();
  };

  return (
    <Modal
      title={item.name}
      onClose={onClose}
      wide
      footer={
        <>
          <QtyStepper value={qty} onChange={setQty} />
          <Button variant="primary" size="lg" className="flex-1" disabled={!unit} onClick={add}>
            Thêm vào giỏ · {formatVnd(each * qty)}
          </Button>
        </>
      }
    >
      <form
        className="flex flex-col gap-4"
        onSubmit={(e) => {
          e.preventDefault();
          add();
        }}
      >
        <div>
          <div className="mb-2 text-label font-semibold uppercase text-muted">Đơn vị</div>
          <div className="grid grid-cols-[repeat(auto-fill,minmax(120px,1fr))] gap-2">
            {units.map((u) => {
              const ok = unitState(u, item, catalog.stock).sellable;
              return (
                <button
                  key={u.id}
                  type="button"
                  disabled={!ok}
                  aria-pressed={u.id === unitId}
                  onClick={() => setUnitId(u.id)}
                  className={clsx('flex min-h-[64px] flex-col items-start justify-center rounded border-2 px-3 py-2 text-left disabled:opacity-50', u.id === unitId ? 'border-accent bg-accent-soft' : 'border-line bg-surface')}
                >
                  <span className="text-md font-semibold">{u.name}</span>
                  <span className="text-sm font-semibold text-accent">{ok ? formatMoney(unitPriceFor(u, source)) : 'Hết'}</span>
                </button>
              );
            })}
          </div>
        </div>
        {groups.map((g) => (
          <div key={g.id}>
            <div className="mb-2 text-label font-semibold uppercase text-muted">
              {g.name} {g.multi ? '(chọn nhiều)' : '(chọn 1)'}
            </div>
            <div className="flex flex-col gap-1">
              {catalog.options
                .filter((o) => o.group_id === g.id)
                .map((o) => (
                  <label key={o.id} className="flex min-h-[44px] cursor-pointer items-center gap-3 rounded-btn px-2 hover:bg-surface-2">
                    <input type={g.multi ? 'checkbox' : 'radio'} name={g.id} className="h-5 w-5 accent-[var(--accent)]" checked={opts.includes(o.id)} onChange={() => toggle(g.id, o.id, g.multi)} onClick={() => !g.multi && opts.includes(o.id) && toggle(g.id, o.id, false)} />
                    <span className="flex-1">{o.name}</span>
                    {o.extra_price ? <span className="text-muted">+{formatMoney(o.extra_price)}</span> : null}
                  </label>
                ))}
            </div>
          </div>
        ))}
        <div>
          <div className="mb-2 text-label font-semibold uppercase text-muted">Ghi chú bếp</div>
          <div className="mb-2 flex flex-wrap gap-2">
            {NOTE_CHIPS.map((n) => (
              <button key={n} type="button" onClick={() => setNote((cur) => (cur ? `${cur}, ${n.toLowerCase()}` : n))} className="h-9 rounded-full border border-line px-3 text-sm hover:bg-surface-2">
                {n}
              </button>
            ))}
          </div>
          <Input value={note} maxLength={200} onChange={(e) => setNote(e.target.value)} placeholder="VD: chặt miếng nhỏ" />
        </div>
      </form>
    </Modal>
  );
}
