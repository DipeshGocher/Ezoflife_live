import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import {
    getFreeDeliveryRule, evaluateFreeDelivery, computeSupplierDelivery, checkFreeDeliveryFields, DEFAULT_DELIVERY_CHARGE,
    describeFreeDeliveryRule, freeDeliveryShortfall
} from '../../../shared/freeDelivery.mjs';

const rule = (minAmount = 0, minQty = 0, mode = 'any') => ({ minAmount, minQty, mode });
const line = (r, amount, quantity, name = 'P') => ({ name, rule: r, amount, quantity });

describe('getFreeDeliveryRule', () => {
    test('reads the supplier\'s amount, quantity and mode', () => {
        assert.deepEqual(getFreeDeliveryRule({ movFreeDelivery: 500, freeDeliveryMinQty: 10, freeDeliveryMode: 'all' }), rule(500, 10, 'all'));
    });
    test('a product with nothing set has no rule, and the mode defaults to "any"', () => {
        assert.deepEqual(getFreeDeliveryRule({}), rule(0, 0, 'any'));
        assert.deepEqual(getFreeDeliveryRule({ movFreeDelivery: '-', freeDeliveryMinQty: null, freeDeliveryMode: 'weird' }), rule(0, 0, 'any'));
        assert.deepEqual(getFreeDeliveryRule(undefined), rule(0, 0, 'any'));
    });
    test('old products that only have an amount keep working as an amount-only rule', () => {
        assert.deepEqual(getFreeDeliveryRule({ movFreeDelivery: 300 }), rule(300, 0, 'any'));
    });
});

describe('evaluateFreeDelivery: one product on its own', () => {
    test('no rule: never "free by rule"', () => {
        const r = evaluateFreeDelivery(rule(), { amount: 99999, quantity: 99999 });
        assert.equal(r.hasRule, false);
        assert.equal(r.qualifies, false);
    });
    test('amount only', () => {
        assert.equal(evaluateFreeDelivery(rule(500), { amount: 499.99, quantity: 1000 }).qualifies, false);
        assert.equal(evaluateFreeDelivery(rule(500), { amount: 500, quantity: 1 }).qualifies, true);
    });
    test('quantity only', () => {
        assert.equal(evaluateFreeDelivery(rule(0, 10), { amount: 1, quantity: 9 }).qualifies, false);
        assert.equal(evaluateFreeDelivery(rule(0, 10), { amount: 1, quantity: 10 }).qualifies, true);
    });
    test('both set, mode "any": one is enough', () => {
        const r = rule(500, 10, 'any');
        assert.equal(evaluateFreeDelivery(r, { amount: 600, quantity: 2 }).qualifies, true);
        assert.equal(evaluateFreeDelivery(r, { amount: 50, quantity: 12 }).qualifies, true);
        assert.equal(evaluateFreeDelivery(r, { amount: 50, quantity: 2 }).qualifies, false);
    });
    test('both set, mode "all": both are needed', () => {
        const r = rule(500, 10, 'all');
        assert.equal(evaluateFreeDelivery(r, { amount: 600, quantity: 2 }).qualifies, false);
        assert.equal(evaluateFreeDelivery(r, { amount: 50, quantity: 12 }).qualifies, false);
        const both = evaluateFreeDelivery(r, { amount: 600, quantity: 12 });
        assert.equal(both.qualifies, true);
        assert.equal(both.amountMet, true);
        assert.equal(both.qtyMet, true);
    });
    test('mode "all" with only one threshold set behaves like that one threshold', () => {
        assert.equal(evaluateFreeDelivery(rule(500, 0, 'all'), { amount: 500, quantity: 0 }).qualifies, true);
        assert.equal(evaluateFreeDelivery(rule(0, 5, 'all'), { amount: 0, quantity: 4 }).qualifies, false);
    });
    test('reports which half was met, and null for a half that is not set', () => {
        const r = evaluateFreeDelivery(rule(500, 0), { amount: 600, quantity: 1 });
        assert.equal(r.amountMet, true);
        assert.equal(r.qtyMet, null);
    });
});

