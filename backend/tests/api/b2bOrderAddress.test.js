/**
 * Supplier orders are routed by the vendor's city and pincode, so they are never guessed:
 * a vendor with no address is asked to add one (this used to silently become "Indore 452001").
 */
import { test, describe, before, after } from 'node:test';
import assert from 'node:assert/strict';
import mongoose from 'mongoose';
import { startTestEnvironment, api } from '../helpers/testEnvironment.js';
import { createUser, tokenFor } from '../helpers/factories.js';

let env, admin, vendor, VendorMasterSupply, User, B2BOrder, supply;
const place = (extra = {}) => api(env.baseUrl, '/api/b2b-orders/place', {
    method: 'POST', token: vendor.token,
    body: { vendorId: vendor.id, items: [{ materialId: String(supply._id), name: 'Soap', quantity: 1, price: 1 }], ...extra },
});

before(async () => {
    env = await startTestEnvironment({ env: { RAZORPAY_KEY_ID: '', RAZORPAY_KEY_SECRET: '' } });
    admin = { token: tokenFor('Admin') };
    vendor = await createUser(api, env.baseUrl, '9990007801', 'Vendor');
    await createUser(api, env.baseUrl, '9990007802', 'Supplier');
    await mongoose.connect(env.mongoUri);
    VendorMasterSupply = (await import('../../src/models/VendorMasterSupply.js')).default;
    User = (await import('../../src/models/User.js')).default;
    B2BOrder = (await import('../../src/models/B2BOrder.js')).default;
    await api(env.baseUrl, '/api/b2b-orders/admin/platform-fee-config', { method: 'PUT', token: admin.token, body: { enabled: false, type: 'FLAT', value: 40 } });
    supply = await VendorMasterSupply.create({ skuId: 'SKU-ADDR-1', categoryId: new mongoose.Types.ObjectId(), materialName: 'Soap', quantity: '50 kg', wholesaleRate: 100, gst: 18, supplierId: 'SUP-7802', serialNumber: 1, isActive: 'y', approvalStatus: 'Approved' });
}, { timeout: 90000 });
after(async () => { await mongoose.disconnect().catch(() => {}); if (env) await env.stop(); });

describe('vendor address on supplier orders', () => {
    test('no city or pincode anywhere: the order is refused with a clear message and nothing is created', async () => {
        const before = await B2BOrder.countDocuments();
        const res = await place();
        assert.equal(res.status, 400, JSON.stringify(res.body));
        assert.match(res.body.message, /city and pincode/i);
        assert.equal(await B2BOrder.countDocuments(), before);
    });

    test('only one of them is not enough', async () => {
        assert.equal((await place({ pincode: '422013' })).status, 400);
        assert.equal((await place({ city: 'Nashik' })).status, 400);
    });

    test('the address sent with the order is used exactly as given', async () => {
        const res = await place({ pincode: '422013', city: 'Nashik', shippingAddress: '1 Shop Rd' });
        assert.equal(res.status, 201, JSON.stringify(res.body));
        const order = await B2BOrder.findById(res.body.orders[0]._id);
        assert.equal(order.pincode, '422013');
        assert.equal(order.city, 'Nashik');
    });

    test('otherwise the vendor\'s saved shop address is used', async () => {
        await User.updateOne({ _id: vendor.id }, { $set: { 'shopDetails.city': 'Pune', 'shopDetails.pincode': '411001', 'shopDetails.address': '9 Shop Lane, Pune' } });
        const res = await place();
        assert.equal(res.status, 201, JSON.stringify(res.body));
        const order = await B2BOrder.findById(res.body.orders[0]._id);
        assert.equal(order.pincode, '411001');
        assert.equal(order.city, 'Pune');
        assert.ok(!/Indore/.test(order.city));
    });
});
