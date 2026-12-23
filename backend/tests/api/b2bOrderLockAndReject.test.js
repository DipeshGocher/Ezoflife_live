/**
 * B2B orders (client item 13).
 *
 *  a. Once a vendor has placed an order they cannot change it: the app tells them to contact the supplier
 *     and gives the supplier's details. The supplier can reject the order (with a reason) before dispatch.
 *  b. The free-delivery decision (made per product) is recorded on the order, so the supplier can be told why delivery was free.
 */
import { test, describe, before, after } from 'node:test';
import assert from 'node:assert/strict';
import mongoose from 'mongoose';
import { startTestEnvironment, api } from '../helpers/testEnvironment.js';
import { createUser, tokenFor } from '../helpers/factories.js';

let env, admin, vendor, otherVendor, supplier, otherSupplier, adminUser;
let VendorMasterSupply, B2BOrder, User, Notification;
let supply;
const SUP_ID = 'SUP-7101';
const PIN = '452001';

const place = (qty, token = vendor.token, who = vendor) =>
    api(env.baseUrl, '/api/b2b-orders/place', {
        method: 'POST', token,
        body: { vendorId: who.id, items: [{ materialId: String(supply._id), name: supply.materialName, quantity: qty, price: 1 }], pincode: PIN, city: 'Indore', shippingAddress: '1 Test Rd' },
    });
const placeOrder = async (qty) => {
    const res = await place(qty);
    assert.equal(res.status, 201, JSON.stringify(res.body));
    return B2BOrder.findById(res.body.orders[0]._id);
};
const patchStatus = (order, user, status) => api(env.baseUrl, `/api/b2b-orders/${order._id}/status`, { method: 'PATCH', token: user.token, body: { status, supplierId: user.id } });
const patchDate = (order, user, deliveryDate = '2030-01-15') => api(env.baseUrl, `/api/b2b-orders/${order._id}/delivery-date`, { method: 'PATCH', token: user.token, body: { deliveryDate } });
const reject = (order, user, reason) => api(env.baseUrl, `/api/b2b-orders/${order._id}/reject`, { method: 'POST', token: user.token, body: { reason } });
const stock = async () => (await VendorMasterSupply.findById(supply._id)).quantity;
const notesFor = async (u, role) => (await api(env.baseUrl, `/api/notifications?userId=${u.id}&role=${role}`, { method: 'GET', token: u.token })).body;

before(async () => {
    env = await startTestEnvironment({ env: { RAZORPAY_KEY_ID: '', RAZORPAY_KEY_SECRET: '' } });
    admin = { token: tokenFor('Admin') };
    vendor = await createUser(api, env.baseUrl, '9990007201', 'Vendor');
    otherVendor = await createUser(api, env.baseUrl, '9990007202', 'Vendor');
    supplier = await createUser(api, env.baseUrl, '9990007101', 'Supplier'); // phone suffix 7101 == SUP_ID
    otherSupplier = await createUser(api, env.baseUrl, '9990007102', 'Supplier');
    await mongoose.connect(env.mongoUri);
    VendorMasterSupply = (await import('../../src/models/VendorMasterSupply.js')).default;
    B2BOrder = (await import('../../src/models/B2BOrder.js')).default;
    User = (await import('../../src/models/User.js')).default;
    Notification = (await import('../../src/models/Notification.js')).default;
    await User.updateOne({ _id: supplier.id }, { $set: { displayName: 'Ujjawal Traders', 'supplierDetails.businessName': 'Ujjawal Traders' } });
    adminUser = await User.create({ phone: '9990007999', role: 'Admin', status: 'approved', displayName: 'Admin', adminAccessType: 'Read/Write' });
    await api(env.baseUrl, '/api/b2b-orders/admin/platform-fee-config', { method: 'PUT', token: admin.token, body: { enabled: false, type: 'FLAT', value: 40 } });
    supply = await VendorMasterSupply.create({
        skuId: 'SKU-LOCK-1', categoryId: new mongoose.Types.ObjectId(), materialName: 'Caustic Soda Flakes', quantity: '100 kg', wholesaleRate: 100, gst: 18,
        supplierId: SUP_ID, serialNumber: 1, isActive: 'y', approvalStatus: 'Approved', movFreeDelivery: 500,
    });
}, { timeout: 90000 });
after(async () => { await mongoose.disconnect().catch(() => {}); if (env) await env.stop(); });

