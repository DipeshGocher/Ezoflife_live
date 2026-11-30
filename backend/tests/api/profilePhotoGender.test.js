/**
 * Profile photo + gender (customer, vendor, supplier).
 *
 * The photo is uploaded later from the profile page (never at registration). The
 * server accepts only a small JPG/PNG and answers with a clear 400 otherwise.
 * We never push a real image in tests: that would reach the live Cloudinary account.
 */
import { test, describe, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startTestEnvironment, api } from '../helpers/testEnvironment.js';
import { createUser } from '../helpers/factories.js';

let env, customer, vendor, supplier, stranger;

const upload = (user, targetId, { filename, type, content = 'x' } = {}) => {
    const body = new FormData();
    if (filename) body.append('image', new Blob([content], { type }), filename);
    return fetch(`${env.baseUrl}/api/auth/update-profile-image/${targetId}`, {
        method: 'PATCH', headers: { Authorization: `Bearer ${user.token}` }, body,
    }).then(async (r) => ({ status: r.status, body: await r.json().catch(() => ({})) }));
};
const patch = (user, id, body) => api(env.baseUrl, `/api/auth/profile/update/${id}`, { method: 'PATCH', token: user.token, body });
const read = (user, id) => api(env.baseUrl, `/api/auth/profile/${id}`, { method: 'GET', token: user.token });

before(async () => {
    env = await startTestEnvironment();
    customer = await createUser(api, env.baseUrl, '9990000201', 'Customer');
    vendor = await createUser(api, env.baseUrl, '9990000202', 'Vendor');
    supplier = await createUser(api, env.baseUrl, '9990000203', 'Supplier');
    stranger = await createUser(api, env.baseUrl, '9990000204', 'Customer');
    assert.ok(customer.token && vendor.token && supplier.token && stranger.token);
}, { timeout: 90000 });
after(async () => { if (env) await env.stop(); });

describe('profile photo upload validation', () => {
    test('rejects anything that is not a JPG/PNG with a clear 400 (customer, vendor and supplier)', async () => {
        for (const u of [customer, vendor, supplier]) {
            for (const f of [
                { filename: 'notes.txt', type: 'text/plain' },
                { filename: 'doc.pdf', type: 'application/pdf' },
                { filename: 'clip.mp4', type: 'video/mp4' },
                { filename: 'anim.gif', type: 'image/gif' },
                { filename: 'pic.webp', type: 'image/webp' },
            ]) {
                const res = await upload(u, u.id, f);
                assert.equal(res.status, 400, `${f.filename} should be rejected: ${JSON.stringify(res.body)}`);
                assert.match(res.body.message, /JPG or PNG/i);
            }
        }
    });

    test('a request with no file is a 400, not a crash', async () => {
        const res = await upload(customer, customer.id, {});
        assert.equal(res.status, 400);
    });

    test('nobody can change another person\'s photo', async () => {
        const res = await upload(stranger, customer.id, { filename: 'a.png', type: 'image/png' });
        assert.equal(res.status, 403);
    });

    test('a rejected upload leaves the stored photo untouched', async () => {
        const before = (await read(customer, customer.id)).body.image || '';
        await upload(customer, customer.id, { filename: 'notes.txt', type: 'text/plain' });
        assert.equal((await read(customer, customer.id)).body.image || '', before);
    });
});

describe('gender field', () => {
    test('starts empty and can be set to Male / Female by the owner, for every role', async () => {
        for (const [u, g] of [[customer, 'Male'], [vendor, 'Female'], [supplier, 'Male']]) {
            assert.equal((await read(u, u.id)).body.gender || '', '');
            const res = await patch(u, u.id, { gender: g });
            assert.equal(res.status, 200, JSON.stringify(res.body));
            assert.equal(res.body.gender, g);
            assert.equal((await read(u, u.id)).body.gender, g, 'persisted');
        }
    });

    test('can be changed and cleared', async () => {
        assert.equal((await patch(customer, customer.id, { gender: 'Female' })).body.gender, 'Female');
        const cleared = await patch(customer, customer.id, { gender: '' });
        assert.equal(cleared.status, 200);
        assert.equal((await read(customer, customer.id)).body.gender || '', '');
    });

    test('only Male or Female are accepted; anything else is a 400 and changes nothing', async () => {
        await patch(customer, customer.id, { gender: 'Male' });
        for (const bad of ['Other', 'male', 'FEMALE', 'x', 5, null, {}]) {
            const res = await patch(customer, customer.id, { gender: bad });
            assert.equal(res.status, 400, `gender=${JSON.stringify(bad)} should be rejected, got ${res.status}`);
        }
        assert.equal((await read(customer, customer.id)).body.gender, 'Male');
    });

    test('someone else cannot set it', async () => {
        const res = await patch(stranger, customer.id, { gender: 'Female' });
        assert.equal(res.status, 403);
        assert.equal((await read(customer, customer.id)).body.gender, 'Male');
    });

    test('saving other profile fields keeps the gender', async () => {
        await patch(customer, customer.id, { displayName: 'Renamed Person' });
        const p = (await read(customer, customer.id)).body;
        assert.equal(p.displayName, 'Renamed Person');
        assert.equal(p.gender, 'Male');
    });
});
