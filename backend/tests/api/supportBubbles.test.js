/**
 * Support notification bubbles.
 *
 * Requirements covered:
 *  - Vendor and customer are told when support responds (a bubble tied to the exact order).
 *  - The bubble only goes away on an action: the vendor/customer replying, or the ticket being
 *    resolved/closed. Merely fetching the list or viewing the ticket must NOT clear it.
 *  - Admin: the sidebar bubble counts down after the admin replies or changes the status
 *    (it used to stay forever because it counted every Open / In Progress ticket).
 *  - Each role only ever sees its own bubbles.
 */
import { test, describe, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startTestEnvironment, api } from '../helpers/testEnvironment.js';
import { createUser, tokenFor } from '../helpers/factories.js';

let env, admin, customer, otherCustomer, vendor;
const ORDER_ID = '60d5ec49f1b2c8b1f8e4e1b1';
const ORDER_ID_2 = '60d5ec49f1b2c8b1f8e4e1b2';

const awaiting = async (user) => {
    const res = await api(env.baseUrl, '/api/tickets/my/awaiting', { method: 'GET', token: user.token });
    assert.equal(res.status, 200, JSON.stringify(res.body));
    return res.body;
};
const adminCounts = async () => {
    const res = await api(env.baseUrl, '/api/admin/sidebar-counts', { method: 'GET', token: admin.token });
    assert.equal(res.status, 200, JSON.stringify(res.body));
    return res.body;
};
const open = (user, orderId, extra = {}) => api(env.baseUrl, '/api/tickets', {
    method: 'POST', token: user.token,
    body: { order: orderId, subject: 'Help with order', category: 'Others', message: 'Need help', ...extra },
});
const reply = (ticketId, token, message = 'a reply') => api(env.baseUrl, `/api/tickets/${ticketId}/messages`, { method: 'POST', token, body: { message } });
const setStatus = (ticketId, status) => api(env.baseUrl, `/api/tickets/admin/${ticketId}/status`, { method: 'PATCH', token: admin.token, body: { status } });

before(async () => {
    env = await startTestEnvironment();
    admin = { token: tokenFor('Admin') };
    customer = await createUser(api, env.baseUrl, '9990000191', 'Customer');
    otherCustomer = await createUser(api, env.baseUrl, '9990000192', 'Customer');
    vendor = await createUser(api, env.baseUrl, '9990000193', 'Vendor');
    const mongoose = (await import('mongoose')).default;
    const conn = await mongoose.createConnection(env.mongoUri).asPromise();
    const orders = conn.collection('orders');
    const oid = (v) => new mongoose.Types.ObjectId(v);
    await orders.insertOne({ _id: oid(ORDER_ID), orderId: 'T-BUBBLE-1', customer: oid(customer.id), vendor: oid(vendor.id), status: 'PROCESSING' });
    await orders.insertOne({ _id: oid(ORDER_ID_2), orderId: 'T-BUBBLE-2', customer: oid(customer.id), vendor: oid(vendor.id), status: 'DELIVERED' });
    await conn.close();
    assert.ok(customer.token && vendor.token && otherCustomer.token);
}, { timeout: 90000 });

after(async () => { if (env) await env.stop(); });

