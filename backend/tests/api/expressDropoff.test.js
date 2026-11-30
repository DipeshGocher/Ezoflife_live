/**
 * Express delivery rules (client item 17) and the drop-off promise for normal delivery (item 16).
 *
 * The admin sets, per service type, the pickup cut-off time and when the drop-off is promised, e.g.
 * "Iron: pickup before 1 PM -> same-day drop-off from 6 PM, otherwise the next day from 9 AM".
 * The customer app only offers valid drop-offs, and the server refuses anything else, so the promise
 * cannot be broken by a stale app or a hand-made request.
 */
import { test, describe, before, after } from 'node:test';
import assert from 'node:assert/strict';
import mongoose from 'mongoose';
import { startTestEnvironment, api, FIXTURE_SERVICE_ID } from '../helpers/testEnvironment.js';
import { orderPayload, createUser, tokenFor } from '../helpers/factories.js';

let env, admin, customer, Order, ironId, shirtId;
const KEY = 'express_delivery_rules';
const IRON = { serviceType: 'Iron', enabled: true, cutoffTime: '13:00', daysBeforeCutoff: 0, timeBeforeCutoff: '18:00', daysAfterCutoff: 1, timeAfterCutoff: '09:00' };

const readRules = async () => (await api(env.baseUrl, '/api/admin/config', { method: 'GET' })).body.find((c) => c.key === KEY);
const saveRules = (value, token = admin) => api(env.baseUrl, '/api/admin/config', { method: 'POST', token, body: { key: KEY, value } });
const saveDays = (value) => api(env.baseUrl, '/api/admin/config', { method: 'POST', token: admin, body: { key: 'normal_min_dropoff_days', value } });

/** Place an order with machine-readable slot dates, the way the app now sends them. */
const order = ({ service = shirtId, mode = 'Normal', pickup = ['2026-12-01', '09:00 AM - 11:00 AM'], drop = ['2026-12-04', '09:00 AM - 11:00 AM'], extra = {}, iso = true } = {}) =>
    api(env.baseUrl, '/api/orders', {
        method: 'POST', token: customer.token,
        body: orderPayload(customer.id, {
            items: (Array.isArray(service) ? service : [service]).map((serviceId) => ({ serviceId, quantity: 1 })),
            deliveryMode: mode,
            pickupSlot: { date: 'TOMORROW, Dec 1', time: pickup[1], ...(iso ? { isoDate: pickup[0] } : {}) },
            deliverySlot: { date: 'FRI, Dec 4', time: drop[1], ...(iso ? { isoDate: drop[0] } : {}) },
            ...extra,
        }),
    });
const count = () => Order.countDocuments();

before(async () => {
    env = await startTestEnvironment();
    admin = tokenFor('Admin');
    customer = await createUser(api, env.baseUrl, '9990000401', 'Customer');
    await mongoose.connect(env.mongoUri);
    Order = (await import('../../src/models/Order.js')).default;
    const Category = (await import('../../src/models/Category.js')).default;
    const MasterService = (await import('../../src/models/MasterService.js')).default;
    const ironing = await Category.create({ mainCategory: 'Laundry', subCategory: 'Iron' });
    const [iron, shirt] = await MasterService.create([
        { itemName: 'Shirt Press', categoryId: ironing._id, basePrice: 20, discountedPrice: 20, gst: 5, sacCode: '9994', unit: 'per_item' },
        { itemName: 'Wash & Fold', categoryId: new mongoose.Types.ObjectId(), basePrice: 100, discountedPrice: 100, gst: 5, sacCode: '9994', unit: 'per_item' },
    ]);
    ironId = String(iron._id);
    shirtId = FIXTURE_SERVICE_ID;
    assert.ok(shirt);
}, { timeout: 90000 });
after(async () => { await mongoose.disconnect().catch(() => {}); if (env) await env.stop(); });

