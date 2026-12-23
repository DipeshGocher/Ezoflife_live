import { describe, it, expect } from 'vitest';
import { calculateVendorCart, computePlatformFee } from '../utils/vendorCartCalculations';

describe('calculateVendorCart delivery threshold and fee logic', () => {
    const mockMaterials = [
        {
            _id: 'prod-butter-300',
            name: 'Amul Butter',
            wholesaleRate: 300,
            price: 354,
            gst: 18,
            supplierId: 'SUP-3333',
            supplierFacilityName: 'Ujjawal Supplier',
            movFreeDelivery: 500, // Threshold 500
            deliveryCharges: 0     // Default/unspecified
        },
        {
            _id: 'prod-caustic-soda',
            name: 'Caustic Soda Flakes',
            wholesaleRate: 300,
            price: 354,
            gst: 18,
            supplierId: 'SUP-3333',
            supplierFacilityName: 'Ujjawal Supplier',
            movFreeDelivery: 500,
            deliveryCharges: 0
        },
        {
            _id: 'prod-oil-custom-fee',
            name: 'Cooking Oil',
            wholesaleRate: 200,
            price: 210,
            gst: 5,
            supplierId: 'SUP-9999',
            supplierFacilityName: 'City Oil Distributors',
            movFreeDelivery: 1000,
            deliveryCharges: 75 // Explicit delivery charge
        }
    ];

    it('charges delivery fee (fallback 50) when item subtotal (₹300) is below movFreeDelivery (₹500)', () => {
        const cart = {
            'prod-butter-300': 1 // 1 unit @ ₹300
        };

        const result = calculateVendorCart(cart, mockMaterials);

        expect(result.itemSubtotal).toBe(300);
        expect(result.groupedCarts).toHaveLength(1);

        const group = result.groupedCarts[0];
        expect(group.supplierId).toBe('SUP-3333');
        expect(group.subTotal).toBe(300);
        
        // Key assertion: Delivery fee MUST NOT be 0 (must NOT be FREE)
        expect(group.effectiveDeliveryFee).toBe(50);
        expect(group.isFreeDelivery).toBe(false);
        expect(result.totalDeliveryCharges).toBe(50);

        // Supplier total = 300 (subtotal) + 54 (18% GST) + 50 (delivery) = 404
        expect(group.payableToSupplier).toBe(404);
    });

    it('grants FREE delivery when item subtotal reaches or exceeds movFreeDelivery (₹500)', () => {
        const cart = {
            'prod-butter-300': 2 // 2 units @ ₹300 = ₹600 (>= 500)
        };

        const result = calculateVendorCart(cart, mockMaterials);

        expect(result.itemSubtotal).toBe(600);
        const group = result.groupedCarts[0];
        expect(group.subTotal).toBe(600);

        // Key assertion: Delivery fee must be 0 and marked free
        expect(group.effectiveDeliveryFee).toBe(0);
        expect(group.isFreeDelivery).toBe(true);
        expect(result.totalDeliveryCharges).toBe(0);

        // Supplier total = 600 + 108 (GST) + 0 (delivery) = 708
        expect(group.payableToSupplier).toBe(708);
    });

    it('uses custom supplier delivery charge when below threshold', () => {
        const cart = {
            'prod-oil-custom-fee': 1 // 1 unit @ ₹200 (MOV is ₹1000)
        };

        const result = calculateVendorCart(cart, mockMaterials);
        const group = result.groupedCarts[0];

        expect(group.subTotal).toBe(200);
        expect(group.effectiveDeliveryFee).toBe(75);
        expect(group.isFreeDelivery).toBe(false);
        expect(result.totalDeliveryCharges).toBe(75);
    });

    it('correctly calculates independent supplier groups in multi-supplier cart', () => {
        const cart = {
            'prod-butter-300': 2,      // SUP-3333: ₹600 >= ₹500 -> FREE Delivery
            'prod-oil-custom-fee': 1    // SUP-9999: ₹200 < ₹1000 -> ₹75 Delivery Fee
        };

        const result = calculateVendorCart(cart, mockMaterials);

        expect(result.groupedCarts).toHaveLength(2);

        const group1 = result.groupedCarts.find(g => g.supplierId === 'SUP-3333');
        const group2 = result.groupedCarts.find(g => g.supplierId === 'SUP-9999');

        expect(group1.isFreeDelivery).toBe(true);
        expect(group1.effectiveDeliveryFee).toBe(0);

        expect(group2.isFreeDelivery).toBe(false);
        expect(group2.effectiveDeliveryFee).toBe(75);

        expect(result.totalDeliveryCharges).toBe(75);
    });
});