describe('Vendor bubble', () => {
    let ticketId;

    test('no bubble before support has responded (a fresh ticket waits on admin, not on the vendor)', async () => {
        const res = await open(vendor, ORDER_ID, { userType: 'Vendor' });
        assert.equal(res.status, 201);
        ticketId = res.body._id;
        assert.equal((await awaiting(vendor)).total, 0);
    });

    test('admin reply raises a bubble tied to that exact order and sends a saved notification', async () => {
        const res = await reply(ticketId, admin.token, 'We are checking with the rider.');
        assert.equal(res.status, 200);
        const a = await awaiting(vendor);
        assert.equal(a.total, 1);
        assert.equal(a.tickets[0].orderId, ORDER_ID);
        assert.equal(a.tickets[0].ticketId, ticketId);

        const notes = await api(env.baseUrl, `/api/notifications?userId=${vendor.id}&role=vendor`, { method: 'GET', token: vendor.token });
        const n = notes.body.find(x => x.type === 'support_reply');
        assert.ok(n, 'vendor must get a persisted notification');
        assert.equal(String(n.orderId), ORDER_ID);
        assert.equal(n.isRead, false);
    });

    test('merely viewing the ticket / the list does NOT clear the bubble', async () => {
        await api(env.baseUrl, `/api/tickets/${ticketId}`, { method: 'GET', token: vendor.token });
        await api(env.baseUrl, `/api/tickets/order/${ORDER_ID}?role=Vendor`, { method: 'GET', token: vendor.token });
        await awaiting(vendor);
        assert.equal((await awaiting(vendor)).total, 1);
    });

    test('other people never see the vendor bubble', async () => {
        assert.equal((await awaiting(customer)).total, 0);
        assert.equal((await awaiting(otherCustomer)).total, 0);
    });

    test('the vendor replying (a manual response) clears it', async () => {
        const res = await reply(ticketId, vendor.token, 'Thanks, rider arrived.');
        assert.equal(res.status, 200);
        assert.equal((await awaiting(vendor)).total, 0);
    });

    test('a status change by admin raises it again, resolving clears it', async () => {
        await reply(ticketId, admin.token, 'Anything else?');
        assert.equal((await awaiting(vendor)).total, 1);
        const resolved = await setStatus(ticketId, 'Resolved');
        assert.equal(resolved.status, 200);
        assert.equal((await awaiting(vendor)).total, 0, 'a resolved ticket owes the vendor nothing');
    });
});

describe('Customer bubble (same logic as vendor)', () => {
    let t1, t2;

    test('bubbles are per order: two orders, two independent bubbles', async () => {
        t1 = (await open(customer, ORDER_ID)).body._id;
        t2 = (await open(customer, ORDER_ID_2)).body._id;
        assert.equal((await awaiting(customer)).total, 0);

        await reply(t1, admin.token, 'About order 1');
        await reply(t2, admin.token, 'About order 2');
        const a = await awaiting(customer);
        assert.equal(a.total, 2);
        assert.deepEqual(a.tickets.map(t => t.orderId).sort(), [ORDER_ID, ORDER_ID_2].sort());
    });

    test('replying to one order only clears that order\'s bubble', async () => {
        await reply(t1, customer.token, 'Got it');
        const a = await awaiting(customer);
        assert.equal(a.total, 1);
        assert.equal(a.tickets[0].orderId, ORDER_ID_2);
    });

    test('a customer bubble is not shown in the vendor app and vice versa (userType separation)', async () => {
        assert.equal((await awaiting(vendor)).total, 0);
    });

    test('an admin status change (Open -> In Progress) raises the bubble for the customer', async () => {
        const t3 = (await open(customer, ORDER_ID, { subject: 'Fresh ticket' })).body._id;
        assert.ok(!(await awaiting(customer)).tickets.some(t => t.ticketId === t3), 'fresh ticket owes nothing to the customer');
        const res = await setStatus(t3, 'In Progress');
        assert.equal(res.status, 200);
        assert.ok((await awaiting(customer)).tickets.some(t => t.ticketId === t3));
    });

    test('setting the status it already has is not an action: no bubble is raised', async () => {
        await reply(t1, customer.token, 'Another question'); // t1 is already In Progress and now owes admin
        assert.ok(!(await awaiting(customer)).tickets.some(t => t.ticketId === t1));
        const res = await setStatus(t1, 'In Progress');
        assert.equal(res.status, 200);
        assert.ok(!(await awaiting(customer)).tickets.some(t => t.ticketId === t1));
    });
});

