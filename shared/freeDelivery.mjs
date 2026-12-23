/**
 * Free delivery is decided PER PRODUCT, never for the whole order.
 *
 * A supplier sets, on each product, a minimum amount and/or a minimum quantity that product must reach
 * to ship free. Another product in the same cart does not help it qualify, and there is no "highest
 * amount wins" rule.
 *
 * Pure functions on purpose: shared by the backend (order placement) and the frontend (cart), so the cart
 * the vendor sees and the order the server places can never disagree. Tests: backend/tests/unit/freeDelivery.test.js
 *
 * Rule on a product:
 *   freeDeliveryMinAmount (movFreeDelivery) - rupees of goods (after bulk discount, before GST), 0 = not set
 *   freeDeliveryMinQty                      - units, 0 = not set
 *   freeDeliveryMode                        - 'any' (default): one of the two is enough
 *                                             'all': both must be reached (only matters when both are set)
 *
 * Delivery charge:
 *   - a product with a free-delivery rule it does not reach pays its own delivery charge
 *   - a product that reaches its rule ships free
 *   - products with NO rule share one supplier delivery charge, exactly as before this feature
 */

export const DEFAULT_DELIVERY_CHARGE = 50;

const money = n => Math.round((Number(n) || 0) * 100) / 100;
const positive = n => {
    const v = Number(n);
    return Number.isFinite(v) && v > 0 ? v : 0;
};

/** The free-delivery rule written on a product (or on a catalog row, which carries the same names). */
export const getFreeDeliveryRule = (product = {}) => ({
    minAmount: positive(product.freeDeliveryMinAmount ?? product.movFreeDelivery),
    minQty: positive(product.freeDeliveryMinQty),
    mode: product.freeDeliveryMode === 'all' ? 'all' : 'any'
});

export const hasFreeDeliveryRule = rule => rule.minAmount > 0 || rule.minQty > 0;

/**
 * Does this one product line (its own amount and quantity) earn free delivery?
 * @returns {{ hasRule: boolean, qualifies: boolean, amountMet: boolean|null, qtyMet: boolean|null }}
 *   `amountMet` / `qtyMet` are null when that half of the rule is not set.
 */
export const evaluateFreeDelivery = (rule, { amount, quantity }) => {
    const hasRule = hasFreeDeliveryRule(rule);
    if (!hasRule) return { hasRule: false, qualifies: false, amountMet: null, qtyMet: null };
    const amountMet = rule.minAmount > 0 ? money(amount) >= rule.minAmount : null;
    const qtyMet = rule.minQty > 0 ? (Number(quantity) || 0) >= rule.minQty : null;
    const parts = [amountMet, qtyMet].filter(v => v !== null);
    const qualifies = rule.mode === 'all' ? parts.every(Boolean) : parts.some(Boolean);
    return { hasRule: true, qualifies, amountMet, qtyMet };
};

/**
 * Delivery for one supplier's lines.
 * @param {Array<{ key?: any, rule: object, amount: number, quantity: number }>} lines
 * @param {number} configuredDelivery the supplier zone's delivery charge (0 = none configured)
 * @returns {{ deliveryCharge: number, lines: Array }} each line gets `{ ...evaluation, free, charge }`
 */
export const computeSupplierDelivery = (lines, configuredDelivery = 0) => {
    const configured = positive(configuredDelivery);
    const perRuleCharge = configured > 0 ? configured : DEFAULT_DELIVERY_CHARGE;
    let anyWithoutRule = false;
    let ruleCharges = 0;

    const evaluated = lines.map(line => {
        const result = evaluateFreeDelivery(line.rule, line);
        let charge = 0;
        if (!result.hasRule) {
            anyWithoutRule = true;
        } else if (!result.qualifies) {
            charge = perRuleCharge;
            ruleCharges += charge;
        }
        return { ...line, ...result, free: result.hasRule && result.qualifies, charge };
    });

    // Lines without any free-delivery offer keep the old behaviour: one shared supplier charge, if the
    // supplier has configured one. It is carried by the first such line so line charges add up to the total.
    const sharedCharge = anyWithoutRule ? configured : 0;
    if (sharedCharge > 0) {
        const first = evaluated.find(l => !l.hasRule);
        first.charge = sharedCharge;
    }

    return { deliveryCharge: money(ruleCharges + sharedCharge), lines: evaluated };
};

/**
 * Validates what a supplier typed for the minimum quantity and the mode. (The minimum amount,
 * `movFreeDelivery`, is already checked with the other rupee fields.) Returns an error string or null.
 */
export const checkFreeDeliveryFields = body => {
    const qty = body.freeDeliveryMinQty;
    if (qty !== undefined && qty !== null && qty !== '') {
        const n = Number(qty);
        if (!Number.isFinite(n) || n < 0) return 'Minimum quantity for free delivery must be a number, zero or more.';
    }
    const mode = body.freeDeliveryMode;
    if (mode !== undefined && mode !== null && mode !== '' && !['any', 'all'].includes(mode)) {
        return 'Free delivery rule must be "any" (amount or quantity) or "all" (both).';
    }
    return null;
};

const fmt = n => {
    const v = Math.round((Number(n) || 0) * 100) / 100;
    return Number.isInteger(v) ? String(v) : v.toFixed(2);
};
const units = n => `${fmt(n)} ${Number(n) === 1 ? 'unit' : 'units'}`;

/** "₹500 or 10 units" / "₹500 and 10 units" / "₹500" / "10 units". Empty when the product has no rule. */
export const describeFreeDeliveryRule = rule => {
    if (!hasFreeDeliveryRule(rule)) return '';
    const parts = [];
    if (rule.minAmount > 0) parts.push(`₹${fmt(rule.minAmount)}`);
    if (rule.minQty > 0) parts.push(units(rule.minQty));
    return parts.join(rule.mode === 'all' ? ' and ' : ' or ');
};

/**
 * What a vendor still has to add to this one product to earn free delivery.
 * @returns {{ amountShort: number, qtyShort: number, text: string }} text is '' when already free or no rule.
 */
export const freeDeliveryShortfall = (rule, { amount, quantity }) => {
    const result = evaluateFreeDelivery(rule, { amount, quantity });
    if (!result.hasRule || result.qualifies) return { amountShort: 0, qtyShort: 0, text: '' };
    const amountShort = rule.minAmount > 0 ? Math.max(0, money(rule.minAmount - money(amount))) : 0;
    const qtyShort = rule.minQty > 0 ? Math.max(0, Math.round((rule.minQty - (Number(quantity) || 0)) * 100) / 100) : 0;
    // In "all" mode every unmet part must be added; in "any" mode either unmet part would do.
    const parts = [];
    if (amountShort > 0) parts.push(`₹${fmt(amountShort)} more`);
    if (qtyShort > 0) parts.push(`${units(qtyShort)} more`);
    const text = parts.length === 0 ? '' : `Add ${parts.join(rule.mode === 'all' ? ' and ' : ' or ')} of this product for free delivery`;
    return { amountShort, qtyShort, text };
};
