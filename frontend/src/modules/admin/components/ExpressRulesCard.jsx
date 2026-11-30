import React from 'react';
import Select from '../../../shared/components/Select';
import { Zap, Plus, Trash2 } from 'lucide-react';
import { describeRule, validateExpressRules } from '@/lib/dropoff';

const DAY_CHOICES = [
  { value: 0, label: 'The same day' },
  { value: 1, label: 'The next day' },
  { value: 2, label: '2 days later' },
  { value: 3, label: '3 days later' },
  { value: 4, label: '4 days later' },
  { value: 5, label: '5 days later' },
  { value: 6, label: '6 days later' },
  { value: 7, label: '7 days later' },
];

/** A plain-words summary of the rule, or what is still missing while the admin is typing. */
const summaryOf = (rule) => {
  const checked = validateExpressRules([{ ...rule, serviceType: rule.serviceType?.trim() || 'This service' }]);
  return checked.ok ? describeRule(checked.rules[0]) : checked.message.replace(/^Rule 1( (.*?))?: /, '');
};

const inputClass = 'w-full px-3 py-2.5 bg-slate-50 border border-slate-200 rounded-sm text-xs font-bold text-slate-900 focus:bg-white focus:border-slate-900 outline-none transition-all';
const labelClass = 'block text-[9px] font-black text-slate-400 uppercase tracking-widest mb-1';

let counter = 0;
const newRule = () => ({
  id: `rule-${Date.now().toString(36)}-${(counter += 1)}`,
  serviceType: '',
  enabled: true,
  cutoffTime: '13:00',
  daysBeforeCutoff: 0,
  timeBeforeCutoff: '18:00',
  daysAfterCutoff: 1,
  timeAfterCutoff: '09:00',
});

/**
 * Admin: express delivery rules per service type. For each service type the admin chooses the pickup cut-off
 * time, and for pickups before / after it, which day and from what time the drop-off is promised.
 * A rule can also be switched off, meaning that service type has no express delivery.
 */