describe('13b. free delivery is recorded on the order, so the supplier knows why', () => {
    test('below the supplier\'s minimum: delivery is charged and the order says so', async () => {
        const o = await placeOrder(2); // ₹200 < ₹500
        assert.equal(o.freeDelivery.applied, false);
        assert.equal(o.freeDelivery.goodsSubtotal, 200);
        assert.equal(o.freeDelivery.lines.length, 1);
        assert.equal(o.freeDelivery.lines[0].minAmount, 500);
        assert.equal(o.freeDelivery.lines[0].amount, 200);
        assert.equal(o.freeDelivery.lines[0].free, false);
        assert.ok(o.deliveryCharge > 0);
    });

    test('at or above the minimum: delivery is free and the order records the supplier\'s own rule', async () => {
        const o = await placeOrder(6); // ₹600 >= ₹500
        assert.equal(o.freeDelivery.applied, true);
        assert.equal(o.freeDelivery.goodsSubtotal, 600);
        assert.equal(o.freeDelivery.lines[0].minAmount, 500);
        assert.equal(o.freeDelivery.lines[0].free, true);
        assert.equal(o.deliveryCharge, 0);
    });

    test('the supplier receives the snapshot with their order', async () => {
        const o = await placeOrder(6);
        const res = await api(env.baseUrl, `/api/b2b-orders/${o._id}`, { method: 'GET', token: supplier.token });
        assert.equal(res.status, 200);
        assert.equal(res.body.freeDelivery.applied, true);
        assert.equal(res.body.freeDelivery.goodsSubtotal, 600);
        assert.equal(res.body.freeDelivery.lines[0].minAmount, 500);
        assert.equal(res.body.freeDelivery.lines[0].free, true);
    });
});

describe('13a. the vendor cannot change an order once it is placed', () => {
    let order;
    before(async () => { order = await placeOrder(2); });

    test('changing the status is refused, with the supplier\'s name and phone', async () => {
        for (const status of ['CANCELLED', 'DELIVERED', 'ACCEPTED', 'SUBMITTED']) {
            const res = await patchStatus(order, vendor, status);
            assert.equal(res.status, 403, status);
            assert.equal(res.body.code, 'ORDER_LOCKED');
            assert.match(res.body.message, /cannot be changed after it is placed/i);
            assert.match(res.body.message, /Ujjawal Traders/);
            assert.match(res.body.message, /9990007101/);
            assert.equal(res.body.supplier.name, 'Ujjawal Traders');
            assert.equal(res.body.supplier.phone, '9990007101');
        }
        assert.equal((await B2BOrder.findById(order._id)).status, 'SUBMITTED', 'unchanged');
    });

    test('moving the delivery date is refused too', async () => {
        const before = (await B2BOrder.findById(order._id)).deliveryDate.toISOString();
        const res = await patchDate(order, vendor);
        assert.equal(res.status, 403);
        assert.equal(res.body.code, 'ORDER_LOCKED');
        assert.equal((await B2BOrder.findById(order._id)).deliveryDate.toISOString(), before);
    });

    test('the vendor can still see the supplier\'s contact details on their order', async () => {
        const res = await api(env.baseUrl, `/api/b2b-orders/vendor/${vendor.id}`, { method: 'GET', token: vendor.token });
        assert.equal(res.status, 200);
        const mine = res.body.find((o) => o._id === String(order._id));
        assert.equal(mine.supplier.phone, '9990007101');
    });

    test('another vendor still cannot touch it', async () => {
        assert.equal((await patchStatus(order, otherVendor, 'CANCELLED')).status, 403);
        assert.equal((await B2BOrder.findById(order._id)).status, 'SUBMITTED');
    });

    test('the supplier can still change the delivery date and accept the order', async () => {
        assert.equal((await patchDate(order, supplier, '2030-02-20')).status, 200);
        assert.equal((await patchStatus(order, supplier, 'ACCEPTED')).status, 200);
        assert.equal((await B2BOrder.findById(order._id)).status, 'ACCEPTED');
    });
});

