/**
 * Admin broadcast (Notifications > Offers / Maintenance / Payment).
 *
 * Regression: the admin "Broadcast Notification" button used to be a fake
 * (a setTimeout, no request). An admin who "broadcast" the offer FRESH20 sent
 * nothing, and no FRESH20 promotion existed, so a customer applying it in the
 * cart got "Invalid promo code".
 *
 * Verifies that a broadcast really reaches users, that an attached promo code
 * must be a live admin promotion, and that only admins can broadcast.
 */
import { test, describe, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startTestEnvironment, api } from '../helpers/testEnvironment.js';
import { createUser, tokenFor } from '../helpers/factories.js';

let env, admin, customer, customer2, vendor, supplier;
const DAY = 24 * 60 * 60 * 1000;

const broadcast = (body, token = admin.token) =>
    api(env.baseUrl, '/api/notifications/broadcast', { method: 'POST', token, body });

const feed = async (user, role) => {
    const res = await api(env.baseUrl, `/api/notifications?userId=${user.id}&role=${role}`, { method: 'GET', token: user.token });
    assert.equal(res.status, 200);
    return res.body;
};

before(async () => {
    env = await startTestEnvironment();
    admin = { token: tokenFor('Admin') };
    customer = await createUser(api, env.baseUrl, '9990000181', 'Customer');
    customer2 = await createUser(api, env.baseUrl, '9990000182', 'Customer');
    vendor = await createUser(api, env.baseUrl, '9990000183', 'Vendor');
    supplier = await createUser(api, env.baseUrl, '9990000184', 'Supplier');
    assert.ok(customer.token && customer2.token && vendor.token && supplier.token);

    // A live admin platform promo, and one that is NOT usable.
    const mk = (code, extra = {}) => api(env.baseUrl, '/api/promotions', {
        method: 'POST', token: admin.token,
        body: {
            title: `Promo ${code}`, code, owner_type: 'PLATFORM',
            discountType: 'Percentage', discountValue: 20, minOrderValue: 0, usageLimit: 100,
            start_date: new Date(Date.now() - DAY).toISOString(),
            expiryDate: new Date(Date.now() + 30 * DAY).toISOString(),
            status: 'Active', ...extra,
        },
    });
    assert.equal((await mk('FRESH20')).status, 201);
    assert.equal((await mk('PAUSED10', { status: 'Paused' })).status, 201);
    assert.equal((await mk('OLD5', {
        start_date: new Date(Date.now() - 10 * DAY).toISOString(),
        expiryDate: new Date(Date.now() - DAY).toISOString(),
    })).status, 201);
}, { timeout: 90000 });

after(async () => { if (env) await env.stop(); });