export default function ExpressRulesCard({ rules, onChange, suggestions = [] }) {
  const update = (index, patch) => onChange(rules.map((rule, i) => (i === index ? { ...rule, ...patch } : rule)));
  const remove = (index) => onChange(rules.filter((_, i) => i !== index));

  return (
    <div className="bg-white rounded-sm border border-slate-200 overflow-hidden shadow-sm" data-testid="express-rules-card">
      <div className="p-6 bg-amber-50/40 border-b border-amber-100 flex items-center justify-between gap-4">
        <div className="flex items-center gap-4">
          <div className="w-10 h-10 bg-amber-500 text-white flex items-center justify-center rounded-sm">
            <Zap size={18} />
          </div>
          <div>
            <h3 className="text-[11px] font-black text-amber-900 uppercase tracking-widest">Express Delivery Rules</h3>
            <p className="text-[9px] font-bold text-amber-600/70 uppercase tracking-widest mt-1">Per service type: pickup cut-off and drop-off promise</p>
          </div>
        </div>
        <button
          type="button"
          data-testid="add-express-rule"
          onClick={() => onChange([...rules, newRule()])}
          className="px-4 py-2.5 bg-slate-900 text-white text-[10px] font-black uppercase tracking-widest rounded-sm hover:bg-slate-800 flex items-center gap-2"
        >
          <Plus size={12} /> Add rule
        </button>
      </div>

      <div className="p-6 space-y-5">
        <p className="text-[10px] font-bold text-slate-400 leading-snug">
          Example: <b>Iron</b>, pickup before <b>1:00 PM</b> → drop-off <b>the same day from 6:00 PM</b>; otherwise <b>the next day from 9:00 AM</b>.
          A service type with no rule keeps the standard express promise (drop-off the next day, at the pickup time).
          Use <b>*</b> as the service type for a rule that covers everything else.
        </p>

        <datalist id="express-service-types">
          <option value="*" />
          {suggestions.map((name) => <option key={name} value={name} />)}
        </datalist>

        {rules.length === 0 && (
          <div data-testid="express-rules-empty" className="border border-dashed border-slate-200 rounded-sm p-6 text-center text-[11px] font-bold text-slate-400">
            No express rules yet. Express delivery follows the standard promise for every service.
          </div>
        )}

        {rules.map((rule, index) => (
          <div key={rule.id || index} data-testid="express-rule" className="border border-slate-200 rounded-sm p-5 space-y-4 bg-slate-50/40">
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4 items-end">
              <div className="md:col-span-2">
                <label className={labelClass} htmlFor={`rule-type-${index}`}>Service type <span className="text-red-500">*</span></label>
                <input
                  id={`rule-type-${index}`}
                  data-testid="rule-service-type"
                  list="express-service-types"
                  value={rule.serviceType}
                  maxLength={60}
                  placeholder="e.g. Iron, or * for all other services"
                  onChange={(e) => update(index, { serviceType: e.target.value })}
                  className={inputClass}
                />
              </div>
              <div className="flex items-center justify-between gap-3">
                <label className="flex items-center gap-2 text-[10px] font-black text-slate-600 uppercase tracking-widest cursor-pointer">
                  <input
                    type="checkbox"
                    data-testid="rule-enabled"
                    checked={rule.enabled}
                    onChange={(e) => update(index, { enabled: e.target.checked })}
                    className="h-4 w-4 accent-slate-900"
                  />
                  Express available
                </label>
                <button
                  type="button"
                  data-testid="remove-express-rule"
                  onClick={() => remove(index)}
                  aria-label={`Remove rule ${index + 1}`}
                  className="p-2 text-rose-500 hover:bg-rose-50 rounded-sm"
                >
                  <Trash2 size={14} />
                </button>
              </div>
            </div>

            {rule.enabled && (
              <div className="grid grid-cols-1 md:grid-cols-5 gap-4">
                <div>
                  <label className={labelClass} htmlFor={`rule-cutoff-${index}`}>Pickup cut-off <span className="text-red-500">*</span></label>
                  <input id={`rule-cutoff-${index}`} data-testid="rule-cutoff" type="time" value={rule.cutoffTime} onChange={(e) => update(index, { cutoffTime: e.target.value })} className={inputClass} />
                </div>
                <div>
                  <label className={labelClass} htmlFor={`rule-before-days-${index}`}>Pickup before cut-off: drop-off</label>
                  <Select id={`rule-before-days-${index}`} data-testid="rule-days-before" value={rule.daysBeforeCutoff} onChange={(e) => update(index, { daysBeforeCutoff: Number(e.target.value) })} className={inputClass}>
                    {DAY_CHOICES.map((d) => <option key={d.value} value={d.value}>{d.label}</option>)}
                  </Select>
                </div>
                <div>
                  <label className={labelClass} htmlFor={`rule-before-time-${index}`}>…from <span className="text-red-500">*</span></label>
                  <input id={`rule-before-time-${index}`} data-testid="rule-time-before" type="time" value={rule.timeBeforeCutoff} onChange={(e) => update(index, { timeBeforeCutoff: e.target.value })} className={inputClass} />
                </div>
                <div>
                  <label className={labelClass} htmlFor={`rule-after-days-${index}`}>Pickup after cut-off: drop-off</label>
                  <Select id={`rule-after-days-${index}`} data-testid="rule-days-after" value={rule.daysAfterCutoff} onChange={(e) => update(index, { daysAfterCutoff: Number(e.target.value) })} className={inputClass}>
                    {DAY_CHOICES.map((d) => <option key={d.value} value={d.value}>{d.label}</option>)}
                  </Select>
                </div>
                <div>
                  <label className={labelClass} htmlFor={`rule-after-time-${index}`}>…from <span className="text-red-500">*</span></label>
                  <input id={`rule-after-time-${index}`} data-testid="rule-time-after" type="time" value={rule.timeAfterCutoff} onChange={(e) => update(index, { timeAfterCutoff: e.target.value })} className={inputClass} />
                </div>
              </div>
            )}

            <p data-testid="rule-summary" className="text-[10px] font-bold text-slate-500 leading-snug">
              <span className="text-slate-400 uppercase tracking-widest mr-1">{rule.serviceType.trim() || 'This service'}:</span>
              {summaryOf(rule)}
            </p>
          </div>
        ))}
      </div>
    </div>
  );
}
