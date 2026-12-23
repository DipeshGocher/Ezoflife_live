/**
 * Free delivery is decided PER PRODUCT (client feedback): the supplier sets a minimum amount and/or
 * quantity on each product, the cart and the placed order apply it to each product separately, and
 * there is no "highest amount wins" for the whole supplier order.
 */
import { test, describe, before, after } from 'node:test';
import assert from 'node:assert/strict';
import mongoose from 'mongoose';
import { startTestEnvironment, api } from '../helpers/testEnvironment.js';
import { createUser, tokenFor } from '../helpers/factories.js';

let env, vendor, supplier, admin;
let VendorMasterSupply, B2BOrder, User, SupplierServiceZone;
const P = {};
const SUP_ID = 'SUP-7301';
const PIN = '452001';
const ZONE_CHARGE = 40;

const mk = (n, extra) => VendorMasterSupply.create({
    skuId: `SKU-FD-${n}`, categoryId: new mongoose.Types.ObjectId(), materialName: `Product ${n}`, quantity: '1000 kg', unit: 'Kg',
    wholesaleRate: 100, gst: 18, supplierId: SUP_ID, serialNumber: 700 + n, isActive: 'y', approvalStatus: 'Approved', ...extra,
});
const cartItem = (p, quantity) => ({ materialId: String(p._id), name: p.materialName, quantity, price: 1 });
const body = (items) => ({ vendorId: vendor.id, items, pincode: PIN, city: 'Indore', shippingAddress: '1 Test Rd' });
const quote = (items) => api(env.baseUrl, '/api/b2b-orders/quote', { method: 'POST', token: vendor.token, body: body(items) });
const place = (items) => api(env.baseUrl, '/api/b2b-orders/place', { method: 'POST', token: vendor.token, body: body(items) });
const lineFor = (group, p) => group.freeDeliveryLines.find(l => l.materialId === String(p._id));

before(async () => {
    env = await startTestEnvironment({ env: { RAZORPAY_KEY_ID: '', RAZORPAY_KEY_SECRET: '' } });
    admin = { token: tokenFor('Admin') };
    vendor = await createUser(api, env.baseUrl, '9990007401', 'Vendor');
    supplier = await createUser(api, env.baseUrl, '9990007301', 'Supplier'); // suffix 7301 == SUP_ID
    await mongoose.connect(env.mongoUri);
    VendorMasterSupply = (await import('../../src/models/VendorMasterSupply.js')).default;
    B2BOrder = (await import('../../src/models/B2BOrder.js')).default;
    User = (await import('../../src/models/User.js')).default;
    SupplierServiceZone = (await import('../../src/models/SupplierServiceZone.js')).default;
    await User.updateOne({ _id: vendor.id }, { $set: { 'shopDetails.pincode': PIN, pincode: PIN } });
    await api(env.baseUrl, '/api/b2b-orders/admin/platform-fee-config', { method: 'PUT', token: admin.token, body: { enabled: false, type: 'FLAT', value: 40 } });
    await SupplierServiceZone.create({ zoneId: 'ZONE-FD-1', supplierId: SUP_ID, zoneName: 'Indore', pincodes: [PIN], deliveryCharges: ZONE_CHARGE, isActive: true });

    P.amount = await mk(1, { movFreeDelivery: 500 });                                            // ₹500 of this product
    P.qty = await mk(2, { freeDeliveryMinQty: 10 });                                             // 10 units of this product
    P.any = await mk(3, { movFreeDelivery: 1000, freeDeliveryMinQty: 5, freeDeliveryMode: 'any' }); // ₹1000 or 5 units
    P.all = await mk(4, { movFreeDelivery: 300, freeDeliveryMinQty: 5, freeDeliveryMode: 'all' });  // ₹300 and 5 units
    P.plain = await mk(5, {});                                                                   // no free-delivery offer
}, { timeout: 90000 });
after(async () => { await mongoose.disconnect().catch(() => {}); if (env) await env.stop(); });

