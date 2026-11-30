/**
 * Repeat ("recurring") supply orders for vendors (client item 10).
 *
 * A vendor can choose to repeat a supply order weekly, fortnightly or monthly. The server then places the next
 * orders by itself: priced at the supplier's current rates, with the platform fee collected through a payment
 * the vendor is told to complete, and the vendor can pause, resume, change or cancel the repeat at any time.
 *
 * Runs against a fake Razorpay gateway so the platform-fee path is real end to end.
 */
import { test, describe, before, after } from 'node:test';
import assert from 'node:assert/strict';
import mongoose from 'mongoose';
import { startTestEnvironment, api } from '../helpers/testEnvironment.js';
import { startFakeRazorpay } from '../helpers/fakeRazorpay.js';
import { createUser, tokenFor } from '../helpers/factories.js';

let env, gateway, admin, vendor, otherVendor, supplier;
let VendorMasterSupply, B2BOrder, RecurringSupplyPlan, Notification, runRecurringSupplyPass;
let soap, bleach;
const SUP_ID = 'SUP-7303'; // suppliers are matched by the last 4 digits of their phone
const DAY = 24 * 60 * 60 * 1000;

const feeConfig = (enabled) => api(env.baseUrl, '/api/b2b-orders/admin/platform-fee-config', {
    method: 'PUT', token: admin.token, body: { enabled, type: 'FLAT', value: 40, minFee: 0, maxFee: null },
});
const items = (...pairs) => pairs.map(([supply, quantity]) => ({ materialId: String(supply._id), name: supply.materialName, quantity, price: 1 }));
const place = (body, who = vendor) => api(env.baseUrl, '/api/b2b-orders/place', {
    method: 'POST', token: who.token,
    body: { vendorId: who.id, pincode: '452001', city: 'Indore', shippingAddress: '1 Test Rd', ...body },
});
const plans = (who = vendor) => api(env.baseUrl, '/api/recurring-supply', { method: 'GET', token: who.token });
const patchPlan = (id, body, who = vendor) => api(env.baseUrl, `/api/recurring-supply/${id}`, { method: 'PATCH', token: who.token, body });
const deletePlan = (id, who = vendor) => api(env.baseUrl, `/api/recurring-supply/${id}`, { method: 'DELETE', token: who.token });
const stock = async (supply) => (await VendorMasterSupply.findById(supply._id)).quantity;
const notes = (who = vendor) => Notification.find({ recipient: who.id, role: 'vendor' }).sort({ createdAt: 1 }).lean();
const ordersOf = (planId) => B2BOrder.find({ recurringPlan: planId }).sort({ createdAt: 1 });
const startPlan = async (frequency = 'Weekly', who = vendor, supplies = [[soap, 3]]) => {
    const res = await place({ items: items(...supplies), recurring: { frequency } }, who);
    assert.equal(res.status, 201, JSON.stringify(res.body));
    assert.ok(res.body.recurringPlan, 'a repeat plan is created');
    return RecurringSupplyPlan.findById(res.body.recurringPlan._id);
};
/** Make a plan due, as if its date had come. */
const makeDue = async (plan, daysAgo = 0) => {
    await RecurringSupplyPlan.updateOne({ _id: plan._id }, { $set: { nextRunAt: new Date(Date.now() - daysAgo * DAY - 1000) } });
    return RecurringSupplyPlan.findById(plan._id);
};