describe('the admin sets the express rules', () => {
    test('there are none to start with, and the app can read the setting without logging in', async () => {
        const row = await readRules();
        assert.ok(row);
        assert.deepEqual(row.value, []);
    });

    test('saving the client\'s Iron example works, is cleaned, and is what the app reads', async () => {
        const res = await saveRules([{ ...IRON, serviceType: '  Iron ', id: 'rule-1' }]);
        assert.equal(res.status, 200, JSON.stringify(res.body));
        assert.deepEqual(res.body.value, [{ ...IRON, id: 'rule-1' }]);
        assert.deepEqual((await readRules()).value, [{ ...IRON, id: 'rule-1' }]);
    });

    test('rules can be removed again', async () => {
        assert.equal((await saveRules([])).status, 200);
        assert.deepEqual((await readRules()).value, []);
    });

    test('invalid rules are refused with a clear message, and the old rules stay', async () => {
        await saveRules([IRON]);
        const attempts = [
            [{ ...IRON, serviceType: '' }, /choose the service type/],
            [{ ...IRON, cutoffTime: '1pm' }, /cut-off time/],
            [{ ...IRON, timeBeforeCutoff: '99:00' }, /drop-off times/],
            [{ ...IRON, daysBeforeCutoff: -1 }, /whole numbers/],
            [{ ...IRON, daysAfterCutoff: 9 }, /whole numbers/],
            [{ ...IRON, daysBeforeCutoff: 2, daysAfterCutoff: 1 }, /earlier drop-off/],
        ];
        for (const [rule, message] of attempts) {
            const res = await saveRules([rule]);
            assert.equal(res.status, 400, JSON.stringify(rule));
            assert.match(res.body.message, message);
        }
        assert.equal((await saveRules([IRON, { ...IRON, serviceType: 'iron' }])).status, 400, 'duplicate service type');
        assert.equal((await saveRules('not a list')).status, 400);
        assert.equal((await saveRules({})).status, 400);
        assert.equal((await saveRules(null)).status, 400);
        assert.deepEqual((await readRules()).value.map((r) => r.serviceType), ['Iron'], 'unchanged');
    });

    test('only an admin can change them', async () => {
        const asCustomer = await saveRules([], customer.token);
        assert.ok([401, 403].includes(asCustomer.status), String(asCustomer.status));
        const anonymous = await saveRules([], null);
        assert.ok([401, 403].includes(anonymous.status), String(anonymous.status));
        assert.equal((await readRules()).value.length, 1);
    });
});

describe('normal delivery is held to the admin\'s minimum days', () => {
    before(async () => { await saveRules([]); await saveDays(3); });

    test('a drop-off sooner than 3 days after pickup is refused and no order is made', async () => {
        const before = await count();
        const res = await order({ drop: ['2026-12-03', '09:00 AM - 11:00 AM'] });
        assert.equal(res.status, 400, JSON.stringify(res.body));
        assert.equal(res.body.code, 'DROPOFF_TOO_EARLY');
        assert.match(res.body.message, /earliest drop-off for this order is 2026-12-04 from 9:00 AM/);
        assert.deepEqual(res.body.earliest, { date: '2026-12-04', minutes: 540 });
        assert.equal(await count(), before);
    });

    test('exactly 3 days later at the same time is allowed; an earlier slot that day is not', async () => {
        assert.equal((await order({ drop: ['2026-12-04', '09:00 AM - 11:00 AM'] })).status, 201);
        const early = await order({ drop: ['2026-12-04', '07:00 AM - 09:00 AM'] });
        assert.equal(early.status, 400);
        assert.equal(early.body.code, 'DROPOFF_TOO_EARLY');
        assert.equal((await order({ drop: ['2026-12-05', '07:00 AM - 09:00 AM'] })).status, 201);
    });

    test('the number of days follows the admin setting', async () => {
        await saveDays(5);
        assert.equal((await order({ drop: ['2026-12-04', '09:00 AM - 11:00 AM'] })).status, 400);
        assert.equal((await order({ drop: ['2026-12-06', '09:00 AM - 11:00 AM'] })).status, 201);
        await saveDays(1);
        assert.equal((await order({ drop: ['2026-12-02', '09:00 AM - 11:00 AM'] })).status, 201);
        await saveDays(3);
    });

    test('a pickup on the last day of the year still counts correctly', async () => {
        const res = await order({ pickup: ['2026-12-30', '09:00 AM - 11:00 AM'], drop: ['2027-01-01', '09:00 AM - 11:00 AM'] });
        assert.equal(res.status, 400);
        assert.equal(res.body.earliest.date, '2027-01-02');
        assert.equal((await order({ pickup: ['2026-12-30', '09:00 AM - 11:00 AM'], drop: ['2027-01-02', '09:00 AM - 11:00 AM'] })).status, 201);
    });

    test('orders without machine-readable dates (older apps, staff) are not checked', async () => {
        const res = await order({ iso: false, drop: ['2026-12-02', '09:00 AM - 11:00 AM'] });
        assert.equal(res.status, 201);
    });
});