describe('the supplier sets the rule on each product', () => {
    test('amount, quantity and mode are saved on the product and returned', async () => {
        const res = await api(env.baseUrl, `/api/vendor-master-supplies/${P.plain._id}`, {
            method: 'PUT', token: admin.token, body: { movFreeDelivery: 250, freeDeliveryMinQty: 8, freeDeliveryMode: 'all' },
        });
        assert.equal(res.status, 200, JSON.stringify(res.body));
        assert.equal(res.body.movFreeDelivery, 250);
        assert.equal(res.body.freeDeliveryMinQty, 8);
        assert.equal(res.body.freeDeliveryMode, 'all');
    });

    test('blank boxes clear the quantity and put the mode back to "any"', async () => {
        const res = await api(env.baseUrl, `/api/vendor-master-supplies/${P.plain._id}`, {
            method: 'PUT', token: admin.token, body: { movFreeDelivery: 0, freeDeliveryMinQty: '', freeDeliveryMode: '' },
        });
        assert.equal(res.status, 200, JSON.stringify(res.body));
        assert.equal(res.body.freeDeliveryMinQty, 0);
        assert.equal(res.body.freeDeliveryMode, 'any');
    });

    test('a negative or non-numeric quantity, or an unknown mode, is refused', async () => {
        for (const bad of [{ freeDeliveryMinQty: -3 }, { freeDeliveryMinQty: 'lots' }, { freeDeliveryMode: 'sometimes' }]) {
            const res = await api(env.baseUrl, `/api/vendor-master-supplies/${P.plain._id}`, { method: 'PUT', token: admin.token, body: bad });
            assert.equal(res.status, 400, JSON.stringify(bad));
        }
        const stored = await VendorMasterSupply.findById(P.plain._id).lean();
        assert.equal(stored.freeDeliveryMinQty, 0, 'unchanged');
    });

    test('a supplier can set it on their own product', async () => {
        const mine = await mk(9, {});
        const res = await api(env.baseUrl, `/api/vendor-master-supplies/${mine._id}`, {
            method: 'PUT', token: supplier.token, body: { freeDeliveryMinQty: 20, freeDeliveryMode: 'any' },
        });
        assert.equal(res.status, 200, JSON.stringify(res.body));
        assert.equal(res.body.freeDeliveryMinQty, 20);
    });

    test('products created with the new fields keep them', async () => {
        const res = await api(env.baseUrl, '/api/vendor-master-supplies', {
            method: 'POST', token: admin.token,
            body: { materialName: 'Created Via API', categoryName: 'Chem', subCategoryName: 'Cleaners', hsnCode: '2800', gst: 18, brand: 'X', quantity: '10 kg', wholesaleRate: 10, unit: 'Kg', supplierId: SUP_ID, supplierFacilityName: 'S', movFreeDelivery: 700, freeDeliveryMinQty: 15, freeDeliveryMode: 'all' },
        });
        assert.equal(res.status, 201, JSON.stringify(res.body));
        assert.equal(res.body.freeDeliveryMinQty, 15);
        assert.equal(res.body.freeDeliveryMode, 'all');
        assert.equal(res.body.movFreeDelivery, 700);
    });

    test('the vendor catalog shows each product\'s own rule', async () => {
        const res = await api(env.baseUrl, `/api/vendor-master-supplies/live-catalog?vendorId=${vendor.id}`, { method: 'GET', token: vendor.token });
        assert.equal(res.status, 200, JSON.stringify(res.body).slice(0, 300));
        const row = id => res.body.find(r => String(r._id) === String(id));
        assert.equal(row(P.amount._id).movFreeDelivery, 500);
        assert.equal(row(P.amount._id).freeDeliveryMinQty, 0);
        assert.equal(row(P.qty._id).freeDeliveryMinQty, 10);
        assert.equal(row(P.all._id).freeDeliveryMode, 'all');
        assert.equal(row(P.any._id).freeDeliveryMode, 'any');
    });
});

describe('the cart quote: every product is judged on its own', () => {
    test('amount rule: ₹400 of the product is short, ₹500 earns free delivery', async () => {
        let g = (await quote([cartItem(P.amount, 4)])).body.groups[0];
        assert.equal(lineFor(g, P.amount).free, false);
        assert.equal(g.deliveryCharge, ZONE_CHARGE);
        g = (await quote([cartItem(P.amount, 5)])).body.groups[0];
        assert.equal(lineFor(g, P.amount).free, true);
        assert.equal(g.deliveryCharge, 0);
    });

    test('quantity rule: 9 units is short, 10 units earns free delivery, whatever the value', async () => {
        let g = (await quote([cartItem(P.qty, 9)])).body.groups[0];
        assert.equal(g.deliveryCharge, ZONE_CHARGE);
        g = (await quote([cartItem(P.qty, 10)])).body.groups[0];
        assert.equal(lineFor(g, P.qty).free, true);
        assert.equal(g.deliveryCharge, 0);
    });

    test('"any" rule: either the amount or the quantity is enough', async () => {
        assert.equal(lineFor((await quote([cartItem(P.any, 10)])).body.groups[0], P.any).free, true);  // ₹1000 reached
        assert.equal(lineFor((await quote([cartItem(P.any, 5)])).body.groups[0], P.any).free, true);   // 5 units reached (₹500)
        assert.equal(lineFor((await quote([cartItem(P.any, 4)])).body.groups[0], P.any).free, false);  // neither
    });

    test('"all" rule: both the amount and the quantity are needed', async () => {
        assert.equal(lineFor((await quote([cartItem(P.all, 4)])).body.groups[0], P.all).free, false);  // ₹400 but 4 units
        assert.equal(lineFor((await quote([cartItem(P.all, 5)])).body.groups[0], P.all).free, true);   // ₹500 and 5 units
    });

    test('another product in the cart does not help: a big order of one product does not free a small one', async () => {
        // The old behaviour compared the WHOLE supplier subtotal with the highest amount: 4×100 + 50×100 = ₹5400 >= ₹500.
        const g = (await quote([cartItem(P.amount, 1), cartItem(P.plain, 50)])).body.groups[0];
        assert.equal(lineFor(g, P.amount).free, false, 'the ₹100 line is still short of ITS ₹500');
        assert.equal(lineFor(g, P.amount).charge, ZONE_CHARGE);
    });

    test('there is no highest-amount rule: each product keeps its own minimum', async () => {
        // amount: needs ₹500 (has ₹500 -> free). any: needs ₹1000 or 5 units (has ₹400, 4 units -> not free).
        // The old code applied max(500, 1000) = 1000 to both.
        const g = (await quote([cartItem(P.amount, 5), cartItem(P.any, 4)])).body.groups[0];
        assert.equal(lineFor(g, P.amount).free, true);
        assert.equal(lineFor(g, P.any).free, false);
        assert.equal(g.deliveryCharge, ZONE_CHARGE, 'only the product that missed its rule is charged');
    });

    test('each product that misses its rule carries its own charge', async () => {
        const g = (await quote([cartItem(P.amount, 1), cartItem(P.qty, 1), cartItem(P.all, 1)])).body.groups[0];
        assert.equal(g.deliveryCharge, ZONE_CHARGE * 3);
        assert.deepEqual(g.freeDeliveryLines.map(l => l.charge), [ZONE_CHARGE, ZONE_CHARGE, ZONE_CHARGE]);
    });

    test('products with no free-delivery offer share one supplier charge, as before', async () => {
        const second = await mk(6, {});
        const g = (await quote([cartItem(P.plain, 1), cartItem(second, 1)])).body.groups[0];
        assert.equal(g.deliveryCharge, ZONE_CHARGE);
    });

    test('the supplier payable amount includes exactly the delivery that was quoted', async () => {
        const g = (await quote([cartItem(P.amount, 1), cartItem(P.qty, 10)])).body.groups[0];
        assert.equal(g.deliveryCharge, ZONE_CHARGE);
        assert.equal(g.supplierPayableAmount, Math.round((1 * 118 + 10 * 118 + ZONE_CHARGE) * 100) / 100);
    });
});

