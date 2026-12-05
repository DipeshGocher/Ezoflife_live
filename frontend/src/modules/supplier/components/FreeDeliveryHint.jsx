import React from 'react';

const money = (n) => `₹${(Number(n) || 0).toLocaleString('en-IN', { maximumFractionDigits: 2 })}`;

/**
 * The plain-words meaning of the supplier's "MOV for free delivery" box, shown right under it and following
 * what they type. Vendors see "Free Delivery Unlocked!" in their cart when an order from this supplier reaches it.
 */
const FreeDeliveryHint = ({ value }) => {
  const amount = Number(value) || 0;
  return (
    <p className="text-[10px] font-semibold leading-snug text-slate-400 ml-1" data-testid="free-delivery-hint" data-offered={amount > 0 ? 'true' : 'false'}>
      {amount > 0
        ? `When a vendor's order from you reaches ${money(amount)} (before GST), delivery is free and they see "Free Delivery Unlocked!" in their cart. Below that, they pay a delivery charge.`
        : 'Enter an amount to offer free delivery on bigger orders. Vendors then see "Free Delivery Unlocked!" in their cart. 0 means you do not offer free delivery.'}
    </p>
  );
};

export default FreeDeliveryHint;
