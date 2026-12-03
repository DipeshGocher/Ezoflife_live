/**
 * Client bug: a vendor's service request shows "Awaiting Admin response", but the admin never sees it.
 *
 * A vendor can ask in two ways:
 *   - custom:  a brand-new service they invented (a Service document), and
 *   - catalog: "Provide this service" on an existing catalogue service (stored inside the vendor's profile).
 * The admin queue (and its sidebar badge) used to read only the first kind.
 */
import { test, describe, before, after } from 'node:test';
import assert from 'node:assert/strict';
import mongoose from 'mongoose';
import User from '../../src/models/User.js';
import Service from '../../src/models/Service.js';
import Category from '../../src/models/Category.js';
import MasterService from '../../src/models/MasterService.js';
import ServiceArea from '../../src/models/ServiceArea.js';
import { startTestEnvironment, api } from '../helpers/testEnvironment.js';
import { tokenFor } from '../helpers/factories.js';

let env, admin, scopedAdmin, limitedAdmin, queueAdmin, vIn, vOut, vIn2, customer, masterA, masterB, masterC;
const as = (u) => tokenFor(u.role, String(u._id));
const call = (path, actor, method = 'GET', body) => api(env.baseUrl, path, { token: actor ? as(actor) : undefined, method, body });
const queue = async (actor = admin) => (await call('/api/admin/vendor-service-requests', actor)).body;
const sidebar = async (actor = admin) => (await call('/api/admin/sidebar-counts', actor)).body;
const askCatalog = (vendor, master) => call('/api/services/vendor/request', vendor, 'POST', { serviceId: String(master._id) });
const decide = (vendor, serviceId, status, message, actor = admin) => call(`/api/admin/vendors/${vendor._id}/services/${serviceId}/status`, actor, 'PATCH', { status, message });

before(async () => {
    env = await startTestEnvironment({ env: { SHIPROCKET_ENABLED: 'false', WHATSAPP_ENABLED: 'false' } });
    await mongoose.connect(env.mongoUri);
    const mk = (i, extra) => ({ phone: `996610000${i}`, displayName: `Queue actor ${i}`, status: 'approved', location: { lat: 0, lng: 0 }, ...extra });
    [admin, scopedAdmin, limitedAdmin, queueAdmin, vIn, vOut, vIn2, customer] = await User.create([
        mk(0, { role: 'Admin' }),
        mk(1, { role: 'Admin', geofenceRestrictions: ['Allowed'] }),
        mk(2, { role: 'Admin', adminRole: 'Support', adminPermissions: ['Orders'] }),
        mk(3, { role: 'Admin', adminRole: 'Service desk', adminPermissions: ['Vendor Service Request'] }),
        mk(4, { role: 'Vendor', shopDetails: { name: 'Inside Laundry' } }),
        mk(5, { role: 'Vendor', location: { lat: 5, lng: 5 }, shopDetails: { name: 'Outside Laundry' } }),
        mk(6, { role: 'Vendor', shopDetails: { name: 'Second Inside Laundry' } }),
        mk(7, { role: 'Customer' }),
    ]);
    await ServiceArea.create({ areaName: 'Allowed', isActive: true, boundary: { type: 'Polygon', coordinates: [[[-1, -1], [1, -1], [1, 1], [-1, 1], [-1, -1]]] } });
    const cat = await Category.create({ mainCategory: 'Laundry', subCategory: 'Household' });
    [masterA, masterB, masterC] = await MasterService.create([
        { itemName: 'Cotton shirt', categoryId: cat._id, basePrice: 500, discountedPrice: 450, unit: 'per_item', isActive: true, skuId: 'Q-A', description: 'Hand finished' },
        { itemName: 'Curtain wash', categoryId: cat._id, basePrice: 200, discountedPrice: 180, unit: 'per_kg', isActive: true, skuId: 'Q-B' },
        { itemName: 'Blanket wash', categoryId: cat._id, basePrice: 120, discountedPrice: 100, unit: 'per_item', isActive: true, skuId: 'Q-C' },
    ]);
}, { timeout: 90000 });
after(async () => { await mongoose.disconnect(); if (env) await env.stop(); });