before(async () => {
    gateway = await startFakeRazorpay();
    env = await startTestEnvironment({ env: gateway.env });
    Object.assign(process.env, gateway.env); // the job runs in this process, so it talks to the same fake gateway
    admin = { token: tokenFor('Admin') };
    vendor = await createUser(api, env.baseUrl, '9990007301', 'Vendor');
    otherVendor = await createUser(api, env.baseUrl, '9990007302', 'Vendor');
    supplier = await createUser(api, env.baseUrl, '9990007303', 'Supplier');
    await mongoose.connect(env.mongoUri);
    VendorMasterSupply = (await import('../../src/models/VendorMasterSupply.js')).default;
    B2BOrder = (await import('../../src/models/B2BOrder.js')).default;
    RecurringSupplyPlan = (await import('../../src/models/RecurringSupplyPlan.js')).default;
    Notification = (await import('../../src/models/Notification.js')).default;
    ({ runRecurringSupplyPass } = await import('../../src/services/recurringSupply.js'));
    const categoryId = new mongoose.Types.ObjectId();
    const make = (key, name, n) => VendorMasterSupply.create({
        skuId: `SKU-REC-${key}`, categoryId, materialName: name, quantity: '100 kg', wholesaleRate: 100, gst: 18,
        supplierId: SUP_ID, serialNumber: n, isActive: 'y', approvalStatus: 'Approved',
    });
    soap = await make('A', 'Laundry Soap', 1);
    bleach = await make('B', 'Bleach', 2);
    assert.equal((await feeConfig(true)).status, 200);
}, { timeout: 90000 });

after(async () => {
    await mongoose.disconnect().catch(() => {});
    if (env) await env.stop();
    if (gateway) await gateway.stop();
});

describe('choosing "repeat this order" when placing an order', () => {
    test('the order is placed as usual and a repeat plan is saved for the next cycle', async () => {
        const res = await place({ items: items([soap, 3], [bleach, 2]), recurring: { frequency: 'Weekly' } });
        assert.equal(res.status, 201, JSON.stringify(res.body));
        assert.equal(res.body.orders.length, 1);
        assert.equal(res.body.platformFeeAmount, 40);
        assert.equal(res.body.recurringPlan.frequency, 'Weekly');
        const inAWeek = Date.now() + 7 * DAY;
        assert.ok(Math.abs(new Date(res.body.recurringPlan.nextRunAt).getTime() - inAWeek) < 60 * 1000, 'next order is a week away');

        const plan = await RecurringSupplyPlan.findById(res.body.recurringPlan._id);
        assert.equal(plan.status, 'Active');
        assert.equal(String(plan.vendor), vendor.id);
        assert.deepEqual(plan.items.map((i) => [i.name, i.quantity]).sort(), [['Bleach', 2], ['Laundry Soap', 3]]);
        assert.equal(plan.pincode, '452001');
        assert.equal(plan.shippingAddress, '1 Test Rd');
        assert.equal(String((await B2BOrder.findById(res.body.orders[0]._id)).recurringPlan), String(plan._id), 'the first order is tagged too');
    });

    test('without the repeat option nothing is scheduled', async () => {
        const before = await RecurringSupplyPlan.countDocuments();
        const res = await place({ items: items([soap, 1]) });
        assert.equal(res.status, 201);
        assert.equal(res.body.recurringPlan, null);
        assert.equal(await RecurringSupplyPlan.countDocuments(), before);
    });

    test('an unsupported repeat choice is refused and no order is placed', async () => {
        const orders = await B2BOrder.countDocuments();
        for (const frequency of ['daily', 'yearly', '', 7]) {
            const res = await place({ items: items([soap, 1]), recurring: { frequency } });
            // an empty choice means "no repeat"; any other unsupported value is an error
            if (frequency === '') assert.equal(res.status, 201); else {
                assert.equal(res.status, 400, String(frequency));
                assert.match(res.body.message, /Weekly, Fortnightly, Monthly/);
            }
        }
        assert.equal(await B2BOrder.countDocuments(), orders + 1, 'only the no-repeat order was placed');
    });

    test('the repeat is saved even when the first order needs no platform fee', async () => {
        await feeConfig(false);
        try {
            const plan = await startPlan('Monthly');
            assert.equal(plan.frequency, 'Monthly');
            assert.ok(plan.nextRunAt > new Date(Date.now() + 27 * DAY));
        } finally { await feeConfig(true); }
    });

    test('a vendor can keep at most 20 repeat orders; the order itself still goes through', async () => {
        const crowded = await createUser(api, env.baseUrl, '9990007310', 'Vendor');
        const seed = Array.from({ length: 20 }, () => ({ vendor: crowded.id, items: [{ materialId: soap._id, name: soap.materialName, quantity: 1 }], frequency: 'Weekly', nextRunAt: new Date(Date.now() + DAY) }));
        await RecurringSupplyPlan.insertMany(seed);
        const res = await place({ items: items([soap, 1]), recurring: { frequency: 'Weekly' } }, crowded);
        assert.equal(res.status, 201, 'the order is not lost');
        assert.equal(res.body.recurringPlan, null);
        assert.match(res.body.recurringError, /repeat schedule could not be saved/i);
        assert.equal(await RecurringSupplyPlan.countDocuments({ vendor: crowded.id }), 20);
    });
});

