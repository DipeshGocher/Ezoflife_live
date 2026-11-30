import React, { useCallback, useEffect, useState } from 'react';
import Select from '../../../shared/components/Select';
import { useNavigate } from 'react-router-dom';
import toast from 'react-hot-toast';
import { ArrowLeft, Repeat, Pause, Play, Trash2, CalendarClock, CreditCard, AlertCircle } from 'lucide-react';
import { recurringSupplyApi } from '../../../lib/api';
import { appDialog } from '../../../shared/stores/appDialogStore';
import { payPlatformFee } from '../utils/payPlatformFee';

const FREQUENCY_LABEL = { Weekly: 'Every week', Fortnightly: 'Every 2 weeks', Monthly: 'Every month' };

const formatDate = (value) => (value
  ? new Date(value).toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' })
  : '-');

const STATUS_STYLE = {
  Active: 'bg-emerald-50 text-emerald-700 border-emerald-200',
  Paused: 'bg-amber-50 text-amber-700 border-amber-200',
};

const readVendor = () => {
  try {
    return JSON.parse(localStorage.getItem('vendorData') || localStorage.getItem('user') || localStorage.getItem('userData') || '{}');
  } catch {
    return {};
  }
};

/** The vendor's repeat supply orders: see what repeats and when, pause/resume, change how often, or cancel. */
const VendorRecurringOrders = () => {
  const navigate = useNavigate();
  const [plans, setPlans] = useState([]);
  const [frequencies, setFrequencies] = useState(Object.keys(FREQUENCY_LABEL));
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState(null);

  const load = useCallback(async () => {
    try {
      const data = await recurringSupplyApi.list();
      setPlans(data.plans || []);
      if (data.frequencies?.length) setFrequencies(data.frequencies);
    } catch (err) {
      toast.error(err.message || 'Could not load your repeat orders');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { load(); }, [load]);

  const change = async (plan, changes, success) => {
    setBusyId(plan._id);
    try {
      await recurringSupplyApi.update(plan._id, changes);
      toast.success(success);
      await load();
    } catch (err) {
      toast.error(err.message || 'Could not update this repeat order');
    } finally {
      setBusyId(null);
    }
  };

  const cancel = async (plan) => {
    const names = plan.items.map((i) => i.name).join(', ');
    if (!await appDialog.confirm(`Stop repeating this order (${names})? Orders already placed are not affected.`)) return;
    setBusyId(plan._id);
    try {
      await recurringSupplyApi.cancel(plan._id);
      toast.success('Repeat order cancelled');
      await load();
    } catch (err) {
      toast.error(err.message || 'Could not cancel this repeat order');
    } finally {
      setBusyId(null);
    }
  };

  const payFee = async (plan, order) => {
    setBusyId(plan._id);
    try {
      const outcome = await payPlatformFee(order, readVendor());
      if (outcome === 'paid') toast.success('Platform fee paid. The order is confirmed.');
      else if (outcome === 'failed') toast.error('The payment could not be confirmed. If money was deducted it will be reconciled shortly.');
      await load();
    } catch (err) {
      toast.error(err.message || 'Could not open the payment');
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div className="bg-slate-50 min-h-screen pb-32 font-body text-slate-900">
      <header className="sticky top-0 z-30 bg-white/90 backdrop-blur border-b border-slate-200 px-4 py-3.5">
        <div className="max-w-xl mx-auto flex items-center gap-3">
          <button
            type="button"
            onClick={() => navigate(-1)}
            aria-label="Back"
            className="w-10 h-10 rounded-xl bg-slate-100 hover:bg-slate-200 flex items-center justify-center active:scale-95 transition"
          >
            <ArrowLeft className="w-5 h-5" />
          </button>
          <div>
            <h1 className="text-sm font-black uppercase tracking-wider">Recurring Orders</h1>
            <p className="text-[11px] font-semibold text-slate-500">Supplies that are ordered again automatically</p>
          </div>
        </div>
      </header>

      <main className="max-w-xl mx-auto px-4 pt-5 space-y-4">
        {loading ? (
          <div className="space-y-4" data-testid="recurring-loading">
            {[0, 1].map((i) => <div key={i} className="h-40 rounded-3xl bg-white border border-slate-100 animate-pulse" />)}
          </div>
        ) : plans.length === 0 ? (
          <div data-testid="recurring-empty" className="bg-white rounded-3xl border border-slate-200 p-8 text-center space-y-3">
            <div className="w-14 h-14 mx-auto rounded-2xl bg-slate-100 flex items-center justify-center text-slate-400">
              <Repeat className="w-7 h-7" />
            </div>
            <h2 className="text-sm font-black uppercase tracking-wider">No recurring orders yet</h2>
            <p className="text-xs text-slate-500 max-w-xs mx-auto">
              When you order supplies, switch on <b>Repeat this order</b> at checkout and choose how often.
            </p>
            <button
              type="button"
              onClick={() => navigate('/vendor/material-request')}
              className="mt-2 px-5 py-3 rounded-xl bg-slate-900 text-white text-xs font-black uppercase tracking-widest"
            >
              Order supplies
            </button>
          </div>
        ) : plans.map((plan) => {
          const busy = busyId === plan._id;
          const unpaid = (plan.lastOrders || []).filter((o) => o.status === 'PENDING_PAYMENT' && o.platformFee > 0);
          return (
            <article key={plan._id} data-testid="recurring-plan" className="bg-white rounded-3xl border border-slate-200 shadow-sm overflow-hidden">
              <div className="p-5 space-y-4">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <p className="text-[10px] font-black uppercase tracking-widest text-slate-400">Repeats</p>
                    <p className="text-sm font-black" data-testid="plan-frequency">{FREQUENCY_LABEL[plan.frequency] || plan.frequency}</p>
                  </div>
                  <span
                    data-testid="plan-status"
                    className={`shrink-0 px-3 py-1 rounded-full border text-[10px] font-black uppercase tracking-widest ${STATUS_STYLE[plan.status] || ''}`}
                  >
                    {plan.status}
                  </span>
                </div>

                <ul className="space-y-1.5">
                  {plan.items.map((item) => (
                    <li key={item.materialId} className="flex justify-between text-xs">
                      <span className="font-bold text-slate-700 truncate pr-3">{item.name}</span>
                      <span className="font-black text-slate-500 shrink-0">Qty: {item.quantity}</span>
                    </li>
                  ))}
                </ul>

                <div className="flex items-center gap-2 rounded-2xl bg-slate-50 border border-slate-100 px-3 py-2.5 text-[11px] text-slate-600">
                  <CalendarClock className="w-4 h-4 text-slate-400 shrink-0" />
                  <span data-testid="plan-next">
                    {plan.status === 'Active' ? <>Next order: <b>{formatDate(plan.nextRunAt)}</b></> : <>Paused. No orders will be placed.</>}
                  </span>
                </div>
                {plan.lastRunAt && (
                  <p className="text-[10px] font-semibold text-slate-400">
                    Last placed {formatDate(plan.lastRunAt)} · {plan.runCount} repeat{plan.runCount === 1 ? '' : 's'} so far
                  </p>
                )}

                {plan.lastError && (
                  <div role="alert" data-testid="plan-error" className="flex items-start gap-2 rounded-2xl bg-rose-50 border border-rose-100 px-3 py-2.5 text-[11px] font-semibold text-rose-700">
                    <AlertCircle className="w-4 h-4 shrink-0 mt-px" />
                    <span>The last attempt failed: {plan.lastError}</span>
                  </div>
                )}

                {unpaid.map((order) => (
                  <button
                    key={order._id}
                    type="button"
                    data-testid="pay-fee"
                    disabled={busy}
                    onClick={() => payFee(plan, order)}
                    className="w-full flex items-center justify-center gap-2 rounded-2xl bg-amber-500 hover:bg-amber-600 text-white py-3 text-xs font-black uppercase tracking-widest disabled:opacity-50"
                  >
                    <CreditCard className="w-4 h-4" />
                    Pay ₹{Number(order.platformFee).toFixed(2)} fee to confirm {order.b2bOrderId}
                  </button>
                ))}

                <div className="flex flex-wrap items-center gap-2 pt-1">
                  <label className="sr-only" htmlFor={`freq-${plan._id}`}>How often</label>
                  <Select
                    id={`freq-${plan._id}`}
                    data-testid="plan-frequency-select"
                    value={plan.frequency}
                    disabled={busy}
                    onChange={(event) => change(plan, { frequency: event.target.value }, 'Repeat schedule updated')}
                    className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-[11px] font-bold"
                  >
                    {frequencies.map((f) => <option key={f} value={f}>{FREQUENCY_LABEL[f] || f}</option>)}
                  </Select>

                  {plan.status === 'Active' ? (
                    <button
                      type="button"
                      data-testid="plan-pause"
                      disabled={busy}
                      onClick={() => change(plan, { status: 'Paused' }, 'Repeat order paused')}
                      className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 px-3 py-2 text-[11px] font-black uppercase tracking-wider hover:bg-slate-50 disabled:opacity-50"
                    >
                      <Pause className="w-3.5 h-3.5" /> Pause
                    </button>
                  ) : (
                    <button
                      type="button"
                      data-testid="plan-resume"
                      disabled={busy}
                      onClick={() => change(plan, { status: 'Active' }, 'Repeat order resumed')}
                      className="inline-flex items-center gap-1.5 rounded-xl bg-slate-900 text-white px-3 py-2 text-[11px] font-black uppercase tracking-wider disabled:opacity-50"
                    >
                      <Play className="w-3.5 h-3.5" /> Resume
                    </button>
                  )}

                  <button
                    type="button"
                    data-testid="plan-cancel"
                    disabled={busy}
                    onClick={() => cancel(plan)}
                    className="ml-auto inline-flex items-center gap-1.5 rounded-xl border border-rose-200 text-rose-600 px-3 py-2 text-[11px] font-black uppercase tracking-wider hover:bg-rose-50 disabled:opacity-50"
                  >
                    <Trash2 className="w-3.5 h-3.5" /> Cancel
                  </button>
                </div>
              </div>
            </article>
          );
        })}
      </main>
    </div>
  );
};

export default VendorRecurringOrders;