describe('the admin queue shows catalogue "Provide this service" requests (the reported bug)', () => {
    test('is empty to start with', async () => {
        assert.deepEqual(await queue(), []);
        assert.equal((await sidebar()).vendorServices, 0);
    });

    test('a catalogue request the vendor sees as "Awaiting" is in the admin queue', async () => {
        assert.equal((await askCatalog(vIn, masterA)).status, 201);
        const vendorView = (await call('/api/services/vendor/requests', vIn)).body.find((r) => r.serviceId === String(masterA._id));
        assert.equal(vendorView.status, 'awaiting');

        const rows = await queue();
        assert.equal(rows.length, 1, JSON.stringify(rows));
        const row = rows[0];
        assert.equal(row.kind, 'catalog');
        assert.equal(row.name, 'Cotton shirt');
        assert.equal(row.category, 'Laundry');
        assert.equal(row.subCategory, 'Household');
        assert.equal(row.basePrice, 500);
        assert.equal(row.unit, 'item');
        assert.equal(row.description, 'Hand finished');
        assert.equal(row.serviceId, String(masterA._id));
        assert.equal(String(row.vendorId._id), String(vIn._id));
        assert.equal(row.vendorId.shopDetails.name, 'Inside Laundry');
        assert.equal(row.vendorId.phone, vIn.phone);
        assert.ok(row.createdAt, 'has a request time');
        assert.equal(row._id, `${vIn._id}:${masterA._id}`);
    });

    test('the sidebar badge counts it', async () => {
        assert.equal((await sidebar()).vendorServices, 1);
    });

    test('shows both kinds together, newest first', async () => {
        const made = await call('/api/services', vIn, 'POST', { name: 'Shoe cleaning', category: 'Wash', subCategory: 'Shoe cleaning', basePrice: 500, unit: 'Piece' });
        assert.equal(made.status, 201, JSON.stringify(made.body));
        const rows = await queue();
        assert.deepEqual(rows.map((r) => [r.kind, r.name]), [['custom', 'Shoe cleaning'], ['catalog', 'Cotton shirt']]);
        const custom = rows[0];
        assert.equal(custom.serviceId, String(custom._id), 'custom rows are decided by the Service id');
        assert.equal(custom.vendorId.shopDetails.name, 'Inside Laundry');
        assert.equal((await sidebar()).vendorServices, 2);
    });

    test('several vendors and several services all appear', async () => {
        await askCatalog(vIn2, masterA);
        await askCatalog(vIn, masterB);
        const rows = await queue();
        assert.equal(rows.filter((r) => r.kind === 'catalog').length, 3);
        assert.equal(new Set(rows.map((r) => r._id)).size, rows.length, 'every row has its own id');
        assert.equal((await sidebar()).vendorServices, 4);
    });
});

describe('deciding a catalogue request from the queue', () => {
    test('approving removes it from the queue, tells the vendor, and the vendor sees "approved"', async () => {
        const res = await decide(vIn2, masterA._id, 'approved', 'Welcome aboard');
        assert.equal(res.status, 200, JSON.stringify(res.body));
        assert.ok(!(await queue()).some((r) => String(r.vendorId._id) === String(vIn2._id)), 'gone from the queue');
        assert.equal((await sidebar()).vendorServices, 3);
        const row = (await call('/api/services/vendor/requests', vIn2)).body.find((r) => r.serviceId === String(masterA._id));
        assert.equal(row.status, 'approved');
        assert.equal(row.adminMessage, 'Welcome aboard');
    });

    test('only the decided request leaves; the same service asked by another vendor stays', async () => {
        const rows = await queue();
        assert.ok(rows.some((r) => String(r.vendorId._id) === String(vIn._id) && r.serviceId === String(masterA._id)));
    });

    test('denying removes it from the queue and the vendor sees "denied" with the reason', async () => {
        const res = await decide(vIn, masterB._id, 'rejected', 'Need a bigger machine');
        assert.equal(res.status, 200, JSON.stringify(res.body));
        assert.ok(!(await queue()).some((r) => r.serviceId === String(masterB._id)));
        const row = (await call('/api/services/vendor/requests', vIn)).body.find((r) => r.serviceId === String(masterB._id));
        assert.equal(row.status, 'denied');
        assert.equal(row.adminMessage, 'Need a bigger machine');
    });

    test('a denied request that is asked again comes back to the queue', async () => {
        assert.equal((await askCatalog(vIn, masterB)).status, 201);
        assert.ok((await queue()).some((r) => r.serviceId === String(masterB._id) && r.kind === 'catalog'));
    });

    test('approving a custom request still works and also leaves the queue', async () => {
        const custom = (await queue()).find((r) => r.kind === 'custom');
        const res = await decide(vIn, custom.serviceId, 'approved', 'ok');
        assert.equal(res.status, 200, JSON.stringify(res.body));
        assert.ok(!(await queue()).some((r) => r.kind === 'custom'));
        assert.equal((await call('/api/services/vendor/requests', vIn)).body.find((r) => r.name === 'Shoe cleaning').status, 'approved');
    });

    test('the queue only ever holds pending requests (nothing approved or offered)', async () => {
        await User.updateOne({ _id: vIn._id }, { $push: { 'shopDetails.services': { id: String(masterC._id), name: 'Blanket wash', status: 'offered', active: false } } });
        const rows = await queue();
        assert.ok(rows.every((r) => !['approved', 'rejected', 'offered'].includes(String(r.status))));
        assert.ok(!rows.some((r) => r.serviceId === String(masterC._id)), 'an admin offer is not a vendor request');
    });
});