describe('express delivery with the Iron rule (pickup before 1 PM: same day from 6 PM, otherwise next day from 9 AM)', () => {
    before(async () => { await saveRules([IRON]); await saveDays(3); });
    const iron = (pickupTime, dropDate, dropTime) => order({ service: ironId, mode: 'Express', pickup: ['2026-12-01', pickupTime], drop: [dropDate, dropTime] });

    test('picked up in the morning, it can come back the same evening', async () => {
        assert.equal((await iron('09:00 AM - 11:00 AM', '2026-12-01', '07:00 PM - 09:00 PM')).status, 201);
        assert.equal((await iron('09:00 AM - 11:00 AM', '2026-12-01', '08:00 PM - 10:00 PM')).status, 201);
    });

    test('but not before 6 PM that day', async () => {
        const res = await iron('09:00 AM - 11:00 AM', '2026-12-01', '05:00 PM - 07:00 PM');
        assert.equal(res.status, 400);
        assert.equal(res.body.code, 'DROPOFF_TOO_EARLY');
        assert.match(res.body.message, /2026-12-01 from 6:00 PM/);
        assert.equal((await iron('09:00 AM - 11:00 AM', '2026-12-01', '03:00 PM - 05:00 PM')).status, 400);
    });

    test('picked up at or after 1 PM, the same day is no longer possible: next day from 9 AM', async () => {
        const sameDay = await iron('01:00 PM - 03:00 PM', '2026-12-01', '08:00 PM - 10:00 PM');
        assert.equal(sameDay.status, 400);
        assert.match(sameDay.body.message, /2026-12-02 from 9:00 AM/);
        assert.equal((await iron('01:00 PM - 03:00 PM', '2026-12-02', '07:00 AM - 09:00 AM')).status, 400, 'a slot that starts before 9 AM');
        assert.equal((await iron('01:00 PM - 03:00 PM', '2026-12-02', '09:00 AM - 11:00 AM')).status, 201);
    });

    test('a pickup slot that starts before 1 PM counts as before 1 PM', async () => {
        assert.equal((await iron('11:00 AM - 01:00 PM', '2026-12-01', '07:00 PM - 09:00 PM')).status, 201);
    });

    test('a service with no rule keeps the standard express promise: the next day at the pickup time', async () => {
        const wash = (dropDate, dropTime) => order({ service: shirtId, mode: 'Express', pickup: ['2026-12-01', '09:00 AM - 11:00 AM'], drop: [dropDate, dropTime] });
        assert.equal((await wash('2026-12-01', '08:00 PM - 10:00 PM')).status, 400);
        assert.equal((await wash('2026-12-02', '07:00 AM - 09:00 AM')).status, 400);
        assert.equal((await wash('2026-12-02', '09:00 AM - 11:00 AM')).status, 201);
    });

    test('an order with both waits for the slower one', async () => {
        const both = (dropDate, dropTime) => order({ service: [ironId, shirtId], mode: 'Express', pickup: ['2026-12-01', '09:00 AM - 11:00 AM'], drop: [dropDate, dropTime] });
        assert.equal((await both('2026-12-01', '08:00 PM - 10:00 PM')).status, 400, 'the wash cannot be back the same day');
        assert.equal((await both('2026-12-02', '09:00 AM - 11:00 AM')).status, 201);
    });

    test('the same Iron order on normal delivery ignores the express rule', async () => {
        const res = await order({ service: ironId, mode: 'Normal', drop: ['2026-12-01', '08:00 PM - 10:00 PM'] });
        assert.equal(res.status, 400);
        assert.match(res.body.message, /2026-12-04/, 'normal rule applies instead');
        assert.equal((await order({ service: ironId, mode: 'Normal', drop: ['2026-12-04', '09:00 AM - 11:00 AM'] })).status, 201);
    });

    test('the day and time can be changed by the admin and the server follows', async () => {
        await saveRules([{ ...IRON, cutoffTime: '10:00', daysBeforeCutoff: 1, timeBeforeCutoff: '12:00', daysAfterCutoff: 2, timeAfterCutoff: '20:00' }]);
        assert.equal((await iron('09:00 AM - 11:00 AM', '2026-12-01', '08:00 PM - 10:00 PM')).status, 400, 'no longer same day');
        assert.equal((await iron('09:00 AM - 11:00 AM', '2026-12-02', '11:00 AM - 01:00 PM')).status, 400, 'before 12:00');
        assert.equal((await iron('09:00 AM - 11:00 AM', '2026-12-02', '01:00 PM - 03:00 PM')).status, 201);
        assert.equal((await iron('11:00 AM - 01:00 PM', '2026-12-02', '08:00 PM - 10:00 PM')).status, 400, 'after the 10 AM cut-off: two days later');
        assert.equal((await iron('11:00 AM - 01:00 PM', '2026-12-03', '08:00 PM - 10:00 PM')).status, 201);
        await saveRules([IRON]);
    });
});

