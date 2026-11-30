import React from 'react';
import Select from '../../../shared/components/Select';
import { Repeat } from 'lucide-react';

const REPEAT_OPTIONS = [
  { value: 'Weekly', label: 'Every week' },
  { value: 'Fortnightly', label: 'Every 2 weeks' },
  { value: 'Monthly', label: 'Every month' },
];

/**
 * "Repeat this order" choice on the supply cart. When switched on, the cart is placed now as usual and the same
 * items are ordered again on the chosen schedule.
 */
const RepeatOrderOption = ({ enabled, frequency, onChange }) => (
  <div data-testid="repeat-option" className="bg-white rounded-3xl p-4 sm:p-5 border border-slate-200/90 shadow-sm">
    <label className="flex items-start gap-3 cursor-pointer">
      <input
        type="checkbox"
        data-testid="repeat-toggle"
        checked={enabled}
        onChange={(event) => onChange({ enabled: event.target.checked, frequency })}
        className="mt-1 h-4 w-4 accent-slate-900 shrink-0"
      />
      <span className="flex-1 min-w-0">
        <span className="flex items-center gap-2 text-sm font-black text-slate-900">
          <Repeat className="w-4 h-4 text-slate-500" /> Repeat this order
        </span>
        <span className="block text-[11px] text-slate-500 mt-0.5 leading-snug">
          Order the same items again automatically. You can pause, change or cancel it any time from Recurring Orders.
        </span>
      </span>
    </label>

    {enabled && (
      <div className="mt-4 pl-7 space-y-2">
        <label htmlFor="repeat-frequency" className="block text-[10px] font-black uppercase tracking-widest text-slate-400">
          How often <span className="text-red-500" aria-hidden="true">*</span>
        </label>
        <Select
          id="repeat-frequency"
          data-testid="repeat-frequency"
          value={frequency}
          onChange={(event) => onChange({ enabled, frequency: event.target.value })}
          className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5 text-xs font-bold text-slate-800 focus:outline-none focus:ring-2 focus:ring-slate-900/20"
        >
          {REPEAT_OPTIONS.map((option) => (
            <option key={option.value} value={option.value}>{option.label}</option>
          ))}
        </Select>
        <p className="text-[10px] text-slate-500 leading-snug">
          Each repeat is priced at the supplier&apos;s rates on that day. We will notify you, and you pay the platform fee
          to confirm each one. Items the supplier no longer offers are left out.
        </p>
      </div>
    )}
  </div>
);

export default RepeatOrderOption;
