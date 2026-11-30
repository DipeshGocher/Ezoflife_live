import React from 'react';

const FINAL = new Set(['DELIVERED', 'Delivered', 'SETTLED', 'Settled', 'CANCELLED', 'Cancelled']);
const REJECTED = new Set(['REJECTED', 'Rejected']);

const supplierContactOf = (order) => {
  const s = order?.supplier && typeof order.supplier === 'object' ? order.supplier : null;
  const snap = order?.supplierSnapshot || {};
  const name = s?.supplierDetails?.businessName || s?.displayName || snap.businessName || snap.displayName || '';
  const phone = s?.phone || snap.phone || '';
  return name || phone ? { name: name || 'the supplier', phone } : null;
};

const Phone = ({ phone }) => (
  <a href={`tel:${phone}`} data-testid="supplier-phone" className="inline-flex items-center gap-1 font-black underline underline-offset-2">
    <span className="material-symbols-outlined text-[14px]" aria-hidden="true">call</span>
    {phone}
  </a>
);

/**
 * What a vendor is told about their order once it is placed:
 *  - it cannot be changed here: contact the supplier (name + phone), or
 *  - the supplier rejected it (and why).
 * `compact` is the one-line version for order lists.
 */
const VendorOrderNotice = ({ order, compact = false }) => {
  if (!order || FINAL.has(order.status)) return null;
  const contact = supplierContactOf(order);

  if (REJECTED.has(order.status)) {
    const reason = order.rejection?.reason;
    return (
      <div data-testid="order-rejected-notice" role="status" className="rounded-2xl border border-rose-200 bg-rose-50 text-rose-700 px-4 py-3 space-y-1">
        <p className="text-[10px] font-black uppercase tracking-widest">Rejected by supplier</p>
        {reason && <p className="text-xs font-bold">Reason: {reason}</p>}
        {!compact && <p className="text-[11px] font-medium">You can place this order again with another supplier.</p>}
        {contact?.phone && <p className="text-[11px] font-medium">Questions? Call {contact.name}: <Phone phone={contact.phone} /></p>}
      </div>
    );
  }

  return (
    <div data-testid="order-locked-notice" role="note" className="rounded-2xl border border-amber-200 bg-amber-50 text-amber-800 px-4 py-3 space-y-1">
      <p className="text-[10px] font-black uppercase tracking-widest flex items-center gap-1.5">
        <span className="material-symbols-outlined text-[14px]" aria-hidden="true">lock</span>
        Order placed: it can’t be changed
      </p>
      {contact ? (
        <p className="text-[11px] font-medium leading-snug">
          To change anything, please contact the supplier{contact.name ? `, ${contact.name}` : ''}
          {contact.phone ? <>: <Phone phone={contact.phone} /></> : '.'}
        </p>
      ) : (
        <p className="text-[11px] font-medium leading-snug">To change anything, please contact the supplier. Their details appear here once they accept the order.</p>
      )}
    </div>
  );
};

export default VendorOrderNotice;