describe('express delivery switched off for a service type', () => {
    before(async () => { await saveRules([{ ...IRON, enabled: false }]); });
    after(async () => { await saveRules([]); });

    test('an express order with that service is refused, naming it, and nothing is created', async () => {
        const before = await count();
        const res = await order({ service: ironId, mode: 'Express', drop: ['2026-12-05', '09:00 AM - 11:00 AM'] });
        assert.equal(res.status, 400);
        assert.equal(res.body.code, 'EXPRESS_NOT_AVAILABLE');
        assert.match(res.body.message, /not available for: Shirt Press/);
        assert.equal(await count(), before);
    });

    test('a mixed order is refused too, but only the blocked service is named', async () => {
        const res = await order({ service: [ironId, shirtId], mode: 'Express', drop: ['2026-12-05', '09:00 AM - 11:00 AM'] });
        assert.equal(res.status, 400);
        assert.match(res.body.message, /Shirt Press/);
        assert.doesNotMatch(res.body.message, /Wash/);
    });

    test('normal delivery of that service is untouched, and other services still go express', async () => {
        assert.equal((await order({ service: ironId, mode: 'Normal', drop: ['2026-12-04', '09:00 AM - 11:00 AM'] })).status, 201);
        assert.equal((await order({ service: shirtId, mode: 'Express', drop: ['2026-12-02', '09:00 AM - 11:00 AM'] })).status, 201);
    });
});

describe('an "all services" rule', () => {
    after(async () => { await saveRules([]); });

    test('applies to every service without a rule of its own', async () => {
        await saveRules([{ ...IRON, serviceType: '*', daysBeforeCutoff: 2, daysAfterCutoff: 3 }]);
        const express = (service, dropDate) => order({ service, mode: 'Express', drop: [dropDate, '09:00 PM - 10:00 PM'.replace('09:00 PM', '08:00 PM')] });
        assert.equal((await express(shirtId, '2026-12-02')).status, 400);
        assert.equal((await express(shirtId, '2026-12-03')).status, 201);
        await saveRules([{ ...IRON, serviceType: '*', daysBeforeCutoff: 2, daysAfterCutoff: 3 }, IRON]);
        assert.equal((await express(ironId, '2026-12-01')).status, 201, 'the specific rule wins for Iron');
    });
});

describe('the customer is stopped before paying', () => {
    test('opening an online checkout with a drop-off the rules do not allow is refused, with the reason', async () => {
        await saveRules([IRON]);
        const res = await api(env.baseUrl, '/api/orders/razorpay', {
            method: 'POST', token: customer.token,
            body: {
                purpose: 'CUSTOMER_ORDER',
                order: {
                    items: [{ serviceId: ironId, quantity: 1 }], pickupLocation: { lat: 22.7196, lng: 75.8577 }, deliveryMode: 'Express',
                    pickupSlot: { date: 'x', time: '01:00 PM - 03:00 PM', isoDate: '2026-12-01' },
                    deliverySlot: { date: 'y', time: '08:00 PM - 10:00 PM', isoDate: '2026-12-01' },
                },
            },
        });
        assert.equal(res.status, 400);
        assert.equal(res.body.code, 'DROPOFF_TOO_EARLY');
        assert.match(res.body.message, /2026-12-02 from 9:00 AM/);
        await saveRules([]);
    });
});