describe('who may see the queue', () => {
    test('anonymous callers get 401; customers and vendors are refused', async () => {
        assert.equal((await call('/api/admin/vendor-service-requests', null)).status, 401);
        assert.equal((await call('/api/admin/vendor-service-requests', customer)).status, 403);
        assert.equal((await call('/api/admin/vendor-service-requests', vIn)).status, 403);
    });

    test('an admin without the "Vendor Service Request" permission is refused', async () => {
        assert.equal((await call('/api/admin/vendor-service-requests', limitedAdmin)).status, 403);
    });

    test('an admin whose role has only "Vendor Service Request" can open the queue and decide a request', async () => {
        const res = await call('/api/admin/vendor-service-requests', queueAdmin);
        assert.equal(res.status, 200, JSON.stringify(res.body));
        assert.ok(res.body.length > 0);
        assert.equal((await call('/api/admin/stats', queueAdmin)).status, 403, 'but not the dashboard');
        const target = res.body.find((r) => r.kind === 'catalog' && String(r.vendorId._id) === String(vIn._id));
        assert.equal((await decide(vIn, target.serviceId, 'rejected', 'not now', queueAdmin)).status, 200);
    });

    test('an admin limited to one service area sees only the vendors inside it', async () => {
        await User.updateOne({ _id: vOut._id }, { $set: { 'shopDetails.services': [{ id: String(masterC._id), name: 'Blanket wash', status: 'pending', active: false, adminRate: 120, requestedAt: new Date() }] } });
        const all = await queue(admin);
        assert.ok(all.some((r) => String(r.vendorId._id) === String(vOut._id)), 'the unrestricted admin sees the outside vendor');
        const mine = await queue(scopedAdmin);
        assert.ok(mine.length > 0);
        assert.ok(!mine.some((r) => String(r.vendorId._id) === String(vOut._id)), 'the scoped admin must not see the outside vendor');
        assert.ok(mine.every((r) => [String(vIn._id), String(vIn2._id)].includes(String(r.vendorId._id))));
        assert.equal((await sidebar(scopedAdmin)).vendorServices, mine.length);
        assert.equal((await sidebar(admin)).vendorServices, all.length);
    });

    test('a scoped admin cannot decide an outside vendor\'s request', async () => {
        const res = await decide(vOut, masterC._id, 'approved', 'no', scopedAdmin);
        assert.equal(res.status, 403);
        assert.equal((await User.findById(vOut._id).lean()).shopDetails.services[0].status, 'pending');
    });
});

describe('dashboard stats', () => {
    test('the pending service-request figure includes catalogue requests', async () => {
        const stats = (await call('/api/admin/stats', admin)).body;
        const rows = await queue(admin);
        assert.equal(stats.stats?.serviceRequests?.pending ?? stats.serviceRequests?.pending, rows.length);
    });
});

