/**
 * Client item 11: a wholesale rate must say what it is for ("Rs 100 per Kg"). Suppliers choose Kg, Gram, Litre, ml
 * or write their own unit; the rate, stock and unit are checked; vendors see the unit; orders keep it.
 */
import { test, describe, before, after } from 'node:test';
import assert from 'node:assert/strict';
import mongoose from 'mongoose';
import { startTestEnvironment, api } from '../helpers/testEnvironment.js';
import { createUser, tokenFor } from '../helpers/factories.js';

let env, supplier, otherSupplier, vendor, categoryId;
let VendorMasterSupply, B2BOrder;

const product = (over = {}) => ({
    materialName: 'Detergent ' + Math.random().toString(36).slice(2, 7), categoryName: 'Cleaning', subCategoryName: 'Powders',
    wholesaleRate: 100, unit: 'Kg', quantity: '500', gst: 18, hsnCode: '3402', brand: 'Brand', deliveryFrequency: 'Weekly',
    supplierId: 'SUP-8801', supplierFacilityName: 'Facility', ...over,
});
const create = (body, who = supplier) => api(env.baseUrl, '/api/vendor-master-supplies', { method: 'POST', token: who.token, body });
const update = (id, body, who = supplier) => api(env.baseUrl, '/api/vendor-master-supplies/' + id, { method: 'PUT', token: who.token, body });

before(async () => {
    env = await startTestEnvironment();
    supplier = await createUser(api, env.baseUrl, '9990008801', 'Supplier'); // code SUP-8801
    otherSupplier = await createUser(api, env.baseUrl, '9990008802', 'Supplier');
    vendor = await createUser(api, env.baseUrl, '9990008803', 'Vendor');
    await mongoose.connect(env.mongoUri);
    VendorMasterSupply = (await import('../../src/models/VendorMasterSupply.js')).default;
    B2BOrder = (await import('../../src/models/B2BOrder.js')).default;
    categoryId = new mongoose.Types.ObjectId();
    // no platform fee, so placing an order needs no payment gateway
    const fee = await api(env.baseUrl, '/api/b2b-orders/admin/platform-fee-config', { method: 'PUT', token: tokenFor('Admin'), body: { enabled: false, type: 'FLAT', value: 0, minFee: 0, maxFee: null } });
    assert.equal(fee.status, 200);
}, { timeout: 90000 });
after(async () => { await mongoose.disconnect().catch(() => {}); if (env) await env.stop(); });

describe('adding a product', () => {
    test('a product with a rate and a unit is saved, and the unit comes back', async () => {
        const res = await create(product({ unit: 'Kg' }));
        assert.equal(res.status, 201, JSON.stringify(res.body));
        assert.equal(res.body.unit, 'Kg');
        assert.equal(res.body.wholesaleRate, 100);
    });

    test('everyday spellings are tidied: "kgs" becomes Kg, "ltr" becomes Litre', async () => {
        assert.equal((await create(product({ unit: ' kgs ' }))).body.unit, 'Kg');
        assert.equal((await create(product({ unit: 'ltr' }))).body.unit, 'Litre');
        assert.equal((await create(product({ unit: 'GM' }))).body.unit, 'Gram');
        assert.equal((await create(product({ unit: 'ML' }))).body.unit, 'ml');
    });

    test('"Other": the supplier\'s own unit (piece, box...) is kept', async () => {
        const res = await create(product({ unit: 'Box of 12' }));
        assert.equal(res.status, 201);
        assert.equal(res.body.unit, 'Box of 12');
    });

    test('a rate without a unit is refused', async () => {
        for (const unit of [undefined, '', '   ', null]) {
            const res = await create(product({ unit }));
            assert.equal(res.status, 400, 'unit ' + JSON.stringify(unit));
            assert.match(res.body.message, /unit/i);
        }
    });

    test('a unit that is a number or has strange symbols is refused', async () => {
        for (const unit of ['100', '<script>', 'x'.repeat(30)]) assert.equal((await create(product({ unit }))).status, 400, unit);
    });

    test('the rate must be a number, zero or more', async () => {
        for (const wholesaleRate of ['abc', -5, '', undefined, null]) {
            const res = await create(product({ wholesaleRate }));
            assert.equal(res.status, 400, 'rate ' + JSON.stringify(wholesaleRate));
            assert.match(res.body.message, /rate/i);
        }
        assert.equal((await create(product({ wholesaleRate: '99.5' }))).status, 201);
    });

    test('the stock must be a number; other numbers (discount, minimum) may not be negative either', async () => {
        assert.equal((await create(product({ quantity: 'lots' }))).status, 400);
        assert.equal((await create(product({ bulkDiscount: -1 }))).status, 400);
        assert.equal((await create(product({ bulkThreshold: 'x' }))).status, 400);
        assert.equal((await create(product({ quantity: '250' }))).status, 201);
        assert.equal((await create(product({ quantity: undefined }))).status, 201, 'stock may be left out');
    });
});