describe('computeSupplierDelivery: the client\'s rule - decided per product, never for the whole order', () => {
    test('a product does NOT get free delivery just because another product pushed the order total up', () => {
        // A needs ₹500 and has ₹200. B has no minimum at all and is worth ₹10,000.
        const out = computeSupplierDelivery([line(rule(500), 200, 2, 'A'), line(rule(), 10000, 100, 'B')], 40);
        const a = out.lines.find(l => l.name === 'A');
        assert.equal(a.free, false);
        assert.equal(a.charge, 40);
    });

    test('there is no "highest amount wins": each product is checked against its OWN amount', () => {
        // Old behaviour: max(100, 1000) = 1000 applied to both, so a ₹300 line of A paid delivery.
        const out = computeSupplierDelivery([line(rule(100), 300, 3, 'A'), line(rule(1000), 300, 3, 'B')], 40);
        assert.equal(out.lines.find(l => l.name === 'A').free, true);
        assert.equal(out.lines.find(l => l.name === 'B').free, false);
        assert.equal(out.deliveryCharge, 40, 'only B carries a charge');
    });

    test('a product qualifies on its own amount even if the supplier\'s other products do not', () => {
        const out = computeSupplierDelivery([line(rule(100), 150, 1, 'A'), line(rule(5000), 10, 1, 'B')], 30);
        assert.equal(out.lines[0].free, true);
        assert.equal(out.lines[0].charge, 0);
        assert.equal(out.lines[1].charge, 30);
    });

    test('every product qualifies: no delivery charge at all', () => {
        const out = computeSupplierDelivery([line(rule(100), 150, 1), line(rule(0, 5), 1, 6)], 30);
        assert.equal(out.deliveryCharge, 0);
        assert.ok(out.lines.every(l => l.free));
    });

    test('each product that misses its rule carries its own charge', () => {
        const out = computeSupplierDelivery([line(rule(500), 1, 1), line(rule(500), 1, 1), line(rule(500), 1, 1)], 40);
        assert.equal(out.deliveryCharge, 120);
        assert.deepEqual(out.lines.map(l => l.charge), [40, 40, 40]);
    });

    test('a missed rule with no configured supplier charge falls back to the standard ₹50', () => {
        const out = computeSupplierDelivery([line(rule(500), 1, 1)], 0);
        assert.equal(out.deliveryCharge, DEFAULT_DELIVERY_CHARGE);
        assert.equal(DEFAULT_DELIVERY_CHARGE, 50);
    });

    test('products with no free-delivery rule share ONE supplier charge, as before', () => {
        const out = computeSupplierDelivery([line(rule(), 100, 1), line(rule(), 100, 1), line(rule(), 100, 1)], 40);
        assert.equal(out.deliveryCharge, 40);
        assert.deepEqual(out.lines.map(l => l.charge), [40, 0, 0], 'charge sits on the first line so lines add up to the total');
    });

    test('no rule and no configured charge: nothing to pay', () => {
        const out = computeSupplierDelivery([line(rule(), 100, 1)], 0);
        assert.equal(out.deliveryCharge, 0);
    });

    test('mixed: rule-less products share one charge, unmet-rule products add their own', () => {
        const out = computeSupplierDelivery([line(rule(), 100, 1, 'plain1'), line(rule(), 100, 1, 'plain2'), line(rule(500), 100, 1, 'unmet'), line(rule(50), 100, 1, 'met')], 40);
        assert.equal(out.deliveryCharge, 80); // 40 shared + 40 for "unmet"
        assert.equal(out.lines.find(l => l.name === 'met').charge, 0);
    });

    test('line charges always add up to the delivery charge', () => {
        const out = computeSupplierDelivery([line(rule(), 1, 1), line(rule(9), 1, 1), line(rule(0, 3), 1, 1), line(rule(0, 1), 1, 1)], 25);
        assert.equal(out.lines.reduce((s, l) => s + l.charge, 0), out.deliveryCharge);
    });

    test('quantity rule: a big quantity of a cheap product earns free delivery', () => {
        const out = computeSupplierDelivery([line(rule(0, 50), 50, 50)], 40);
        assert.equal(out.deliveryCharge, 0);
    });

    test('no lines: no charge', () => {
        assert.deepEqual(computeSupplierDelivery([], 40), { deliveryCharge: 0, lines: [] });
    });
});

describe('checkFreeDeliveryFields', () => {
    test('accepts blanks, zero, decimals and the two modes', () => {
        assert.equal(checkFreeDeliveryFields({}), null);
        assert.equal(checkFreeDeliveryFields({ freeDeliveryMinQty: '', freeDeliveryMode: '' }), null);
        assert.equal(checkFreeDeliveryFields({ freeDeliveryMinQty: 0 }), null);
        assert.equal(checkFreeDeliveryFields({ freeDeliveryMinQty: '2.5', freeDeliveryMode: 'all' }), null);
        assert.equal(checkFreeDeliveryFields({ freeDeliveryMode: 'any' }), null);
    });
    test('rejects a negative or non-numeric quantity and an unknown mode', () => {
        assert.match(checkFreeDeliveryFields({ freeDeliveryMinQty: -1 }), /quantity/i);
        assert.match(checkFreeDeliveryFields({ freeDeliveryMinQty: 'abc' }), /quantity/i);
        assert.match(checkFreeDeliveryFields({ freeDeliveryMode: 'sometimes' }), /any|all/);
    });
});

describe('describeFreeDeliveryRule / freeDeliveryShortfall: the wording vendors and suppliers see', () => {
    test('describes amount, quantity, either and both', () => {
        assert.equal(describeFreeDeliveryRule(rule()), '');
        assert.equal(describeFreeDeliveryRule(rule(500)), '₹500');
        assert.equal(describeFreeDeliveryRule(rule(0, 1)), '1 unit');
        assert.equal(describeFreeDeliveryRule(rule(0, 10)), '10 units');
        assert.equal(describeFreeDeliveryRule(rule(500, 10, 'any')), '₹500 or 10 units');
        assert.equal(describeFreeDeliveryRule(rule(500, 10, 'all')), '₹500 and 10 units');
        assert.equal(describeFreeDeliveryRule(rule(99.5)), '₹99.50');
    });

    test('says how much more is needed, only for the parts still unmet', () => {
        assert.equal(freeDeliveryShortfall(rule(500), { amount: 200, quantity: 2 }).text, 'Add ₹300 more of this product for free delivery');
        assert.equal(freeDeliveryShortfall(rule(0, 10), { amount: 1, quantity: 7 }).text, 'Add 3 units more of this product for free delivery');
        assert.equal(freeDeliveryShortfall(rule(500, 10, 'any'), { amount: 200, quantity: 7 }).text, 'Add ₹300 more or 3 units more of this product for free delivery');
        assert.equal(freeDeliveryShortfall(rule(500, 10, 'all'), { amount: 600, quantity: 7 }).text, 'Add 3 units more of this product for free delivery', 'the amount is already met');
    });

    test('nothing to say when it is already free, or there is no rule', () => {
        assert.equal(freeDeliveryShortfall(rule(500), { amount: 500, quantity: 1 }).text, '');
        assert.equal(freeDeliveryShortfall(rule(), { amount: 1, quantity: 1 }).text, '');
    });
});