describe('Admin bubble counts down', () => {
    let a, b;
    const supportCount = async () => (await adminCounts()).supportTickets;

    test('a new ticket raises the count; the count is not inflated by tickets support already answered', async () => {
        const base = await supportCount();
        a = (await open(otherCustomer, null, { category: 'Others' })).body._id;
        b = (await open(otherCustomer, null, { category: 'Payment Issue', subject: 'Second' })).body._id;
        assert.equal(await supportCount(), base + 2);
    });

    test('REGRESSION: admin replying makes the count go down (it used to stay)', async () => {
        const before = await supportCount();
        const res = await reply(a, admin.token, 'Looking into it');
        assert.equal(res.status, 200);
        assert.equal(res.body.status, 'In Progress', 'status auto-moves to In Progress (still an open ticket)');
        assert.equal(await supportCount(), before - 1);
    });

    test('REGRESSION: admin changing the status makes the count go down', async () => {
        const before = await supportCount();
        assert.equal((await setStatus(b, 'In Progress')).status, 200);
        assert.equal(await supportCount(), before - 1);
    });

    test('when the requester writes back, the admin bubble comes back', async () => {
        const before = await supportCount();
        await reply(a, otherCustomer.token, 'Still waiting!');
        assert.equal(await supportCount(), before + 1);
    });

    test('resolving removes it', async () => {
        const before = await supportCount();
        await setStatus(a, 'Resolved');
        assert.equal(await supportCount(), before - 1);
    });

    test('dispute-category tickets are counted separately and also count down', async () => {
        const base = (await adminCounts()).disputes;
        const d = (await open(otherCustomer, null, { category: 'Damaged Items', subject: 'Broken' })).body._id;
        assert.equal((await adminCounts()).disputes, base + 1);
        await reply(d, admin.token, 'Sorry about that');
        assert.equal((await adminCounts()).disputes, base);
    });
});

describe('Guard rails', () => {
    test('status must be a real status (was a 500, now a 400)', async () => {
        const id = (await open(otherCustomer, null)).body._id;
        const res = await setStatus(id, 'Banana');
        assert.equal(res.status, 400);
    });

    test('only logged-in users can read their bubbles', async () => {
        const res = await api(env.baseUrl, '/api/tickets/my/awaiting', { method: 'GET' });
        assert.equal(res.status, 401);
    });

    test('/my/awaiting is not swallowed by /:ticketId', async () => {
        const res = await api(env.baseUrl, '/api/tickets/my/awaiting', { method: 'GET', token: customer.token });
        assert.equal(res.status, 200);
        assert.ok(Array.isArray(res.body.tickets));
    });
});

