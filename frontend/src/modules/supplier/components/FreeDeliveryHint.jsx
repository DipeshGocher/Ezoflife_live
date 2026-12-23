import React from 'react';
import { getFreeDeliveryRule, describeFreeDeliveryRule } from '../../../../../shared/freeDelivery.mjs';

/**
 * The plain-words meaning of the supplier's free-delivery boxes for ONE product, shown right under them and
 * following what they type. Free delivery is decided per product: another product in the same order does not
 * count towards it, and there is no whole-order minimum.
 *
 * Props: `amount` (minimum rupees), `qty` (minimum units), `mode` ('any' | 'all'). `value` is the older name for `amount`.
 */
const FreeDeliveryHint = ({ amount, value, qty, mode }) => {
  const rule = getFreeDeliveryRule({ movFreeDelivery: amount ?? value, freeDeliveryMinQty: qty, freeDeliveryMode: mode });
  const offer = describeFreeDeliveryRule(rule);
  return (
    <p className="text-[10px] font-semibold leading-snug text-slate-400 ml-1" data-testid="free-delivery-hint" data-offered={offer ? 'true' : 'false'}>
      {offer
        ? `This product ships free when a vendor orders ${offer} of it (the amount is before GST). Other products in the same order do not count towards it. Below that, the vendor pays a delivery charge on this product.`
        : 'Set a minimum amount and/or a minimum quantity of this product to offer free delivery on it. Leave both at 0 and you do not offer free delivery on this product.'}
    </p>
  );
};

export default FreeDeliveryHint;
