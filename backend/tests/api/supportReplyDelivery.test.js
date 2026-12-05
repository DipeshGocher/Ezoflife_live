/**
 * Client bug: vendors and customers could not find support replies.
 *
 * A request raised from Help & FAQ has no order. When admin replied, the person got a bubble / pop-up that led
 * nowhere. These tests cover the delivery side: the reply is stored where the app can find it, the pop-up carries
 * the ticket so a tap can open it, and the "waiting on you" list tells order tickets and Help & FAQ tickets apart.
 */
import { test, describe, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import mongoose from 'mongoose';
import Notification from '../../src/models/Notification.js';
import { startTestEnvironment, api } from '../helpers/testEnvironment.js';
import { createUser, tokenFor } from '../helpers/factories.js';

const requireClient = createRequire(new URL('../../../frontend/package.json', import.meta.url));
const { io: connect } = requireClient('socket.io-client');

let env, admin, customer, otherCustomer, vendor;
const ORDER_ID = '60d5ec49f1b2c8b1f8e4e1c1';
const clients = [];
const call = (path, user, method = 'GET', body) => api(env.baseUrl, path, { token: user.token, method, body });
const awaiting = async (user) => (await call('/api/tickets/my/awaiting', user)).body;
const raise = (user, extra = {}) => call('/api/tickets/create', user, 'POST', { customer: user.id, subject: 'Technical issue', category: 'Technical Issue', description: 'The app is stuck', ...extra });
const adminReply = (ticketId, message = 'We have fixed it') => call(`/api/tickets/${ticketId}/messages`, admin, 'POST', { message });
const listen = async (user) => {
    const client = connect(env.baseUrl, { auth: { token: user.token }, transports: ['websocket'], reconnection: false, forceNew: true });
    clients.push(client);
    await new Promise((resolve, reject) => { client.once('connect', resolve); client.once('connect_error', reject); });
    const ack = await client.timeout(3000).emitWithAck('join_room', `user_${user.id}`);
    assert.equal(ack.ok, true);
    return client;
};
const nextEvent = (client, event) => new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`no ${event} within 3s`)), 3000);
    client.once(event, (data) => { clearTimeout(timer); resolve(data); });
});

before(async () => {
    env = await startTestEnvironment({ env: { SHIPROCKET_ENABLED: 'false', WHATSAPP_ENABLED: 'false' } });
    admin = { token: tokenFor('Admin') };
    customer = await createUser(api, env.baseUrl, '9990000201', 'Customer');
    otherCustomer = await createUser(api, env.baseUrl, '9990000202', 'Customer');
    vendor = await createUser(api, env.baseUrl, '9990000203', 'Vendor');
    const conn = await mongoose.createConnection(env.mongoUri).asPromise();
    await conn.collection('orders').insertOne({ _id: new mongoose.Types.ObjectId(ORDER_ID), orderId: 'T-DELIVERY-1', customer: new mongoose.Types.ObjectId(customer.id), vendor: new mongoose.Types.ObjectId(vendor.id), status: 'PROCESSING' });
    await conn.close();
    await mongoose.connect(env.mongoUri);
}, { timeout: 90000 });
after(async () => { clients.forEach((c) => c.disconnect()); await mongoose.disconnect(); if (env) await env.stop(); });