describe('the placed order records the decision for each product', () => {
    test('free and charged products are recorded separately, and the totals match the quote', async () => {
        const items = [cartItem(P.amount, 5), cartItem(P.any, 4)];
        const q = (await quote(items)).body.groups[0];
        const res = await place(items);
        assert.equal(res.status, 201, JSON.stringify(res.body));
        const order = await B2BOrder.findById(res.body.orders[0]._id);
        assert.equal(order.deliveryCharge, q.deliveryCharge, 'charged exactly what was quoted');
        assert.equal(order.totalAmount, q.supplierPayableAmount);
        assert.equal(order.freeDelivery.applied, true, 'at least one product shipped free');
        assert.equal(order.freeDelivery.threshold, 0, 'there is no single whole-order minimum any more');
        const byId = id => order.freeDelivery.lines.find(l => l.materialId === String(id));
        assert.equal(byId(P.amount._id).free, true);
        assert.equal(byId(P.amount._id).minAmount, 500);
        assert.equal(byId(P.amount._id).amount, 500);
        assert.equal(byId(P.amount._id).charge, 0);
        assert.equal(byId(P.any._id).free, false);
        assert.equal(byId(P.any._id).minQty, 5);
        assert.equal(byId(P.any._id).mode, 'any');
        assert.equal(byId(P.any._id).charge, ZONE_CHARGE);
    });

    test('nothing qualifies: applied is false and every rule-bearing product is charged', async () => {
        const res = await place([cartItem(P.amount, 1), cartItem(P.qty, 1)]);
        assert.equal(res.status, 201, JSON.stringify(res.body));
        const order = await B2BOrder.findById(res.body.orders[0]._id);
        assert.equal(order.freeDelivery.applied, false);
        assert.equal(order.deliveryCharge, ZONE_CHARGE * 2);
    });

    test('everything qualifies: the order has no delivery charge', async () => {
        const res = await place([cartItem(P.amount, 5), cartItem(P.qty, 10)]);
        assert.equal(res.status, 201, JSON.stringify(res.body));
        const order = await B2BOrder.findById(res.body.orders[0]._id);
        assert.equal(order.deliveryCharge, 0);
        assert.ok(order.freeDelivery.lines.every(l => l.free));
    });

    test('the supplier sees the per-product decision with their order', async () => {
        const res = await place([cartItem(P.amount, 5), cartItem(P.qty, 1)]);
        const id = res.body.orders[0]._id;
        const got = await api(env.baseUrl, `/api/b2b-orders/${id}`, { method: 'GET', token: supplier.token });
        assert.equal(got.status, 200);
        assert.equal(got.body.freeDelivery.lines.length, 2);
        assert.deepEqual(got.body.freeDelivery.lines.map(l => l.free).sort(), [false, true]);
    });

    test('a cart price sent by the client cannot buy free delivery: amounts come from the database', async () => {
        const res = await place([{ ...cartItem(P.amount, 1), price: 99999 }]);
        const order = await B2BOrder.findById(res.body.orders[0]._id);
        assert.equal(order.freeDelivery.applied, false);
        assert.equal(order.deliveryCharge, ZONE_CHARGE);
    });
});
