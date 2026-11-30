import React, { useState } from 'react';
import { createPortal } from 'react-dom';
import FieldLabel from '../../../shared/components/FieldLabel';

const MIN_REASON = 3;
const MAX_REASON = 300;

/**
 * Asks the supplier WHY they are rejecting an order (the vendor is shown the reason).
 * `onConfirm(reason)` may be async; if it throws, the message is shown and the dialog stays open.
 */
const RejectOrderDialog = ({ order, onConfirm, onClose }) => {
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  if (!order) return null;

  const trimmed = reason.replace(/\s+/g, ' ').trim();
  const valid = trimmed.length >= MIN_REASON && trimmed.length <= MAX_REASON;

  const submit = async (e) => {
    e.preventDefault();
    if (!valid || busy) return;
    setBusy(true);
    setError('');
    try {
      await onConfirm(trimmed);
    } catch (err) {
      setError(err?.message || 'Could not reject the order. Please try again.');
      setBusy(false);
    }
  };

  return createPortal(
    <div className="fixed inset-0 z-[300] flex items-end sm:items-center justify-center p-3" data-fullscreen>
      <div className="absolute inset-0 bg-slate-900/60 backdrop-blur-sm" onClick={busy ? undefined : onClose} />
      <form
        onSubmit={submit}
        role="dialog"
        aria-modal="true"
        aria-label="Reject order"
        data-testid="reject-dialog"
        className="relative z-10 bg-white w-full max-w-md rounded-[2rem] shadow-2xl p-6 space-y-4 text-left text-slate-900"
      >
        <div>
          <h3 className="text-base font-black uppercase tracking-tight">Reject order</h3>
          <p className="text-[10px] font-bold text-slate-400 uppercase tracking-widest">#{order.b2bOrderId}</p>
        </div>
        <p className="text-xs font-medium text-slate-600">The vendor will be told your reason. This cannot be undone.</p>

        <div className="space-y-1.5">
          <FieldLabel htmlFor="reject-reason" required hint="Tell the vendor why you cannot deliver this order, for example: out of stock, or we do not deliver to this area." className="text-[9px] font-black uppercase tracking-widest text-slate-400">
            Reason
          </FieldLabel>
          <textarea
            id="reject-reason"
            rows={3}
            value={reason}
            maxLength={MAX_REASON}
            onChange={(e) => setReason(e.target.value)}
            placeholder="e.g. Out of stock until next week"
            className="w-full px-4 py-3 bg-slate-50 border border-slate-200 rounded-2xl text-xs font-bold outline-none focus:bg-white focus:border-slate-900 resize-none"
          />
          <p className="text-[9px] font-bold text-slate-400 text-right tabular-nums">{reason.length}/{MAX_REASON}</p>
        </div>

        {error && <p role="alert" className="text-[11px] font-bold text-rose-600">{error}</p>}

        <div className="flex justify-end gap-2">
          <button type="button" onClick={onClose} disabled={busy} className="px-5 py-2.5 rounded-full border border-slate-200 text-[10px] font-black uppercase tracking-widest text-slate-600 disabled:opacity-50">
            Keep order
          </button>
          <button type="submit" disabled={!valid || busy} className="px-5 py-2.5 rounded-full bg-rose-600 text-white text-[10px] font-black uppercase tracking-widest disabled:opacity-40 disabled:cursor-not-allowed">
            {busy ? 'Rejecting…' : 'Reject order'}
          </button>
        </div>
      </form>
    </div>,
    document.body
  );
};

export default RejectOrderDialog;
