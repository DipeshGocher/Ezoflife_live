/**
 * Normal delivery: the admin controls the earliest drop-off (days after pickup). Default 3 (client item 16).
 */
import { test, describe, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startTestEnvironment, api } from '../helpers/testEnvironment.js';
import { createUser, tokenFor } from '../helpers/factories.js';

let env, admin, customer, vendor;
const KEY = 'normal_min_dropoff_days';
const read = async () => (await api(env.baseUrl, '/api/admin/config', { method: 'GET' })).body.find((c) => c.key === KEY);
const save = (value, token = admin) => api(env.baseUrl, '/api/admin/config', { method: 'POST', token, body: { key: KEY, value } });

before(async () => {
    env = await startTestEnvironment();
    admin = tokenFor('Admin');
    customer = await createUser(api, env.baseUrl, '9990000301', 'Customer');
    vendor = await createUser(api, env.baseUrl, '9990000302', 'Vendor');
}, { timeout: 90000 });
after(async () => { if (env) await env.stop(); });

describe('earliest drop-off for normal delivery', () => {
    test('is 3 days after pickup until an admin changes it, and the app can read it without logging in', async () => {
        const row = await read();
        assert.ok(row, 'the setting is always present');
        assert.equal(row.value, 3);
    });

    test('an admin can change it, and the new value is what the app reads', async () => {
        const res = await save(5);
        assert.equal(res.status, 200, JSON.stringify(res.body));
        assert.equal(res.body.value, 5);
        assert.equal((await read()).value, 5);
        assert.equal((await save(1)).status, 200);
        assert.equal((await read()).value, 1);
        assert.equal((await save(30)).status, 200);
        assert.equal((await read()).value, 30);
    });

    test('a number typed into a form (string) is stored as a number', async () => {
        const res = await save('4');
        assert.equal(res.status, 200);
        assert.strictEqual(res.body.value, 4);
        assert.strictEqual((await read()).value, 4);
    });

    test('nonsense is refused with a clear message and the old value stays', async () => {
        await save(6);
        for (const bad of [0, -1, 31, 100, 2.5, 'abc', '', null, true, [], {}]) {
            const res = await save(bad);
            assert.equal(res.status, 400, `value ${JSON.stringify(bad)} must be refused, got ${res.status}`);
            assert.match(res.body.message, /whole number of days between 1 and 30/i);
        }
        assert.equal((await read()).value, 6);
    });

    test('customers, vendors and anonymous callers cannot change it', async () => {
        assert.equal((await save(9, customer.token)).status, 403);
        assert.equal((await save(9, vendor.token)).status, 403);
        assert.equal((await save(9, null)).status, 401);
        assert.equal((await read()).value, 6);
    });
});
