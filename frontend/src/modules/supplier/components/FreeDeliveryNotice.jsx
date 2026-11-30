import React from 'react';

const money = (n) => `₹${(Number(n) || 0).toLocaleString('en-IN', { maximumFractionDigits: 2 })}`;

/**
 * Tells the supplier why an order's delivery was free (or was charged).
 *
 * "Free Delivery Unlocked!" in the vendor's cart comes from the supplier's OWN "MOV for free delivery"
 * setting on their product (Supplies → Add / Edit product → MOV for free delivery). When a vendor's order
 * from one supplier reaches that amount, delivery is free for the vendor. The rule in force at the time of
 * the order is saved on the order, and shown here.
 */
const FreeDeliveryNotice = ({ order }) => {
  if (!order) return null;
  const fd = order.freeDelivery;
  const charge = Number(order.deliveryCharge) || 0;

  if (fd && fd.applied) {
    return (
      <div data-testid="free-delivery-notice" data-applied="true" className="rounded-2xl border border-emerald-200 bg-emerald-50 text-emerald-800 px-4 py-3 space-y-0.5">
        <p className="text-[10px] font-black uppercase tracking-widest">Free delivery applied</p>
        <p className="text-[11px] font-medium leading-snug">
          This order is worth {money(fd.goodsSubtotal)}, which reaches your free-delivery minimum of {money(fd.threshold)}.
          Delivery is free for the vendor, so you deliver it at no extra charge. You can change this minimum under Supplies → MOV for free delivery.
        </p>
      </div>
    );
  }
  if (fd && fd.threshold > 0) {
    return (
      <div data-testid="free-delivery-notice" data-applied="false" className="rounded-2xl border border-slate-200 bg-slate-50 text-slate-700 px-4 py-3 space-y-0.5">
        <p className="text-[10px] font-black uppercase tracking-widest">Delivery charged</p>
        <p className="text-[11px] font-medium leading-snug">
          This order is worth {money(fd.goodsSubtotal)}, below your free-delivery minimum of {money(fd.threshold)}, so the vendor pays a delivery charge of {money(charge)}.
        </p>
      </div>
    );
  }
  if (!fd && charge === 0) {
    return (
      <div data-testid="free-delivery-notice" data-applied="true" className="rounded-2xl border border-emerald-200 bg-emerald-50 text-emerald-800 px-4 py-3">
        <p className="text-[10px] font-black uppercase tracking-widest">Free delivery</p>
        <p className="text-[11px] font-medium leading-snug">Delivery is free for the vendor on this order.</p>
      </div>
    );
  }
  return null;
};

export default FreeDeliveryNotice;
