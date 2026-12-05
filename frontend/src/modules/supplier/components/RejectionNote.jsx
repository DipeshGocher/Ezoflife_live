import React from 'react';

/** Red "Rejected" label for an order card. */
export const RejectedBadge = () => (
  <span data-testid="rejected-badge" className="bg-rose-600 text-white px-2 py-0.5 rounded-lg text-[9px] font-black uppercase tracking-widest">
    Rejected
  </span>
);

/** When the supplier rejected the order, and the reason they gave (also what the vendor was told). */
export const RejectionNote = ({ order }) => {
  const reason = order?.rejection?.reason;
  const when = order?.rejection?.rejectedAt || order?.updatedAt;
  return (
    <div data-testid="rejection-note" className="mt-1 rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-left space-y-0.5">
      <p className="text-[9px] font-black uppercase tracking-widest text-rose-600">
        You rejected this order{when ? ` on ${new Date(when).toLocaleString('en-IN', { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' })}` : ''}
      </p>
      <p className="text-[11px] font-bold text-rose-800 leading-snug">{reason ? `Reason: ${reason}` : 'No reason was recorded.'}</p>
    </div>
  );
};