describe('the scheduled job places the next order', () => {
    let plan;
    before(async () => { plan = await startPlan('Weekly', vendor, [[soap, 4]]); });

    test('nothing happens before the plan is due', async () => {
        const summary = await runRecurringSupplyPass({ now: new Date() });
        assert.equal((await ordersOf(plan._id)).length, 1, 'still just the first order');
        assert.equal(summary.placed, 0);
        assert.equal((await RecurringSupplyPlan.findById(plan._id)).runCount, 0);
    });

    test('when due it places an order priced from the supplier\'s current rates, and asks the vendor to pay the fee', async () => {
        await VendorMasterSupply.updateOne({ _id: soap._id }, { $set: { wholesaleRate: 120 } }); // the supplier raised the price
        plan = await makeDue(plan);
        const now = new Date();
        const summary = await runRecurringSupplyPass({ now });
        assert.ok(summary.placed >= 1);

        const orders = await ordersOf(plan._id);
        assert.equal(orders.length, 2);
        const repeat = orders[1];
        assert.equal(repeat.status, 'PENDING_PAYMENT', 'waits for the platform fee');
        assert.equal(repeat.platformFee, 40);
        assert.equal(repeat.platformFeeStatus, 'PENDING');
        assert.ok(repeat.razorpayOrderId, 'a checkout is already open for it');
        assert.equal(repeat.items[0].quantity, 4);
        assert.equal(repeat.items[0].price, 141.6, 'new price 120 + 18% GST');
        assert.equal(String(repeat.vendor), vendor.id);
        assert.equal(repeat.shippingAddress, '1 Test Rd');
        assert.equal(repeat.pincode, '452001');
        assert.equal(String(repeat.supplier), supplier.id, 'goes to the supplier of that product');
        await VendorMasterSupply.updateOne({ _id: soap._id }, { $set: { wholesaleRate: 100 } });

        const after = await RecurringSupplyPlan.findById(plan._id);
        assert.equal(after.runCount, 1);
        assert.equal(after.lastError, '');
        assert.equal(String(after.lastOrderIds[0]), String(repeat._id));
        assert.ok(after.nextRunAt > now, 'the following order is scheduled');
        assert.ok(Math.abs(after.nextRunAt.getTime() - (plan.nextRunAt.getTime() + 7 * DAY)) < 1000, 'on the same weekly rhythm');
    });

    test('the vendor is told to pay the fee', async () => {
        const note = (await notes()).find((n) => n.payload?.kind === 'recurring_placed');
        assert.ok(note, 'notification exists');
        assert.match(note.title, /pay the platform fee/i);
        assert.match(note.message, /₹40/);
        assert.equal(note.type, 'b2b_order_update');
    });

    test('running the job again does not place the same cycle twice', async () => {
        await runRecurringSupplyPass({ now: new Date() });
        assert.equal((await ordersOf(plan._id)).length, 2);
    });

    test('the vendor reopens the fee payment from the order, pays, and the order is confirmed', async () => {
        const repeat = (await ordersOf(plan._id))[1];
        const checkout = await api(env.baseUrl, `/api/b2b-orders/${repeat._id}/fee-checkout`, { method: 'GET', token: vendor.token });
        assert.equal(checkout.status, 200, JSON.stringify(checkout.body));
        assert.equal(checkout.body.razorpayOrderId, repeat.razorpayOrderId);
        assert.equal(checkout.body.platformFeeAmount, 40);
        assert.equal(checkout.body.razorpayKeyId, gateway.env.RAZORPAY_KEY_ID);
        assert.deepEqual(checkout.body.orderIds.map(String), [String(repeat._id)]);

        const stockBefore = await stock(soap);
        const proof = gateway.pay(checkout.body.razorpayOrderId);
        const verified = await api(env.baseUrl, '/api/b2b-orders/verify-platform-fee', { method: 'POST', token: vendor.token, body: proof });
        assert.equal(verified.status, 200, JSON.stringify(verified.body));
        const confirmed = await B2BOrder.findById(repeat._id);
        assert.equal(confirmed.status, 'SUBMITTED');
        assert.equal(confirmed.platformFeeStatus, 'PAID');
        assert.notEqual(await stock(soap), stockBefore, 'supplier stock is reserved once the order is confirmed');

        const again = await api(env.baseUrl, `/api/b2b-orders/${repeat._id}/fee-checkout`, { method: 'GET', token: vendor.token });
        assert.equal(again.status, 409, 'nothing left to pay');
    });

    test('only the ordering vendor can open the fee payment', async () => {
        await feeConfig(true);
        const fresh = await makeDue(await startPlan('Weekly', vendor, [[bleach, 1]]));
        await runRecurringSupplyPass({ now: new Date() });
        const order = (await ordersOf(fresh._id))[1];
        assert.equal(order.status, 'PENDING_PAYMENT');
        const other = await api(env.baseUrl, `/api/b2b-orders/${order._id}/fee-checkout`, { method: 'GET', token: otherVendor.token });
        assert.equal(other.status, 403);
        const bySupplier = await api(env.baseUrl, `/api/b2b-orders/${order._id}/fee-checkout`, { method: 'GET', token: supplier.token });
        assert.equal(bySupplier.status, 403);
        const anon = await api(env.baseUrl, `/api/b2b-orders/${order._id}/fee-checkout`, { method: 'GET' });
        assert.equal(anon.status, 401);
    });
});

