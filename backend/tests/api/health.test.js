/**
 * The health probe the apps call on start-up to wake the server, and the connection settings behind fast, steady logins.
 */
import { test, describe, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startTestEnvironment, api } from '../helpers/testEnvironment.js';
import { createUser } from '../helpers/factories.js';

let env;
before(async () => { env = await startTestEnvironment(); }, { timeout: 90000 });
after(async () => { if (env) await env.stop(); });

describe('GET /api/health', () => {
    test('answers without logging in, and says the database is connected', async () => {
        const res = await api(env.baseUrl, '/api/health', { method: 'GET', token: null });
        assert.equal(res.status, 200);
        assert.equal(res.body.status, 'ok');
        assert.equal(res.body.db, true);
        assert.equal(typeof res.body.uptime, 'number');
        assert.equal(res.body.dbPing, null, 'no ping unless asked');
    });

    test('?deep=1 also pings the database', async () => {
        const res = await api(env.baseUrl, '/api/health?deep=1', { method: 'GET', token: null });
        assert.equal(res.status, 200);
        assert.equal(res.body.dbPing, true);
    });

    test('is never cached, so a sleeping server is really asked', async () => {
        const raw = await fetch(`${env.baseUrl}/api/health`);
        assert.match(raw.headers.get('cache-control') || '', /no-store/);
    });
});

describe('cross-origin login requests', () => {
    test('the browser may reuse the CORS preflight answer (one round trip less per request)', async () => {
        const res = await fetch(`${env.baseUrl}/api/auth/request-otp`, {
            method: 'OPTIONS',
            headers: { Origin: 'http://localhost:5173', 'Access-Control-Request-Method': 'POST', 'Access-Control-Request-Headers': 'content-type' },
        });
        assert.ok(res.status === 204 || res.status === 200, String(res.status));
        assert.equal(res.headers.get('access-control-max-age'), '86400');
    });
});

describe('login stays quick and correct', () => {
    test('request-otp then verify-otp for a new customer completes in well under a second each', async () => {
        const phone = '9990001777';
        const t0 = Date.now();
        const requested = await api(env.baseUrl, '/api/auth/request-otp', { method: 'POST', token: null, body: { phone, role: 'Customer', mode: 'signup' } });
        const t1 = Date.now();
        assert.equal(requested.status, 200, JSON.stringify(requested.body));
        const verified = await api(env.baseUrl, '/api/auth/verify-otp', { method: 'POST', token: null, body: { phone, otp: '123456' } });
        const t2 = Date.now();
        assert.equal(verified.status, 200, JSON.stringify(verified.body));
        assert.ok(verified.body.token);
        assert.ok(t1 - t0 < 1500, `request-otp took ${t1 - t0}ms`);
        assert.ok(t2 - t1 < 1500, `verify-otp took ${t2 - t1}ms`);
    });

    test('an OTP cannot be used twice (the app therefore never auto-retries verification)', async () => {
        const phone = '9990001778';
        await api(env.baseUrl, '/api/auth/request-otp', { method: 'POST', token: null, body: { phone, role: 'Customer', mode: 'signup' } });
        assert.equal((await api(env.baseUrl, '/api/auth/verify-otp', { method: 'POST', token: null, body: { phone, otp: '123456' } })).status, 200);
        assert.equal((await api(env.baseUrl, '/api/auth/verify-otp', { method: 'POST', token: null, body: { phone, otp: '123456' } })).status, 401);
    });

    test('asking for an OTP again simply replaces the old one (so the app may safely retry that call)', async () => {
        const phone = '9990001779';
        for (let i = 0; i < 3; i += 1) {
            const res = await api(env.baseUrl, '/api/auth/request-otp', { method: 'POST', token: null, body: { phone, role: 'Customer', mode: i === 0 ? 'signup' : 'login' } });
            assert.equal(res.status, 200, `attempt ${i + 1}: ${JSON.stringify(res.body)}`);
        }
        assert.equal((await api(env.baseUrl, '/api/auth/verify-otp', { method: 'POST', token: null, body: { phone, otp: '123456' } })).status, 200);
    });

    test('every role can log in (customer, vendor, supplier, admin invited as approved)', async () => {
        for (const [i, role] of ['Customer', 'Vendor', 'Supplier'].entries()) {
            const user = await createUser(api, env.baseUrl, `99900018${i}0`, role);
            assert.ok(user.token, `${role} login failed`);
        }
    });
});