describe('a reply to a Help & FAQ request (no order) can be found', () => {
    for (const [label, getUser] of [['customer', () => customer], ['vendor', () => vendor]]) {
        test(`${label}: the pop-up carries the ticket, so tapping it can open the reply`, async () => {
            const user = getUser();
            const made = await raise(user);
            assert.equal(made.status, 201, JSON.stringify(made.body));
            const client = await listen(user);
            const pushed = nextEvent(client, 'push_notification');
            assert.equal((await adminReply(made.body._id)).status, 200);
            const data = await pushed;
            assert.equal(data.kind, 'support');
            assert.equal(data.ticketId, String(made.body._id));
            assert.equal(data.orderId, null);
            assert.match(data.body, /We have fixed it/);
        });

        test(`${label}: it appears in "waiting on you" WITHOUT an order, so the app files it under Help & FAQ`, async () => {
            const user = getUser();
            const list = (await awaiting(user)).tickets;
            const helpTickets = list.filter((t) => t.orderId === null);
            assert.ok(helpTickets.length >= 1, JSON.stringify(list));
            assert.ok(helpTickets.every((t) => t.ticketId && t.subject));
        });

        test(`${label}: the reply is stored as a notification that points at the ticket`, async () => {
            const user = getUser();
            const note = await Notification.findOne({ recipient: user.id, type: 'support_reply' }).sort({ createdAt: -1 }).lean();
            assert.ok(note, 'a notification was stored');
            assert.ok(note.payload.ticketId);
            assert.equal(note.payload.orderId, null);
            const viaApi = await call(`/api/notifications?userId=${user.id}&role=${label === 'vendor' ? 'vendor' : 'user'}`, user);
            assert.equal(viaApi.status, 200);
            assert.ok(viaApi.body.some((n) => n.type === 'support_reply' && n.payload?.ticketId === note.payload.ticketId));
        });

        test(`${label}: they can open the conversation and read the admin's reply`, async () => {
            const user = getUser();
            const listed = await call(`/api/tickets/customer/${user.id}`, user);
            assert.equal(listed.status, 200, JSON.stringify(listed.body));
            const row = listed.body.find((t) => !t.order);
            assert.ok(row, 'My Support Requests lists the Help & FAQ ticket');
            const detail = await call(`/api/tickets/${row._id}`, user);
            assert.equal(detail.status, 200, JSON.stringify(detail.body));
            const roles = detail.body.messages.map((m) => m.senderRole);
            assert.deepEqual(roles, ['Customer', 'Admin'].map((r) => (r === 'Customer' && label === 'vendor' ? 'Vendor' : r)));
            assert.equal(detail.body.messages.at(-1).message, 'We have fixed it');
        });
    }

    test('nobody else can open or list that ticket', async () => {
        const made = await raise(customer, { subject: 'Private help' });
        await adminReply(made.body._id);
        assert.equal((await call(`/api/tickets/${made.body._id}`, otherCustomer)).status, 403);
        assert.equal((await call(`/api/tickets/customer/${customer.id}`, otherCustomer)).status, 403);
        assert.deepEqual((await awaiting(otherCustomer)).tickets, []);
    });
});

describe('order tickets and Help & FAQ tickets are told apart', () => {
    test('a ticket about an order carries the orderId, in "waiting on you" and in the pop-up', async () => {
        const made = await call('/api/tickets', customer, 'POST', { order: ORDER_ID, subject: 'Order help', category: 'Others', message: 'Where is my order' });
        assert.equal(made.status, 201, JSON.stringify(made.body));
        const client = await listen(customer);
        const pushed = nextEvent(client, 'push_notification');
        await adminReply(made.body._id, 'On its way');
        const data = await pushed;
        assert.equal(data.orderId, ORDER_ID);
        assert.equal(data.ticketId, String(made.body._id));
        const mine = (await awaiting(customer)).tickets.find((t) => t.ticketId === String(made.body._id));
        assert.equal(mine.orderId, ORDER_ID);
    });

    test('a status change alone also tells the person, with the ticket attached', async () => {
        const made = await raise(customer, { subject: 'Status only' });
        const client = await listen(customer);
        const pushed = nextEvent(client, 'push_notification');
        const res = await call(`/api/tickets/admin/${made.body._id}/status`, admin, 'PATCH', { status: 'In Progress' });
        assert.equal(res.status, 200, JSON.stringify(res.body));
        const data = await pushed;
        assert.equal(data.ticketId, String(made.body._id));
        assert.equal(data.kind, 'support');
    });

    test('only the owner receives the pop-up, another customer gets nothing', async () => {
        const made = await raise(customer, { subject: 'For me only' });
        const other = await listen(otherCustomer);
        let got = 0;
        other.on('push_notification', () => { got += 1; });
        await adminReply(made.body._id);
        await new Promise((r) => setTimeout(r, 300));
        assert.equal(got, 0);
    });
});

describe('the "waiting on you" list settles properly', () => {
    test('a customer opening the conversation settles it (markSeen); replying settles it for a vendor', async () => {
        const made = await raise(customer, { subject: 'Seen test' });
        await adminReply(made.body._id);
        assert.ok((await awaiting(customer)).tickets.some((t) => t.ticketId === String(made.body._id)));
        assert.equal((await call(`/api/tickets/${made.body._id}/seen`, customer, 'POST')).status, 200);
        assert.ok(!(await awaiting(customer)).tickets.some((t) => t.ticketId === String(made.body._id)));

        const vm = await raise(vendor, { subject: 'Vendor reply test' });
        await adminReply(vm.body._id);
        assert.ok((await awaiting(vendor)).tickets.some((t) => t.ticketId === String(vm.body._id)));
        assert.equal((await call(`/api/tickets/${vm.body._id}/messages`, vendor, 'POST', { message: 'Thanks' })).status, 200);
        assert.ok(!(await awaiting(vendor)).tickets.some((t) => t.ticketId === String(vm.body._id)));
    });

    test('a resolved ticket no longer waits on anyone', async () => {
        const made = await raise(customer, { subject: 'Resolve me' });
        await adminReply(made.body._id);
        await call(`/api/tickets/admin/${made.body._id}/status`, admin, 'PATCH', { status: 'Resolved' });
        assert.ok(!(await awaiting(customer)).tickets.some((t) => t.ticketId === String(made.body._id)));
    });
});
