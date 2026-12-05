/**
 * Client request: a person may change only the HEADING of a support request they raised. The conversation is
 * already sent, so the description and category are not editable. The admin panel must show the new heading at once.
 */
import { test, describe, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import mongoose from 'mongoose';
import Ticket from '../../src/models/Ticket.js';
import { startTestEnvironment, api } from '../helpers/testEnvironment.js';
import { createUser, tokenFor } from '../helpers/factories.js';

const requireClient = createRequire(new URL('../../../frontend/package.json', import.meta.url));
const { io: connect } = requireClient('socket.io-client');

let env, admin, customer, other, vendor;
const clients = [];
const call = (path, user, method = 'GET', body) => api(env.baseUrl, path, { token: user.token, method, body });
const raise = async (user, extra = {}) => (await call('/api/tickets/create', user, 'POST', { customer: user.id, subject: 'Original heading', category: 'Technical Issue', description: 'My first message', ...extra })).body;
const edit = (ticket, user, body) => call(`/api/tickets/${ticket._id}`, user, 'PUT', body);
const stored = (id) => Ticket.findById(id).lean();
const watch = async (user, room) => {
    const c = connect(env.baseUrl, { auth: { token: user.token }, transports: ['websocket'], reconnection: false, forceNew: true });
    clients.push(c);
    await new Promise((resolve, reject) => { c.once('connect', resolve); c.once('connect_error', reject); });
    const ack = await c.timeout(3000).emitWithAck('join_room', room);
    assert.equal(ack.ok, true, `could not join ${room}`);
    return c;
};
const nextEvent = (c, event) => new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`no ${event} within 3s`)), 3000);
    c.once(event, (data) => { clearTimeout(timer); resolve(data); });
});

before(async () => {
    env = await startTestEnvironment({ env: { SHIPROCKET_ENABLED: 'false', WHATSAPP_ENABLED: 'false' } });
    await mongoose.connect(env.mongoUri);
    admin = { token: tokenFor('Admin') };
    customer = await createUser(api, env.baseUrl, '9990000301', 'Customer');
    other = await createUser(api, env.baseUrl, '9990000302', 'Customer');
    vendor = await createUser(api, env.baseUrl, '9990000303', 'Vendor');
}, { timeout: 90000 });
after(async () => { clients.forEach((c) => c.disconnect()); await mongoose.disconnect(); if (env) await env.stop(); });

describe('only the heading can be changed', () => {
    test('the heading changes, and the first message, description and category stay exactly as they were', async () => {
        const t = await raise(customer);
        const res = await edit(t, customer, { subject: 'A clearer heading' });
        assert.equal(res.status, 200, JSON.stringify(res.body));
        assert.equal(res.body.subject, 'A clearer heading');
        const after = await stored(t._id);
        assert.equal(after.subject, 'A clearer heading');
        assert.equal(after.description, 'My first message');
        assert.equal(after.category, 'Technical Issue');
        assert.equal(after.messages.length, 1);
        assert.equal(after.messages[0].message, 'My first message');
    });

    test('description and category sent along are ignored', async () => {
        const t = await raise(customer);
        const res = await edit(t, customer, { subject: 'Heading only', description: 'REWRITTEN', category: 'Payment Issue' });
        assert.equal(res.status, 200, JSON.stringify(res.body));
        const after = await stored(t._id);
        assert.equal(after.subject, 'Heading only');
        assert.equal(after.description, 'My first message');
        assert.equal(after.category, 'Technical Issue');
    });

    test('extra spaces are tidied, and an empty or missing heading is refused', async () => {
        const t = await raise(customer);
        assert.equal((await edit(t, customer, { subject: '   Spaced    out   ' })).body.subject, 'Spaced out');
        for (const body of [{ subject: '   ' }, { subject: '' }, {}, { description: 'only this' }, { subject: 123 }, { subject: { $ne: 1 } }]) {
            const res = await edit(t, customer, body);
            assert.equal(res.status, 400, JSON.stringify(body));
        }
        assert.equal((await stored(t._id)).subject, 'Spaced out');
    });

    test('a heading over 150 characters is refused', async () => {
        const t = await raise(customer);
        assert.equal((await edit(t, customer, { subject: 'x'.repeat(151) })).status, 400);
        assert.equal((await edit(t, customer, { subject: 'x'.repeat(150) })).status, 200);
    });

    test('a vendor can change the heading of their own request too', async () => {
        const t = await raise(vendor, { subject: 'Vendor heading' });
        const res = await edit(t, vendor, { subject: 'Vendor heading v2' });
        assert.equal(res.status, 200, JSON.stringify(res.body));
        assert.equal((await stored(t._id)).subject, 'Vendor heading v2');
    });

    test('the conversation is not touched: replies and the "waiting on you" state are unchanged', async () => {
        const t = await raise(customer);
        await call(`/api/tickets/${t._id}/messages`, admin, 'POST', { message: 'Admin reply' });
        const before = await stored(t._id);
        await edit(t, customer, { subject: 'Renamed after reply' });
        const after = await stored(t._id);
        assert.equal(after.messages.length, before.messages.length);
        assert.equal(after.awaiting, before.awaiting);
        assert.equal(after.status, before.status);
    });
});