describe('Customer dot: opening the chat settles it, the next support reply raises it again', () => {
    const ORDER_SEEN_1 = '60d5ec49f1b2c8b1f8e4e1c1';
    const ORDER_SEEN_2 = '60d5ec49f1b2c8b1f8e4e1c2';
    const ORDER_SEEN_V = '60d5ec49f1b2c8b1f8e4e1c3';
    const seen = (ticketId, user) => api(env.baseUrl, `/api/tickets/${ticketId}/seen`, { method: 'POST', token: user.token });
    let c1, c2, v1;

    before(async () => {
        const mongoose = (await import('mongoose')).default;
        const conn = await mongoose.createConnection(env.mongoUri).asPromise();
        const oid = (v) => new mongoose.Types.ObjectId(v);
        await conn.collection('orders').insertMany([
            { _id: oid(ORDER_SEEN_1), orderId: 'T-SEEN-1', customer: oid(customer.id), vendor: oid(vendor.id), status: 'PROCESSING' },
            { _id: oid(ORDER_SEEN_2), orderId: 'T-SEEN-2', customer: oid(customer.id), vendor: oid(vendor.id), status: 'PROCESSING' },
            { _id: oid(ORDER_SEEN_V), orderId: 'T-SEEN-V', customer: oid(customer.id), vendor: oid(vendor.id), status: 'PROCESSING' },
        ]);
        await conn.close();
        c1 = (await open(customer, ORDER_SEEN_1)).body;
        c2 = (await open(customer, ORDER_SEEN_2)).body;
        v1 = (await open(vendor, ORDER_SEEN_V)).body;
        assert.ok(c1._id && c2._id && v1._id);
    });

    test('before support answers there is no dot to settle', async () => {
        const res = await seen(c1._id, customer);
        assert.equal(res.status, 200);
        assert.equal((await awaiting(customer)).tickets.some(t => String(t.ticketId) === c1._id), false);
    });

    test('a support reply raises the dot; opening the chat (seen) settles it, only for that order', async () => {
        await reply(c1._id, admin.token, 'we are checking');
        await reply(c2._id, admin.token, 'this one too');
        let b = await awaiting(customer);
        assert.ok(b.tickets.some(t => String(t.ticketId) === c1._id));
        assert.ok(b.tickets.some(t => String(t.ticketId) === c2._id));

        const res = await seen(c1._id, customer);
        assert.equal(res.status, 200, JSON.stringify(res.body));
        b = await awaiting(customer);
        assert.equal(b.tickets.some(t => String(t.ticketId) === c1._id), false, 'settled');
        assert.ok(b.tickets.some(t => String(t.ticketId) === c2._id), 'the other order is still new');
    });

    test('merely listing tickets or asking for the bubbles does not settle it: only opening the chat does', async () => {
        const before = (await awaiting(customer)).tickets.length;
        await api(env.baseUrl, `/api/tickets/customer/${customer.id}`, { method: 'GET', token: customer.token });
        assert.equal((await awaiting(customer)).tickets.length, before);
    });

    test('the next support reply raises it again', async () => {
        await reply(c1._id, admin.token, 'update: we need a photo');
        assert.ok((await awaiting(customer)).tickets.some(t => String(t.ticketId) === c1._id));
        await seen(c1._id, customer);
        assert.equal((await awaiting(customer)).tickets.some(t => String(t.ticketId) === c1._id), false);
    });

    test('so does a status change from support', async () => {
        assert.equal((await setStatus(c1._id, 'Resolved')).status, 200);
        // resolved owes nothing, so no dot at all
        assert.equal((await awaiting(customer)).tickets.some(t => String(t.ticketId) === c1._id), false);
        assert.equal((await setStatus(c2._id, 'In Progress')).status, 200);
        assert.ok((await awaiting(customer)).tickets.some(t => String(t.ticketId) === c2._id));
        await seen(c2._id, customer);
        assert.equal((await awaiting(customer)).tickets.some(t => String(t.ticketId) === c2._id), false);
        assert.equal((await setStatus(c2._id, 'Open')).status, 200);
        assert.ok((await awaiting(customer)).tickets.some(t => String(t.ticketId) === c2._id), 'new status change, new dot');
    });

    test('the customer replying still clears it, and the dot comes back after the next support reply', async () => {
        await reply(c2._id, customer.token, 'here is the photo');
        assert.equal((await awaiting(customer)).tickets.some(t => String(t.ticketId) === c2._id), false);
        await reply(c2._id, admin.token, 'thanks, got it');
        assert.ok((await awaiting(customer)).tickets.some(t => String(t.ticketId) === c2._id));
    });

    test('only the customer who raised the ticket can settle it', async () => {
        const other = await seen(c2._id, otherCustomer);
        assert.ok([403, 404].includes(other.status), String(other.status));
        assert.ok((await awaiting(customer)).tickets.some(t => String(t.ticketId) === c2._id));
        const byAdmin = await api(env.baseUrl, `/api/tickets/${c2._id}/seen`, { method: 'POST', token: admin.token });
        assert.equal(byAdmin.status, 200);
        assert.equal(byAdmin.body.settled, false, 'an admin looking does nothing');
        assert.ok((await awaiting(customer)).tickets.some(t => String(t.ticketId) === c2._id));
        assert.equal((await api(env.baseUrl, `/api/tickets/${c2._id}/seen`, { method: 'POST' })).status, 401);
    });

    test('vendors are the same: reading the conversation settles the bubble, the next support reply raises it again', async () => {
        await reply(v1._id, admin.token, 'vendor: please confirm');
        assert.ok((await awaiting(vendor)).tickets.some(t => String(t.ticketId) === v1._id));
        const res = await seen(v1._id, vendor);
        assert.equal(res.status, 200);
        assert.equal(res.body.settled, true);
        assert.equal((await awaiting(vendor)).tickets.some(t => String(t.ticketId) === v1._id), false, 'read, so the bubble is gone');
        // merely listing does not settle anything that is new
        await reply(v1._id, admin.token, 'vendor: one more thing');
        assert.ok((await awaiting(vendor)).tickets.some(t => String(t.ticketId) === v1._id), 'a new reply raises it again');
        assert.equal((await setStatus(v1._id, 'In Progress')).status, 200);
        assert.ok((await awaiting(vendor)).tickets.some(t => String(t.ticketId) === v1._id), 'and so does a status change');
        await seen(v1._id, vendor);
        assert.equal((await awaiting(vendor)).tickets.some(t => String(t.ticketId) === v1._id), false);
    });

    test('someone who did not raise the ticket cannot settle the vendor bubble', async () => {
        await reply(v1._id, admin.token, 'vendor: ping');
        const other = await seen(v1._id, customer);
        assert.ok(other.status === 403 || other.body.settled === false, 'not the requester: nothing settles');
        assert.ok((await awaiting(vendor)).tickets.some(t => String(t.ticketId) === v1._id));
        await seen(v1._id, vendor);
    });

    test('settling never changes what the admin sees waiting', async () => {
        const countBefore = (await adminCounts()).supportTickets;
        await seen(c2._id, customer);
        assert.equal((await adminCounts()).supportTickets, countBefore);
    });
});