describe('13a. the supplier can reject an order', () => {
    test('a reason is required', async () => {
        const o = await placeOrder(2);
        for (const reason of [undefined, '', '  ', 'no']) {
            const res = await reject(o, supplier, reason);
            assert.equal(res.status, 400, JSON.stringify(reason));
        }
        assert.equal((await reject(o, supplier, 'x'.repeat(301))).status, 400);
        assert.equal((await B2BOrder.findById(o._id)).status, 'SUBMITTED');
    });

    test('only the supplier of that order can reject it', async () => {
        const o = await placeOrder(2);
        assert.equal((await reject(o, vendor, 'Changed my mind')).status, 403);
        assert.equal((await reject(o, otherVendor, 'Nope')).status, 403);
        assert.equal((await reject(o, otherSupplier, 'Not mine')).status, 403);
        assert.equal((await B2BOrder.findById(o._id)).status, 'SUBMITTED');
    });

    test('rejecting records the reason, tells the vendor and puts the stock back', async () => {
        const stockBefore = await stock();
        const o = await placeOrder(6);
        assert.notEqual(await stock(), stockBefore, 'stock is reserved when the order is placed');

        const res = await reject(o, supplier, 'Out of stock until next week');
        assert.equal(res.status, 200, JSON.stringify(res.body));
        const saved = await B2BOrder.findById(o._id);
        assert.equal(saved.status, 'REJECTED');
        assert.equal(saved.rejection.reason, 'Out of stock until next week');
        assert.equal(String(saved.rejection.rejectedBy), supplier.id);
        assert.ok(saved.rejection.rejectedAt);
        assert.equal(await stock(), stockBefore, 'stock restored');
        assert.equal(saved.stockDecreased, false);

        const n = (await notesFor(vendor, 'vendor')).find((x) => x.type === 'b2b_order_update' && /rejected/i.test(x.title));
        assert.ok(n, 'vendor must be told');
        assert.match(n.message, /Ujjawal Traders/);
        assert.match(n.message, /Out of stock until next week/);
    });

    test('an accepted (not yet dispatched) order can still be rejected', async () => {
        const o = await placeOrder(2);
        await patchStatus(o, supplier, 'ACCEPTED');
        assert.equal((await reject(o, supplier, 'Truck broke down')).status, 200);
        assert.equal((await B2BOrder.findById(o._id)).status, 'REJECTED');
    });

    test('it cannot be rejected twice, or after it was dispatched or delivered', async () => {
        const o = await placeOrder(2);
        assert.equal((await reject(o, supplier, 'First rejection')).status, 200);
        assert.equal((await reject(o, supplier, 'Second rejection')).status, 409);

        const shipped = await placeOrder(2);
        await B2BOrder.updateOne({ _id: shipped._id }, { $set: { status: 'DISPATCHED' } });
        assert.equal((await reject(shipped, supplier, 'Too late')).status, 409);
        await B2BOrder.updateOne({ _id: shipped._id }, { $set: { status: 'DELIVERED' } });
        assert.equal((await reject(shipped, supplier, 'Too late')).status, 409);
    });

    test('a supplier cannot "cancel" or "reject" through the plain status call (no reason would be recorded)', async () => {
        const o = await placeOrder(2);
        assert.equal((await patchStatus(o, supplier, 'REJECTED')).status, 400);
        assert.equal((await patchStatus(o, supplier, 'CANCELLED')).status, 400);
        assert.equal((await B2BOrder.findById(o._id)).status, 'SUBMITTED');
    });

    test('if the vendor already paid Spinzyt\'s platform fee, the admin is told it needs a refund', async () => {
        const o = await placeOrder(2);
        await B2BOrder.updateOne({ _id: o._id }, { $set: { platformFee: 40, platformFeeStatus: 'PAID' } });
        assert.equal((await reject(o, supplier, 'Cannot deliver to this area')).status, 200);
        const n = await Notification.findOne({ recipient: adminUser._id, title: 'Platform fee to refund' });
        assert.ok(n, 'admin notified');
        assert.match(n.message, /₹40/);
    });

    test('a rejected order shows as rejected to the vendor, with the reason', async () => {
        const o = await placeOrder(2);
        await reject(o, supplier, 'Product discontinued');
        const res = await api(env.baseUrl, `/api/b2b-orders/${o._id}`, { method: 'GET', token: vendor.token });
        assert.equal(res.body.status, 'REJECTED');
        assert.equal(res.body.rejection.reason, 'Product discontinued');
    });

    test('anonymous callers are refused', async () => {
        const o = await placeOrder(2);
        const res = await api(env.baseUrl, `/api/b2b-orders/${o._id}/reject`, { method: 'POST', body: { reason: 'anon' } });
        assert.equal(res.status, 401);
    });
});