describe('who can change it', () => {
    test('another customer cannot', async () => {
        const t = await raise(customer);
        assert.equal((await edit(t, other, { subject: 'Hijacked' })).status, 403);
        assert.equal((await stored(t._id)).subject, 'Original heading');
    });

    test('an admin cannot rename a customer\'s request (admins use replies and status)', async () => {
        const t = await raise(customer);
        assert.equal((await edit(t, admin, { subject: 'Admin rename' })).status, 403);
        assert.equal((await stored(t._id)).subject, 'Original heading');
    });

    test('anonymous callers get 401', async () => {
        const t = await raise(customer);
        assert.equal((await call(`/api/tickets/${t._id}`, { token: undefined }, 'PUT', { subject: 'x' })).status, 401);
    });

    test('a resolved or closed request can no longer be renamed', async () => {
        for (const status of ['Resolved', 'Closed']) {
            const t = await raise(customer, { subject: `Finished ${status}` });
            await call(`/api/tickets/admin/${t._id}/status`, admin, 'PATCH', { status });
            const res = await edit(t, customer, { subject: 'Too late' });
            assert.equal(res.status, 400, status);
            assert.equal((await stored(t._id)).subject, `Finished ${status}`);
        }
    });

    test('an unknown ticket is a 404 and a malformed id is rejected', async () => {
        assert.equal((await call(`/api/tickets/${new mongoose.Types.ObjectId()}`, customer, 'PUT', { subject: 'x' })).status, 404);
        assert.ok([400, 404].includes((await call('/api/tickets/not-an-id', customer, 'PUT', { subject: 'x' })).status));
    });
});

describe('the admin panel sees the new heading immediately', () => {
    test('admins get a ticket_updated event with the new heading (no refresh needed)', async () => {
        const t = await raise(customer);
        const adminUser = await createUser(api, env.baseUrl, '9990000399', 'Admin').catch(() => null);
        const watcher = await watch(adminUser?.token ? adminUser : admin, 'admins_pool');
        const got = nextEvent(watcher, 'ticket_updated');
        assert.equal((await edit(t, customer, { subject: 'Live heading' })).status, 200);
        const data = await got;
        assert.equal(data.ticketId, String(t._id));
        assert.equal(data.subject, 'Live heading');
    });

    test('an admin who has the chat open (the ticket room) gets it too', async () => {
        const t = await raise(customer);
        const watcher = await watch(admin, `ticket_${t._id}`);
        const got = nextEvent(watcher, 'ticket_updated');
        await edit(t, customer, { subject: 'Heading in the open chat' });
        assert.equal((await got).subject, 'Heading in the open chat');
    });

    test('the admin ticket list returns the new heading', async () => {
        const t = await raise(customer);
        await edit(t, customer, { subject: 'Shown in the list' });
        const list = await call('/api/tickets/admin/all', admin);
        const rows = Array.isArray(list.body) ? list.body : list.body.tickets || list.body.data || [];
        assert.equal(rows.find((r) => String(r._id) === String(t._id)).subject, 'Shown in the list');
    });

    test('other customers do not receive the event', async () => {
        const t = await raise(customer);
        const stranger = await watch(other, `user_${other.id}`);
        let got = 0;
        stranger.on('ticket_updated', () => { got += 1; });
        await edit(t, customer, { subject: 'Private rename' });
        await new Promise((r) => setTimeout(r, 300));
        assert.equal(got, 0);
    });
});
