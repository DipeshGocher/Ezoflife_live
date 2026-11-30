/**
 * Tickets created before the notification bubbles existed (no `awaiting`, sometimes no `userType`).
 * A reply support had already sent must raise the bubble for the vendor / customer, so the people who already
 * have chats in their data see the feature working.
 */
import { test, describe, before, after } from 'node:test';
import assert from 'node:assert/strict';
import mongoose from 'mongoose';
import { startTestEnvironment, api } from '../helpers/testEnvironment.js';
import { createUser, tokenFor } from '../helpers/factories.js';

let env, admin, vendor, customer, supplier, backfillTicketMarkers;
const oid = () => new mongoose.Types.ObjectId();
const orderIds = { a: oid(), b: oid(), c: oid(), d: oid(), e: oid() };

/** A ticket exactly as the old code stored it: no `awaiting` key, and (optionally) no `userType`. */
const legacy = async (fields) => {
    const _id = oid();
    await mongoose.connection.collection('tickets').insertOne({
        _id, subject: 'Old ticket', category: 'Others', description: 'help', status: 'Open', priority: 'Medium', createdAt: new Date(), updatedAt: new Date(), lastMessageAt: new Date(), ...fields,
    });
    return _id;
};
const msg = (role, text = 'hi') => ({ _id: oid(), sender: oid(), senderRole: role, message: text, createdAt: new Date() });
const stored = async (id) => mongoose.connection.collection('tickets').findOne({ _id: id });
const bubbles = async (user) => (await api(env.baseUrl, '/api/tickets/my/awaiting', { method: 'GET', token: user.token })).body;

before(async () => {
    env = await startTestEnvironment();
    admin = { token: tokenFor('Admin') };
    vendor = await createUser(api, env.baseUrl, '9990000441', 'Vendor');
    customer = await createUser(api, env.baseUrl, '9990000442', 'Customer');
    supplier = await createUser(api, env.baseUrl, '9990000443', 'Supplier');
    await mongoose.connect(env.mongoUri);
    ({ backfillTicketMarkers } = await import('../../src/services/ticketBackfill.js'));
}, { timeout: 90000 });
after(async () => { await mongoose.disconnect().catch(() => {}); if (env) await env.stop(); });

describe('old tickets get their bubble state worked out', () => {
    test('before the backfill, an old reply from support raises no bubble (the reported problem)', async () => {
        await legacy({ customer: new mongoose.Types.ObjectId(vendor.id), vendor: new mongoose.Types.ObjectId(vendor.id), userType: 'Vendor', order: orderIds.a, messages: [msg('Vendor', 'problem'), msg('Admin', 'please send a photo')] });
        assert.equal((await bubbles(vendor)).total, 0);
    });

    test('after it, a ticket support answered last raises the bubble on that exact order', async () => {
        const result = await backfillTicketMarkers();
        assert.ok(result.awaitingFilled >= 1);
        const b = await bubbles(vendor);
        assert.equal(b.total, 1);
        assert.equal(String(b.tickets[0].orderId), String(orderIds.a));
    });

    test('a ticket where the requester wrote last waits on admin: no bubble for them', async () => {
        const id = await legacy({ customer: new mongoose.Types.ObjectId(vendor.id), vendor: new mongoose.Types.ObjectId(vendor.id), userType: 'Vendor', order: orderIds.b, messages: [msg('Admin', 'hello'), msg('Vendor', 'thanks, but still broken')] });
        await backfillTicketMarkers();
        assert.equal((await stored(id)).awaiting, 'Admin');
        assert.equal((await bubbles(vendor)).total, 1, 'still only the first one');
    });

    test('resolved and closed tickets owe nothing, even if admin spoke last', async () => {
        const resolved = await legacy({ customer: new mongoose.Types.ObjectId(vendor.id), vendor: new mongoose.Types.ObjectId(vendor.id), userType: 'Vendor', order: orderIds.c, status: 'Resolved', messages: [msg('Vendor'), msg('Admin', 'fixed')] });
        const closed = await legacy({ customer: new mongoose.Types.ObjectId(vendor.id), vendor: new mongoose.Types.ObjectId(vendor.id), userType: 'Vendor', order: oid(), status: 'Closed', messages: [msg('Admin', 'closing')] });
        await backfillTicketMarkers();
        assert.equal((await stored(resolved)).awaiting, 'None');
        assert.equal((await stored(closed)).awaiting, 'None');
        assert.equal((await bubbles(vendor)).total, 1);
    });

    test('a ticket with no messages at all waits on admin', async () => {
        const id = await legacy({ customer: new mongoose.Types.ObjectId(customer.id), userType: 'Customer', messages: [] });
        await backfillTicketMarkers();
        assert.equal((await stored(id)).awaiting, 'Admin');
    });

    test('tickets that did not record who raised them are sorted into vendor / supplier / customer', async () => {
        const v = await legacy({ customer: new mongoose.Types.ObjectId(vendor.id), vendor: new mongoose.Types.ObjectId(vendor.id), order: oid(), messages: [msg('Admin', 'we replied')] });
        const s = await legacy({ customer: new mongoose.Types.ObjectId(supplier.id), supplier: new mongoose.Types.ObjectId(supplier.id), order: oid(), messages: [msg('Admin', 'we replied')] });
        const c = await legacy({ customer: new mongoose.Types.ObjectId(customer.id), order: orderIds.d, messages: [msg('Admin', 'we replied')] });
        assert.equal((await stored(v)).userType, undefined);
        await backfillTicketMarkers();
        assert.equal((await stored(v)).userType, 'Vendor');
        assert.equal((await stored(s)).userType, 'Supplier');
        assert.equal((await stored(c)).userType, 'Customer');
        // ...so each of them now sees their own bubble, and nobody else's
        assert.equal((await bubbles(supplier)).total, 1);
        const mine = await bubbles(customer);
        assert.equal(mine.total, 1);
        assert.equal(String(mine.tickets[0].orderId), String(orderIds.d));
        assert.equal((await bubbles(vendor)).total, 2, 'the first one plus the one that had no userType');
    });

    test('it is safe to run again: nothing changes, and markers the app already set are never overwritten', async () => {
        const id = await legacy({ customer: new mongoose.Types.ObjectId(customer.id), userType: 'Customer', order: orderIds.e, awaiting: 'Requester', messages: [msg('Customer', 'customer wrote last')] });
        const before = await backfillTicketMarkers();
        const again = await backfillTicketMarkers();
        assert.equal(again.awaitingFilled, 0);
        assert.equal(again.userTypeFixed, 0);
        assert.ok(before.awaitingFilled === 0, 'the one with a marker was skipped');
        assert.equal((await stored(id)).awaiting, 'Requester', 'untouched, even though the last message is the customer\'s');
    });

    test('the bubble then behaves like any other: the vendor replying clears it, as does resolving', async () => {
        const open = (await bubbles(vendor)).tickets.find((t) => String(t.orderId) === String(orderIds.a));
        assert.ok(open);
        const reply = await api(env.baseUrl, `/api/tickets/${open.ticketId}/messages`, { method: 'POST', token: vendor.token, body: { message: 'photo sent' } });
        assert.equal(reply.status, 200, JSON.stringify(reply.body));
        assert.equal((await bubbles(vendor)).tickets.some((t) => String(t.orderId) === String(orderIds.a)), false);
        const adminCount = (await api(env.baseUrl, '/api/admin/sidebar-counts', { method: 'GET', token: admin.token })).body.supportTickets;
        assert.ok(adminCount >= 1, 'and the admin sees it waiting again');
    });
});