describe('platform fee (vendor -> supplier orders)', () => {
    const pctRule = { type: 'PERCENTAGE', value: 5, minFee: 10, maxFee: 500 };
    const flatRule = { type: 'FLAT', value: 25, minFee: 0, maxFee: null };
    const materials = [
        { _id: 'a', name: 'A', wholesaleRate: 100, price: 118, gst: 18, supplierId: 'SUP-A', platformFeeRule: pctRule },
        { _id: 'b', name: 'B', wholesaleRate: 1000, price: 1180, gst: 18, supplierId: 'SUP-B', platformFeeRule: flatRule, bulkThreshold: 10, bulkDiscount: 10 },
        { _id: 'c', name: 'C', wholesaleRate: 100, price: 118, gst: 18, supplierId: 'SUP-C', platformFeeRule: { type: 'NONE', value: 0, minFee: 0, maxFee: null } },
        { _id: 'legacy', name: 'Legacy', wholesaleRate: 100, price: 118, gst: 18, supplierId: 'SUP-L', supplierPlatformMultiplier: 1.0 }
    ];

    it('computePlatformFee mirrors the server formula', () => {
        expect(computePlatformFee(400, pctRule)).toBe(20);
        expect(computePlatformFee(100, pctRule)).toBe(10); // min
        expect(computePlatformFee(20000, pctRule)).toBe(500); // max
        expect(computePlatformFee(5000, flatRule)).toBe(25);
        expect(computePlatformFee(1000, null)).toBe(0);
        expect(computePlatformFee(0, flatRule)).toBe(0);
        expect(computePlatformFee(1000, { type: 'PERCENTAGE', value: 5, minFee: 0, maxFee: 0 })).toBe(0);
    });

    it('charges per supplier group on goods value excl. GST', () => {
        const result = calculateVendorCart({ a: 4, b: 1 }, materials);
        const a = result.groupedCarts.find(g => g.supplierId === 'SUP-A');
        const b = result.groupedCarts.find(g => g.supplierId === 'SUP-B');
        expect(a.platformFeeFinal).toBe(20); // 5% of 400
        expect(b.platformFeeFinal).toBe(25); // flat
        expect(result.totalPlatformFee).toBe(45);
        expect(result.grandTotal).toBeCloseTo(result.itemSubtotal + result.totalGst + result.totalDeliveryCharges + 45, 5);
    });

    it('platform fee is not paid to the supplier', () => {
        const result = calculateVendorCart({ a: 4 }, materials);
        expect(result.payableToSupplier).toBeCloseTo(400 + 72, 5);
    });

    it('no rule, NONE rule, or legacy multiplier -> no fee', () => {
        const result = calculateVendorCart({ c: 3, legacy: 5 }, materials);
        expect(result.totalPlatformFee).toBe(0);
    });

    it('bulk discount lowers the percentage fee base', () => {
        const bulkPct = [{ ...materials[1], platformFeeRule: { type: 'PERCENTAGE', value: 5, minFee: 0, maxFee: null } }];
        const result = calculateVendorCart({ b: 10 }, bulkPct);
        expect(result.totalPlatformFee).toBe(450); // 5% of 10 x 900
    });
});