describe('when no platform fee is due', () => {
    test('the repeat order goes straight to the supplier and reserves stock', async () => {
        await feeConfig(false);
        try {
            const plan = await makeDue(await startPlan('Fortnightly', vendor, [[soap, 5]]));
            const stockBefore = await stock(soap);
            await runRecurringSupplyPass({ now: new Date() });
            const repeat = (await ordersOf(plan._id))[1];
            assert.equal(repeat.status, 'SUBMITTED');
            assert.equal(repeat.platformFeeStatus, 'NOT_APPLICABLE');
            assert.equal(repeat.razorpayOrderId, undefined);
            assert.equal(parseFloat(await stock(soap)), parseFloat(stockBefore) - 5);
            const note = (await notes()).filter((n) => n.payload?.kind === 'recurring_placed').pop();
            assert.match(note.title, /Repeat order placed/);
            assert.doesNotMatch(note.message, /platform fee/i);
        } finally { await feeConfig(true); }
    });
});

describe('catching up after downtime', () => {
    test('a plan that missed several cycles places one order, not one per missed cycle', async () => {
        const plan = await makeDue(await startPlan('Weekly', vendor, [[soap, 1]]), 30);
        const now = new Date();
        await runRecurringSupplyPass({ now });
        assert.equal((await ordersOf(plan._id)).length, 2, 'first + exactly one catch-up');
        const next = (await RecurringSupplyPlan.findById(plan._id)).nextRunAt;
        assert.ok(next > now && next <= new Date(now.getTime() + 7 * DAY), 'the next one is within a week');
        await runRecurringSupplyPass({ now });
        assert.equal((await ordersOf(plan._id)).length, 2);
    });

    test('two servers running the job at the same moment place the order once', async () => {
        const plan = await makeDue(await startPlan('Weekly', vendor, [[soap, 1]]));
        await Promise.all([runRecurringSupplyPass({ now: new Date() }), runRecurringSupplyPass({ now: new Date() })]);
        assert.equal((await ordersOf(plan._id)).length, 2);
    });
});