describe('editing a product', () => {
    let id;
    before(async () => { id = (await create(product({ unit: 'Kg', wholesaleRate: 100 }))).body._id; });

    test('the unit can be changed', async () => {
        const res = await update(id, { unit: 'Litre', wholesaleRate: 100 });
        assert.equal(res.status, 200, JSON.stringify(res.body));
        assert.equal(res.body.unit, 'Litre');
    });

    test('an edit that does not mention the unit leaves it as it was (e.g. a rate change from the rate card)', async () => {
        const res = await update(id, { wholesaleRate: 120 });
        assert.equal(res.status, 200);
        assert.equal(res.body.unit, 'Litre');
        assert.equal(res.body.wholesaleRate, 120);
    });

    test('an edit cannot blank the unit, use a bad unit, or set a negative rate', async () => {
        assert.equal((await update(id, { unit: '' })).status, 400);
        assert.equal((await update(id, { unit: '12' })).status, 400);
        assert.equal((await update(id, { wholesaleRate: -1 })).status, 400);
        assert.equal((await update(id, { wholesaleRate: 'abc' })).status, 400);
        assert.equal((await VendorMasterSupply.findById(id)).unit, 'Litre', 'nothing was saved');
    });

    test('another supplier still cannot edit it', async () => {
        assert.equal((await update(id, { unit: 'Gram' }, otherSupplier)).status, 403);
    });

    test('products from before units existed have no unit and can still be listed', async () => {
        const old = await VendorMasterSupply.create({ skuId: 'SKU-OLD-1', categoryId, materialName: 'Old Soap', quantity: '10', wholesaleRate: 50, supplierId: 'SUP-8801', serialNumber: 9001, isActive: 'y', approvalStatus: 'Approved' });
        assert.equal(old.unit, '');
        const res = await api(env.baseUrl, '/api/vendor-master-supplies?limit=500', { method: 'GET', token: supplier.token });
        assert.equal(res.status, 200);
    });
});

describe('what vendors see, and what an order keeps', () => {
    let supply;
    before(async () => {
        supply = await VendorMasterSupply.create({
            skuId: 'SKU-UNIT-1', categoryId, materialName: 'Floor Cleaner', quantity: '100', wholesaleRate: 80, unit: 'Litre', gst: 18,
            supplierId: 'SUP-8801', serialNumber: 9002, isActive: 'y', approvalStatus: 'Approved',
        });
    });

    test('the live catalogue a vendor browses carries the unit', async () => {
        const res = await api(env.baseUrl, '/api/vendor-master-supplies/live-catalog?vendorId=' + vendor.id, { method: 'GET', token: vendor.token });
        assert.equal(res.status, 200, JSON.stringify(res.body).slice(0, 200));
        const text = JSON.stringify(res.body);
        assert.ok(text.includes('Floor Cleaner'), 'the product is in the catalogue');
        assert.ok(text.includes('"unit":"Litre"'), 'and it carries its unit');
    });

    test('an order remembers the unit, even if the product is edited later', async () => {
        const res = await api(env.baseUrl, '/api/b2b-orders/place', {
            method: 'POST', token: vendor.token,
            body: { vendorId: vendor.id, pincode: '452001', city: 'Indore', shippingAddress: '1 Test Rd', items: [{ materialId: String(supply._id), name: supply.materialName, quantity: 3, price: 1 }] },
        });
        assert.equal(res.status, 201, JSON.stringify(res.body));
        const order = await B2BOrder.findById(res.body.orders[0]._id).lean();
        assert.equal(order.items[0].unit, 'Litre');
        await VendorMasterSupply.updateOne({ _id: supply._id }, { unit: 'ml' });
        assert.equal((await B2BOrder.findById(order._id).lean()).items[0].unit, 'Litre');
    });
});