// Client rule: free delivery is decided PER PRODUCT. The same cases are asserted against the real
// server in backend/tests/api/freeDeliveryPerProduct.test.js (same rates, rules and zone charge).
describe('free delivery is decided per product', () => {
    const ZONE = 40;
    const m = (id, extra = {}) => ({
        _id: id, name: id, wholesaleRate: 100, price: 118, gst: 18, supplierId: 'SUP-1', supplierFacilityName: 'Clean Co',
        zoneDeliveryCharge: ZONE, movFreeDelivery: 0, freeDeliveryMinQty: 0, freeDeliveryMode: 'any', ...extra,
    });
    const materials = [
        m('amount', { movFreeDelivery: 500 }),
        m('qty', { freeDeliveryMinQty: 10 }),
        m('any', { movFreeDelivery: 1000, freeDeliveryMinQty: 5, freeDeliveryMode: 'any' }),
        m('all', { movFreeDelivery: 300, freeDeliveryMinQty: 5, freeDeliveryMode: 'all' }),
        m('plain'),
        m('plain2'),
    ];
    const run = (cart) => calculateVendorCart(cart, materials);
    const line = (result, id) => result.groupedCarts[0].deliveryLines.find((l) => l.materialId === id);

    it('amount rule: ₹400 is short, ₹500 is free', () => {
        expect(run({ amount: 4 }).totalDeliveryCharges).toBe(ZONE);
        expect(run({ amount: 5 }).totalDeliveryCharges).toBe(0);
    });

    it('quantity rule: 9 units is short, 10 units is free, whatever the value', () => {
        expect(run({ qty: 9 }).totalDeliveryCharges).toBe(ZONE);
        const r = run({ qty: 10 });
        expect(r.totalDeliveryCharges).toBe(0);
        expect(line(r, 'qty').free).toBe(true);
    });

    it('"any": the amount or the quantity is enough', () => {
        expect(line(run({ any: 10 }), 'any').free).toBe(true); // ₹1000
        expect(line(run({ any: 5 }), 'any').free).toBe(true); // 5 units
        expect(line(run({ any: 4 }), 'any').free).toBe(false);
    });

    it('"all": the amount and the quantity are both needed', () => {
        expect(line(run({ all: 4 }), 'all').free).toBe(false); // ₹400 but 4 units
        expect(line(run({ all: 5 }), 'all').free).toBe(true); // ₹500 and 5 units
    });

    it('another product in the cart does not help this one qualify', () => {
        const r = run({ amount: 1, plain: 50 }); // ₹5,000 of "plain" must not free the ₹100 line of "amount"
        expect(line(r, 'amount').free).toBe(false);
        expect(line(r, 'amount').charge).toBe(ZONE);
    });

    it('has no highest-amount rule: each product keeps its own minimum', () => {
        const r = run({ amount: 5, any: 4 });
        expect(line(r, 'amount').free).toBe(true);
        expect(line(r, 'any').free).toBe(false);
        expect(r.totalDeliveryCharges).toBe(ZONE);
    });

    it('each product that misses its rule carries its own charge', () => {
        const r = run({ amount: 1, qty: 1, all: 1 });
        expect(r.totalDeliveryCharges).toBe(ZONE * 3);
        expect(r.groupedCarts[0].effectiveDeliveryFee).toBe(ZONE * 3);
    });

    it('products with no free-delivery offer share one supplier charge', () => {
        expect(run({ plain: 1, plain2: 1 }).totalDeliveryCharges).toBe(ZONE);
    });

    it('with no zone charge configured, a missed rule falls back to ₹50 and rule-less products pay nothing', () => {
        const none = [m('amount', { movFreeDelivery: 500, zoneDeliveryCharge: 0, deliveryCharges: 50 }), m('plain', { zoneDeliveryCharge: 0, deliveryCharges: 0 })];
        const r = calculateVendorCart({ amount: 1, plain: 1 }, none);
        expect(r.totalDeliveryCharges).toBe(50);
        expect(r.groupedCarts[0].deliveryLines.find((l) => l.materialId === 'plain').charge).toBe(0);
    });

    it('bulk discount lowers the amount that counts: it is the goods value actually charged', () => {
        const bulk = [m('b', { movFreeDelivery: 500, bulkThreshold: 5, bulkDiscount: 10 })];
        // 5 x ₹100 less 10% = ₹450 < ₹500 -> not free (₹500 before the discount would have qualified)
        expect(calculateVendorCart({ b: 5 }, bulk).totalDeliveryCharges).toBe(ZONE);
        // 6 x ₹90 = ₹540 -> free
        expect(calculateVendorCart({ b: 6 }, bulk).totalDeliveryCharges).toBe(0);
    });

    it('each cart item says whether it ships free, so the cart can show it', () => {
        const r = run({ amount: 5, any: 4 });
        const items = r.groupedCarts[0].items;
        expect(items.find((i) => i.materialId === 'amount').freeDelivery.free).toBe(true);
        expect(items.find((i) => i.materialId === 'any').freeDelivery.free).toBe(false);
    });

    it('the supplier payable amount includes exactly the delivery shown', () => {
        const g = run({ amount: 1, qty: 10 }).groupedCarts[0];
        expect(g.effectiveDeliveryFee).toBe(ZONE);
        expect(g.payableToSupplier).toBeCloseTo(1 * 118 + 10 * 118 + ZONE, 5);
    });
});