describe('managing a repeat order', () => {
    let plan;
    before(async () => { plan = await startPlan('Weekly', vendor, [[soap, 2]]); });

    test('the vendor sees their repeat orders, and others do not', async () => {
        const mine = await plans();
        assert.equal(mine.status, 200);
        assert.deepEqual(mine.body.frequencies, ['Weekly', 'Fortnightly', 'Monthly']);
        const row = mine.body.plans.find((p) => p._id === String(plan._id));
        assert.ok(row);
        assert.equal(row.frequency, 'Weekly');
        assert.equal(row.status, 'Active');
        assert.equal(row.items[0].name, 'Laundry Soap');
        assert.equal(row.items[0].quantity, 2);
        const theirs = await plans(otherVendor);
        assert.equal(theirs.status, 200);
        assert.equal(theirs.body.plans.length, 0);
    });

    test('only vendors have repeat orders, and only when logged in', async () => {
        assert.equal((await api(env.baseUrl, '/api/recurring-supply', { method: 'GET' })).status, 401);
        assert.equal((await plans(supplier)).status, 403);
        assert.equal((await patchPlan(plan._id, { status: 'Paused' }, supplier)).status, 403);
    });

    test('a vendor cannot touch someone else\'s repeat order', async () => {
        assert.equal((await patchPlan(plan._id, { status: 'Paused' }, otherVendor)).status, 404);
        assert.equal((await deletePlan(plan._id, otherVendor)).status, 404);
        assert.equal((await RecurringSupplyPlan.findById(plan._id)).status, 'Active');
    });

    test('a paused repeat order places nothing; resuming schedules the next regular date without a catch-up order', async () => {
        const paused = await patchPlan(plan._id, { status: 'Paused' });
        assert.equal(paused.status, 200);
        assert.equal(paused.body.plan.status, 'Paused');
        await makeDue(plan, 20);
        await runRecurringSupplyPass({ now: new Date() });
        assert.equal((await ordersOf(plan._id)).length, 1, 'nothing placed while paused');

        const resumed = await patchPlan(plan._id, { status: 'Active' });
        assert.equal(resumed.status, 200);
        assert.equal(resumed.body.plan.status, 'Active');
        assert.ok(new Date(resumed.body.plan.nextRunAt) > new Date(), 'no instant catch-up');
        await runRecurringSupplyPass({ now: new Date() });
        assert.equal((await ordersOf(plan._id)).length, 1);
    });

    test('changing how often it repeats moves the next date', async () => {
        const res = await patchPlan(plan._id, { frequency: 'Monthly' });
        assert.equal(res.status, 200);
        assert.equal(res.body.plan.frequency, 'Monthly');
        assert.ok(new Date(res.body.plan.nextRunAt) > new Date(Date.now() + 20 * DAY));
        const bad = await patchPlan(plan._id, { frequency: 'hourly' });
        assert.equal(bad.status, 400);
        assert.equal((await RecurringSupplyPlan.findById(plan._id)).frequency, 'Monthly');
    });

    test('bad requests are rejected', async () => {
        assert.equal((await patchPlan(plan._id, {})).status, 400);
        assert.equal((await patchPlan(plan._id, { status: 'Cancelled' })).status, 400, 'cancelling goes through DELETE');
        assert.equal((await patchPlan('not-an-id', { status: 'Paused' })).status, 400);
        assert.equal((await patchPlan(new mongoose.Types.ObjectId(), { status: 'Paused' })).status, 404);
    });

    test('cancelling stops it for good, keeps past orders, and hides it from the list', async () => {
        const res = await deletePlan(plan._id);
        assert.equal(res.status, 200);
        assert.equal((await RecurringSupplyPlan.findById(plan._id)).status, 'Cancelled');
        assert.ok(!(await plans()).body.plans.some((p) => p._id === String(plan._id)));
        await makeDue(plan, 3);
        await runRecurringSupplyPass({ now: new Date() });
        assert.equal((await ordersOf(plan._id)).length, 1, 'no more orders');
        assert.equal((await B2BOrder.countDocuments({ recurringPlan: plan._id })), 1, 'the original order is untouched');
        assert.equal((await deletePlan(plan._id)).status, 404, 'already cancelled');
        assert.equal((await patchPlan(plan._id, { status: 'Active' })).status, 404, 'a cancelled plan cannot be revived');
    });
});

