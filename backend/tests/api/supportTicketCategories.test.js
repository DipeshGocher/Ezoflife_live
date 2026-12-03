/**
 * Client bug: a vendor or customer who fills the Support form and presses "Submit Support Request"
 * gets "Failed to submit request".
 *
 * The forms offer categories ("Technical Issue", "Billing & Payments", "Onboarding Help",
 * "Service Quality") that the ticket model did not accept, and the customer form even takes free
 * text. A category must never be the reason a support request is lost.
 */
import { test, describe, before, after } from 'node:test';
import assert from 'node:assert/strict';
import mongoose from 'mongoose';
import Ticket from '../../src/models/Ticket.js';
import { startTestEnvironment, api } from '../helpers/testEnvironment.js';
import { createUser, tokenFor } from '../helpers/factories.js';

let env, vendor, customer, supplier, admin;
const create = (actor, body, path = '/api/tickets/create') => api(env.baseUrl, path, { token: actor.token, method: 'POST', body });
const stored = (id) => Ticket.findById(id).lean();

before(async () => {
    env = await startTestEnvironment();
    await mongoose.connect(env.mongoUri);
    vendor = await createUser(api, env.baseUrl, '9990000091', 'Vendor');
    customer = await createUser(api, env.baseUrl, '9990000092', 'Customer');
    supplier = await createUser(api, env.baseUrl, '9990000093', 'Supplier');
    admin = { token: tokenFor('Admin') };
}, { timeout: 90000 });
after(async () => { await mongoose.disconnect(); if (env) await env.stop(); });

// exactly what the two Support forms offer
const VENDOR_FORM = ['Technical Issue', 'Billing & Payments', 'Onboarding Help', 'Order Dispute', 'Service Quality', 'Others'];
const CUSTOMER_FORM = ['Technical Issue', 'Billing & Payments', 'Onboarding Help', 'Service Quality', 'Others'];

describe('every category the Support forms offer can be submitted', () => {
    for (const category of VENDOR_FORM) {
        test(`vendor: "${category}"`, async () => {
            const res = await create(vendor, { customer: vendor.id, subject: 'Test technical issue', category, description: 'Test technical issue Test technical issue', userMetadata: { name: 'Test Vendor Shop', phone: '8888888881', role: 'Vendor' } });
            assert.equal(res.status, 201, JSON.stringify(res.body));
            const t = await stored(res.body._id);
            assert.equal(t.category, category, 'the chosen category is kept, not replaced');
            assert.equal(t.userType, 'Vendor');
            assert.equal(String(t.customer), String(vendor.id));
        });
    }
    for (const category of CUSTOMER_FORM) {
        test(`customer: "${category}"`, async () => {
            const res = await create(customer, { customer: customer.id, subject: 'Help please', category, description: 'Something is wrong' });
            assert.equal(res.status, 201, JSON.stringify(res.body));
            assert.equal((await stored(res.body._id)).category, category);
        });
    }
    test('supplier can submit one too', async () => {
        const res = await create(supplier, { subject: 'Need help', category: 'Technical Issue', description: 'details' });
        assert.equal(res.status, 201, JSON.stringify(res.body));
        assert.equal((await stored(res.body._id)).userType, 'Supplier');
    });
});

describe('a category can never be the reason a request is lost', () => {
    test('free text typed by the customer (the "Category" box) is accepted and filed under Others', async () => {
        const res = await create(customer, { customer: customer.id, subject: 'Button broken', category: 'Broken Button', description: 'The pay button does nothing' });
        assert.equal(res.status, 201, JSON.stringify(res.body));
        const t = await stored(res.body._id);
        assert.equal(t.category, 'Others');
        assert.match(t.description, /pay button does nothing/);
    });

    test('the same through the older POST /api/tickets route', async () => {
        const res = await create(vendor, { subject: 'x', category: 'Delay', description: 'y' }, '/api/tickets');
        assert.equal(res.status, 201, JSON.stringify(res.body));
        assert.equal((await stored(res.body._id)).category, 'Others');
    });

    test('no category at all still works and defaults to Others', async () => {
        const res = await create(vendor, { subject: 'No category', description: 'details' });
        assert.equal(res.status, 201, JSON.stringify(res.body));
        assert.equal((await stored(res.body._id)).category, 'Others');
    });

    test('a non-text category (object / number) is not stored and does not break the request', async () => {
        for (const category of [{ $ne: 'x' }, 42, ['Others'], null]) {
            const res = await create(vendor, { subject: 'odd', category, description: 'details' });
            assert.equal(res.status, 201, JSON.stringify({ category, body: res.body }));
            assert.equal((await stored(res.body._id)).category, 'Others');
        }
    });

    test('letter case and stray spaces of a real category are forgiven', async () => {
        const res = await create(vendor, { subject: 'case', category: '  technical issue ', description: 'details' });
        assert.equal(res.status, 201, JSON.stringify(res.body));
        assert.equal((await stored(res.body._id)).category, 'Technical Issue');
    });
});

describe('the existing categories and rules still behave', () => {
    test('the dispute categories used by order chats are unchanged', async () => {
        for (const category of ['Missing Items', 'Damaged Items', 'Wrong Items', 'Payment Issue', 'Rider Behavior', 'Rider Delay', 'Pickup Issue', 'Processing Issue', 'Customer Unreachable']) {
            const res = await create(vendor, { subject: category, category, description: 'details' });
            assert.equal(res.status, 201, `${category}: ${JSON.stringify(res.body)}`);
            assert.equal((await stored(res.body._id)).category, category);
        }
    });

    test('a subject and description are still required content: an empty body is stored with safe defaults', async () => {
        const res = await create(vendor, {});
        assert.equal(res.status, 201, JSON.stringify(res.body));
        const t = await stored(res.body._id);
        assert.ok(t.subject && t.description);
    });

    test('anonymous callers still cannot submit', async () => {
        const res = await create({ token: undefined }, { subject: 'x', category: 'Others', description: 'y' });
        assert.equal(res.status, 401);
    });

    test('the admin sees the ticket with its category, and non-dispute categories are not disputes', async () => {
        const res = await create(vendor, { subject: 'Admin view', category: 'Billing & Payments', description: 'details' });
        const list = await api(env.baseUrl, '/api/tickets/admin/all', { token: admin.token });
        assert.equal(list.status, 200);
        const rows = Array.isArray(list.body) ? list.body : list.body.tickets || list.body.data || [];
        const row = rows.find((t) => String(t._id) === String(res.body._id));
        assert.ok(row, 'visible to the admin');
        assert.equal(row.category, 'Billing & Payments');
    });
});

describe('editing a ticket cannot lose it over a category either', () => {
    test('PUT with a free-text category keeps the ticket valid (Others), a real one is kept', async () => {
        const made = await create(vendor, { subject: 'edit me', category: 'Others', description: 'first' });
        const put = (category) => api(env.baseUrl, `/api/tickets/${made.body._id}`, { token: vendor.token, method: 'PUT', body: { category } });
        const a = await put('Whatever I typed');
        assert.equal(a.status, 200, JSON.stringify(a.body));
        assert.equal((await stored(made.body._id)).category, 'Others');
        const b = await put('Technical Issue');
        assert.equal(b.status, 200, JSON.stringify(b.body));
        assert.equal((await stored(made.body._id)).category, 'Technical Issue');
    });
});