describe('admin can correct the category and sub-category of a NEW service when approving it', () => {
    const proposeNew = async (vendor, name, category, subCategory) => {
        const res = await call('/api/services', vendor, 'POST', { name, category, subCategory, basePrice: 200, unit: 'Per Kg' });
        assert.equal(res.status, 201, JSON.stringify(res.body));
        return res.body;
    };
    const approveWith = (svc, body, actor = admin) => call(`/api/services/${svc._id}`, actor, 'PUT', { approvalStatus: 'Approved', status: 'Inactive', adminMessage: 'ok', ...body });
    const masterNamed = (name) => MasterService.findOne({ itemName: name }).populate('categoryId').lean();

    test('the queue row carries what the vendor wrote, so the admin can see it before changing it', async () => {
        const svc = await proposeNew(vIn, 'Bag cleaning', 'Dry Cleaning', 'Accessories');
        const row = (await queue()).find((r) => r.serviceId === String(svc._id));
        assert.equal(row.category, 'Dry Cleaning');
        assert.equal(row.subCategory, 'Accessories');
    });

    test('approving with a changed category puts the service in the catalogue under the ADMIN\'s category', async () => {
        const svc = await proposeNew(vIn, 'Leather bag care', 'Dry Cleaning', 'Accessories');
        const res = await approveWith(svc, { category: 'Premium Care', subCategory: 'Leather' });
        assert.equal(res.status, 200, JSON.stringify(res.body));

        const master = await masterNamed('Leather bag care');
        assert.equal(master.categoryId.mainCategory, 'Premium Care');
        assert.equal(master.categoryId.subCategory, 'Leather');
        const stored = await Service.findById(svc._id).lean();
        assert.equal(stored.category, 'Premium Care');
        assert.equal(stored.subCategory, 'Leather');
        assert.equal(stored.approvalStatus, 'Approved');
        // the vendor sees the corrected place on their own request row too
        const mine = (await call('/api/services/vendor/requests', vIn)).body.find((r) => r.name === 'Leather bag care');
        assert.equal(mine.category, 'Premium Care');
        assert.equal(mine.status, 'approved');
    });

    test('choosing an EXISTING category and sub-category reuses it instead of creating a duplicate', async () => {
        const before = await Category.countDocuments();
        const svc = await proposeNew(vIn, 'Towel wash', 'Wash', 'Towels');
        const res = await approveWith(svc, { category: 'Laundry', subCategory: 'Household' });
        assert.equal(res.status, 200, JSON.stringify(res.body));
        const master = await masterNamed('Towel wash');
        assert.equal(master.categoryId.mainCategory, 'Laundry');
        assert.equal(master.categoryId.subCategory, 'Household');
        assert.equal(await Category.countDocuments(), before, 'no new category was created');
    });

    test('the match with an existing category ignores letter case and stray spaces', async () => {
        const before = await Category.countDocuments();
        const svc = await proposeNew(vIn, 'Pillow wash', 'Wash', 'Pillows');
        const res = await approveWith(svc, { category: '  laundry ', subCategory: 'HOUSEHOLD  ' });
        assert.equal(res.status, 200, JSON.stringify(res.body));
        const master = await masterNamed('Pillow wash');
        assert.equal(master.categoryId.mainCategory, 'Laundry');
        assert.equal(await Category.countDocuments(), before);
        assert.equal((await Service.findById(svc._id).lean()).category, 'laundry', 'stored tidy (spaces collapsed)');
    });

    test('a category typed by the admin that does not exist yet is created', async () => {
        const before = await Category.countDocuments();
        const svc = await proposeNew(vIn, 'Wedding dress care', 'Dry Cleaning', 'Dresses');
        const res = await approveWith(svc, { category: 'Bridal', subCategory: 'Gowns' });
        assert.equal(res.status, 200, JSON.stringify(res.body));
        assert.equal(await Category.countDocuments(), before + 1);
        assert.ok(await Category.findOne({ mainCategory: 'Bridal', subCategory: 'Gowns' }));
    });

    test('approving WITHOUT sending a category keeps what the vendor wrote (old behaviour)', async () => {
        const svc = await proposeNew(vIn, 'Umbrella care', 'Accessories', 'Rain gear');
        const res = await approveWith(svc, {});
        assert.equal(res.status, 200, JSON.stringify(res.body));
        const master = await masterNamed('Umbrella care');
        assert.equal(master.categoryId.mainCategory, 'Accessories');
        assert.equal(master.categoryId.subCategory, 'Rain gear');
    });

    test('blank or whitespace-only values keep the vendor\'s, they never blank out the category', async () => {
        const svc = await proposeNew(vIn, 'Cap wash', 'Headwear', 'Caps');
        const res = await approveWith(svc, { category: '   ', subCategory: '' });
        assert.equal(res.status, 200, JSON.stringify(res.body));
        const stored = await Service.findById(svc._id).lean();
        assert.equal(stored.category, 'Headwear');
        assert.equal(stored.subCategory, 'Caps');
    });

    test('changing only the sub-category leaves the category as the vendor wrote it', async () => {
        const svc = await proposeNew(vIn, 'Scarf care', 'Accessories', 'Misc');
        const res = await approveWith(svc, { subCategory: 'Scarves' });
        assert.equal(res.status, 200, JSON.stringify(res.body));
        const master = await masterNamed('Scarf care');
        assert.equal(master.categoryId.mainCategory, 'Accessories');
        assert.equal(master.categoryId.subCategory, 'Scarves');
    });

    test('a REJECTION never changes the category, and creates no catalogue entry', async () => {
        const svc = await proposeNew(vIn, 'Mystery item', 'Other', 'Misc');
        const cats = await Category.countDocuments();
        const res = await call(`/api/services/${svc._id}`, admin, 'PUT', { approvalStatus: 'Rejected', status: 'Inactive', adminMessage: 'no', category: 'Hacked', subCategory: 'Hacked' });
        assert.equal(res.status, 200, JSON.stringify(res.body));
        const stored = await Service.findById(svc._id).lean();
        assert.equal(stored.approvalStatus, 'Rejected');
        assert.equal(stored.category, 'Other');
        assert.equal(stored.subCategory, 'Misc');
        assert.equal(await masterNamed('Mystery item'), null);
        assert.equal(await Category.countDocuments(), cats);
    });

    test('a value over 100 characters is refused and the request stays pending', async () => {
        const svc = await proposeNew(vIn, 'Long name test', 'Short', 'Short');
        const res = await approveWith(svc, { category: 'x'.repeat(101), subCategory: 'ok' });
        assert.equal(res.status, 400);
        const stored = await Service.findById(svc._id).lean();
        assert.equal(stored.approvalStatus, 'Pending');
        assert.equal(stored.category, 'Short');
        assert.equal(await masterNamed('Long name test'), null);
    });

    test('non-string values are ignored, not stored', async () => {
        const svc = await proposeNew(vIn, 'Odd payload', 'Normal', 'Normal');
        const res = await approveWith(svc, { category: { $gt: '' }, subCategory: 12345 });
        assert.equal(res.status, 200, JSON.stringify(res.body));
        const stored = await Service.findById(svc._id).lean();
        assert.equal(stored.category, 'Normal');
        assert.equal(stored.subCategory, 'Normal');
    });

    test('a vendor cannot use this to approve their own request or change its category', async () => {
        const svc = await proposeNew(vIn, 'Self approve', 'Mine', 'Mine');
        const res = await call(`/api/services/${svc._id}`, vIn, 'PUT', { approvalStatus: 'Approved', category: 'Elsewhere', subCategory: 'Elsewhere' });
        const stored = await Service.findById(svc._id).lean();
        assert.equal(stored.approvalStatus, 'Pending', `status ${res.status}`);
        assert.equal(await masterNamed('Self approve'), null);
    });

    test('the other vendors are told about the service once, under its final category', async () => {
        const svc = await proposeNew(vIn, 'Notify check', 'Dry Cleaning', 'Accessories');
        assert.equal((await approveWith(svc, { category: 'Premium Care', subCategory: 'Leather' })).status, 200);
        const avail = (await call('/api/services/vendor/available', vIn2)).body.find((s) => s.name === 'Notify check');
        assert.ok(avail, 'visible to the other vendor');
        assert.equal(avail.category, 'Premium Care');
        assert.equal(avail.subCategory, 'Leather');
    });
});