describe('Admin sidebar: one number per Help Desk tab (Customer / Vendor / Supplier issues)', () => {
    const by = async () => { const c = await adminCounts(); return { cust: c.supportCustomerTickets, vend: c.supportVendorTickets, supp: c.supportSupplierTickets, all: c.supportTickets }; };
    let customerTicket, vendorTicket;

    test('a customer request raises only the Customer count, a vendor request only the Vendor count', async () => {
        const base = await by();
        customerTicket = (await open(customer, null, { subject: 'Cust help' })).body._id;
        let now = await by();
        assert.deepEqual([now.cust, now.vend, now.supp, now.all], [base.cust + 1, base.vend, base.supp, base.all + 1]);

        vendorTicket = (await open(vendor, null, { subject: 'Vendor help' })).body._id;
        now = await by();
        assert.deepEqual([now.cust, now.vend, now.supp, now.all], [base.cust + 1, base.vend + 1, base.supp, base.all + 2]);
    });

    test('the three tab counts always add up to the Support Tickets total', async () => {
        const n = await by();
        assert.equal(n.cust + n.vend + n.supp, n.all);
    });

    test('an admin reply counts only that tab down', async () => {
        const base = await by();
        assert.equal((await reply(vendorTicket, admin.token, 'On it')).status, 200);
        const now = await by();
        assert.deepEqual([now.cust, now.vend, now.all], [base.cust, base.vend - 1, base.all - 1]);
    });

    test('the requester writing back brings the number back on that tab; resolving removes it', async () => {
        const base = await by();
        await reply(vendorTicket, vendor.token, 'Still stuck');
        assert.equal((await by()).vend, base.vend + 1);
        await setStatus(vendorTicket, 'Resolved');
        assert.equal((await by()).vend, base.vend);
        await setStatus(customerTicket, 'Resolved');
        assert.equal((await by()).cust, base.cust - 1);
    });

    test('order disputes are not in any of the three tab counts', async () => {
        const base = await by();
        await open(customer, null, { category: 'Damaged Items', subject: 'Broken' });
        assert.deepEqual(await by(), base);
    });
});