describe('when items are no longer available', () => {
    test('items the supplier withdrew are left out, the rest is ordered, and the vendor is told', async () => {
        const plan = await startPlan('Weekly', vendor, [[soap, 2], [bleach, 3]]);
        await VendorMasterSupply.updateOne({ _id: bleach._id }, { $set: { isActive: 'n' } });
        try {
            await makeDue(plan);
            await runRecurringSupplyPass({ now: new Date() });
            const repeat = (await ordersOf(plan._id))[1];
            assert.ok(repeat);
            assert.deepEqual(repeat.items.map((i) => i.name), ['Laundry Soap']);
            const note = (await notes()).filter((n) => n.payload?.kind === 'recurring_placed').pop();
            assert.match(note.message, /left out: Bleach/);
        } finally { await VendorMasterSupply.updateOne({ _id: bleach._id }, { $set: { isActive: 'y' } }); }
    });

    test('if nothing is available the attempt fails, is retried, and the plan pauses after three tries', async () => {
        const plan = await startPlan('Weekly', vendor, [[bleach, 1]]);
        await VendorMasterSupply.updateOne({ _id: bleach._id }, { $set: { approvalStatus: 'Rejected' } });
        try {
            const before = (await notes()).length;
            let clock = Date.now();
            for (let attempt = 1; attempt <= 3; attempt += 1) {
                await makeDue(plan);
                await runRecurringSupplyPass({ now: new Date(clock) });
                const current = await RecurringSupplyPlan.findById(plan._id);
                assert.equal(current.failedAttempts, attempt);
                assert.match(current.lastError, /None of the items/);
                clock += 2 * 60 * 60 * 1000;
            }
            const finalPlan = await RecurringSupplyPlan.findById(plan._id);
            assert.equal(finalPlan.status, 'Paused');
            assert.equal((await ordersOf(plan._id)).length, 1, 'no order was placed');
            const fresh = (await notes()).slice(before);
            assert.deepEqual(fresh.map((n) => n.payload.kind), ['recurring_failed', 'recurring_failed'], 'told on the first failure and when it paused, not every retry');
            assert.match(fresh[1].title, /paused/i);

            // Once the supplier has the item back, resuming works and clears the error.
            await VendorMasterSupply.updateOne({ _id: bleach._id }, { $set: { approvalStatus: 'Approved' } });
            const resumed = await patchPlan(plan._id, { status: 'Active' });
            assert.equal(resumed.status, 200);
            assert.equal(resumed.body.plan.lastError, '');
        } finally { await VendorMasterSupply.updateOne({ _id: bleach._id }, { $set: { approvalStatus: 'Approved' } }); }
    });
});

describe('a refusal from the gateway', () => {
    test('when the platform fee cannot be opened, nothing is saved and the plan retries later', async () => {
        const plan = await makeDue(await startPlan('Weekly', vendor, [[soap, 1]]));
        const saved = { ...process.env };
        process.env.RAZORPAY_KEY_ID = '';
        process.env.RAZORPAY_KEY_SECRET = '';
        try {
            await runRecurringSupplyPass({ now: new Date() });
        } finally { Object.assign(process.env, { RAZORPAY_KEY_ID: saved.RAZORPAY_KEY_ID, RAZORPAY_KEY_SECRET: saved.RAZORPAY_KEY_SECRET }); }
        assert.equal((await ordersOf(plan._id)).length, 1, 'no half-made order');
        const current = await RecurringSupplyPlan.findById(plan._id);
        assert.equal(current.failedAttempts, 1);
        assert.match(current.lastError, /payment gateway/i);
        assert.equal(current.status, 'Active', 'still scheduled');
    });
});