describe('POST /api/notifications/broadcast', () => {
    test('only an admin may broadcast', async () => {
        const body = { title: 'Hi', message: 'Hello', audience: 'all' };
        assert.equal((await broadcast(body, customer.token)).status, 403);
        assert.equal((await broadcast(body, vendor.token)).status, 403);
        assert.equal((await api(env.baseUrl, '/api/notifications/broadcast', { method: 'POST', body })).status, 401);
    });

    test('validates title, message, length, audience and kind', async () => {
        assert.equal((await broadcast({ message: 'x', audience: 'customers' })).status, 400);
        assert.equal((await broadcast({ title: 'x', audience: 'customers' })).status, 400);
        assert.equal((await broadcast({ title: 'x', message: 'y'.repeat(201), audience: 'customers' })).status, 400);
        assert.equal((await broadcast({ title: 'x', message: 'y', audience: 'martians' })).status, 400);
        assert.equal((await broadcast({ title: 'x', message: 'y', audience: 'customers', kind: 'spam' })).status, 400);
    });

    test('an offer with a live promo code reaches every customer and carries the code', async () => {
        const res = await broadcast({
            title: 'EXCLUSIVE OFFER', message: 'Flat 20% OFF. Use code FRESH20', audience: 'customers', kind: 'offers', promoCode: 'fresh20',
        });
        assert.equal(res.status, 201, JSON.stringify(res.body));
        assert.equal(res.body.promoCode, 'FRESH20');
        assert.ok(res.body.sent >= 2);

        for (const c of [customer, customer2]) {
            const n = (await feed(c, 'user')).find(x => x.title === 'EXCLUSIVE OFFER');
            assert.ok(n, 'customer must see the broadcast');
            assert.equal(n.type, 'promotion');
            assert.equal(n.isRead, false);
            assert.equal(n.payload.promoCode, 'FRESH20');
            assert.equal(n.payload.discountValue, 20);
        }
    });

    test('the code a customer was told about actually applies in the cart', async () => {
        const res = await api(env.baseUrl, '/api/promotions/validate', {
            method: 'POST', token: customer.token, body: { code: 'FRESH20', orderValue: 500 },
        });
        assert.equal(res.status, 200, JSON.stringify(res.body));
    });

    test('audience is respected: a customers-only broadcast does not reach vendors or suppliers', async () => {
        await broadcast({ title: 'CUSTOMERS ONLY', message: 'hi', audience: 'customers' });
        assert.ok((await feed(customer, 'user')).some(n => n.title === 'CUSTOMERS ONLY'));
        assert.ok(!(await feed(vendor, 'vendor')).some(n => n.title === 'CUSTOMERS ONLY'));
        assert.ok(!(await feed(supplier, 'supplier')).some(n => n.title === 'CUSTOMERS ONLY'));
    });

    test('"vendors" and "all" reach the right roles', async () => {
        await broadcast({ title: 'VENDORS ONLY', message: 'hi', audience: 'vendors', kind: 'maintenance' });
        assert.ok((await feed(vendor, 'vendor')).some(n => n.title === 'VENDORS ONLY' && n.type === 'announcement'));
        assert.ok(!(await feed(customer, 'user')).some(n => n.title === 'VENDORS ONLY'));

        await broadcast({ title: 'EVERYONE', message: 'hi', audience: 'all', kind: 'payment' });
        assert.ok((await feed(customer, 'user')).some(n => n.title === 'EVERYONE'));
        assert.ok((await feed(vendor, 'vendor')).some(n => n.title === 'EVERYONE'));
        assert.ok((await feed(supplier, 'supplier')).some(n => n.title === 'EVERYONE'));
    });

    test('a code that does not exist is rejected, nothing is sent (the original FRESH20 bug)', async () => {
        const before = (await feed(customer, 'user')).length;
        const res = await broadcast({ title: 'GHOST', message: 'Use GHOST50', audience: 'customers', kind: 'offers', promoCode: 'GHOST50' });
        assert.equal(res.status, 400);
        assert.match(res.body.message, /does not exist/i);
        const after = await feed(customer, 'user');
        assert.equal(after.length, before);
        assert.ok(!after.some(n => n.title === 'GHOST'));
    });

    test('paused and expired codes are rejected', async () => {
        const paused = await broadcast({ title: 'P', message: 'm', audience: 'customers', promoCode: 'PAUSED10' });
        assert.equal(paused.status, 400);
        assert.match(paused.body.message, /not active/i);
        const expired = await broadcast({ title: 'E', message: 'm', audience: 'customers', promoCode: 'OLD5' });
        assert.equal(expired.status, 400);
        assert.match(expired.body.message, /expired|not active/i);
    });

    test('a promo code cannot be attached to a non-offer broadcast', async () => {
        const res = await broadcast({ title: 'M', message: 'm', audience: 'customers', kind: 'maintenance', promoCode: 'FRESH20' });
        assert.equal(res.status, 400);
    });

    test('a vendor-owned promo cannot be broadcast as an admin offer', async () => {
        const code = `VEND${Date.now()}`;
        const made = await api(env.baseUrl, '/api/promotions', {
            method: 'POST', token: vendor.token,
            body: {
                title: 'Vendor promo', code, owner_type: 'VENDOR', vendorId: vendor.id, discountType: 'Flat', discountValue: 50,
                start_date: new Date(Date.now() - DAY).toISOString(), expiryDate: new Date(Date.now() + 30 * DAY).toISOString(),
            },
        });
        assert.equal(made.status, 201);
        const res = await broadcast({ title: 'V', message: 'm', audience: 'customers', kind: 'offers', promoCode: code });
        assert.equal(res.status, 400);
    });
});
