import React from 'react';
import FieldLabel from '../../../shared/components/FieldLabel';
import FreeDeliveryHint from './FreeDeliveryHint';

const inputClass = 'w-full px-5 py-3.5 bg-slate-50 border border-slate-100 rounded-2xl text-xs font-bold text-slate-900 outline-none focus:bg-white focus:border-slate-900 transition-all placeholder:text-slate-300 disabled:opacity-50';
const labelClass = 'text-[9px] font-black uppercase tracking-widest text-slate-400 ml-1';

/**
 * The rest of the per-product free-delivery rule, next to the "MOV for free delivery (₹)" box:
 * a minimum quantity, and (only when both a minimum amount and a minimum quantity are set) whether
 * one of them or both must be reached. Then the plain-words hint.
 *
 * `form` / `setForm` are the surrounding form's state, so this works in both the add and edit forms.
 */
const FreeDeliveryRuleFields = ({ form, setForm }) => {
  const bothSet = Number(form.movFreeDelivery) > 0 && Number(form.freeDeliveryMinQty) > 0;
  return (
    <div className="space-y-3" data-testid="free-delivery-rule">
      <div className="grid grid-cols-2 gap-4">
        <div className="space-y-1.5 text-left">
          <FieldLabel
            className={labelClass}
            hint={'Minimum quantity (in units) of THIS product for free delivery. Enter 0 to not use a quantity minimum. You can use it together with, or instead of, the amount.'}>
            MIN QTY FOR FREE DELIVERY
          </FieldLabel>
          <input
            type="number"
            min="0"
            value={form.freeDeliveryMinQty ?? 0}
            onChange={(e) => setForm({ ...form, freeDeliveryMinQty: e.target.value })}
            placeholder="0"
            data-testid="free-delivery-min-qty"
            className={inputClass}
          />
        </div>
        <div className="space-y-1.5 text-left">
          <FieldLabel
            className={labelClass}
            hint={'When you set both an amount and a quantity: "Either one" frees delivery when the vendor reaches the amount or the quantity. "Both" needs the amount and the quantity.'}>
            WHEN TO APPLY
          </FieldLabel>
          <select
            value={form.freeDeliveryMode === 'all' ? 'all' : 'any'}
            onChange={(e) => setForm({ ...form, freeDeliveryMode: e.target.value })}
            disabled={!bothSet}
            data-testid="free-delivery-mode"
            className={inputClass}>
            <option value="any">Either one is enough</option>
            <option value="all">Both are needed</option>
          </select>
        </div>
      </div>
      <FreeDeliveryHint amount={form.movFreeDelivery} qty={form.freeDeliveryMinQty} mode={form.freeDeliveryMode} />
    </div>
  );
};

export default FreeDeliveryRuleFields;
