import React from 'react';
import { describeFreeDeliveryRule } from '../../../../../shared/freeDelivery.mjs';

const money = (n) => `₹${(Number(n) || 0).toLocaleString('en-IN', { maximumFractionDigits: 2 })}`;

/**
 * Tells the supplier why an order's delivery was free (or was charged).
 *
 * Free delivery is decided PER PRODUCT, from the supplier's own rule on that product (Supplies → Add / Edit
 * product → MOV for free delivery / Min qty for free delivery). The decision made for each product when the
 * order was placed is saved on the order and listed here, so the supplier sees exactly which products
 * shipped free and which carried a delivery charge.
 *
 * Orders placed before the per-product rule have no `lines`; they keep the original whole-order wording.
 */
const FreeDeliveryNotice = ({ order }) => {
  if (!order) return null;
  const fd = order.freeDelivery;
  const charge = Number(order.deliveryCharge) || 0;
  const lines = Array.isArray(fd?.lines) ? fd.lines.filter((l) => l.hasRule) : [];

  if (lines.length > 0) {
    const freeCount = lines.filter((l) => l.free).length;
    const allFree = freeCount === lines.length && charge === 0;
    return (
      <div
        data-testid="free-delivery-notice"
        data-applied={freeCount > 0 ? 'true' : 'false'}
        data-per-product="true"
        className={`rounded-2xl border px-4 py-3 space-y-2 ${allFree ? 'border-emerald-200 bg-emerald-50 text-emerald-800' : 'border-slate-200 bg-slate-50 text-slate-700'}`}>
        <p className="text-[10px] font-black uppercase tracking-widest">
          {allFree ? 'Free delivery applied' : freeCount > 0 ? 'Free delivery on some products' : 'Delivery charged'}
        </p>
        <p className="text-[11px] font-medium leading-snug">
          Free delivery is decided for each product on its own, from the minimum you set on that product.
        </p>
        <ul className="space-y-1">
          {lines.map((l, i) => {
            const offer = describeFreeDeliveryRule({ minAmount: l.minAmount, minQty: l.minQty, mode: l.mode });
            return (
              <li key={`${l.materialId}-${i}`} data-testid="free-delivery-line" data-free={l.free ? 'true' : 'false'} className="text-[11px] font-medium leading-snug flex items-start justify-between gap-3">
                <span className="min-w-0">
                  <span className="font-bold">{l.name || 'Product'}</span>
                  {' '}— {l.quantity} ordered, {money(l.amount)}; your free-delivery minimum is {offer}.
                </span>
                <span className={`shrink-0 font-black text-[10px] uppercase tracking-wider ${l.free ? 'text-emerald-700' : 'text-slate-600'}`}>
                  {l.free ? 'Free' : `Charged ${money(l.charge)}`}
                </span>
              </li>
            );
          })}
        </ul>
      </div>
    );
  }

  // Orders placed before free delivery was decided per product: one whole-order minimum.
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
