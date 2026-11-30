/**
 * Vendor services (client item 8).
 *
 *  a. Every ACTIVE catalogue service is listed for a vendor, who can ask to provide it.
 *  b. When an admin approves a service a vendor invented, it joins the shared catalogue for ALL
 *     vendors, and all vendors are notified.
 *  c. The vendor sees every request with a clear status: awaiting | approved | denied.
 */
import { test, describe, before, after } from 'node:test';
import assert from 'node:assert/strict';
import mongoose from 'mongoose';
import User from '../../src/models/User.js';
import Service from '../../src/models/Service.js';
import Category from '../../src/models/Category.js';
import MasterService from '../../src/models/MasterService.js';
import Notification from '../../src/models/Notification.js';
import { startTestEnvironment, api } from '../helpers/testEnvironment.js';
import { tokenFor } from '../helpers/factories.js';

let env, admin, v1, v2, pendingVendor, customer, catA, catB, masterA, masterB, masterC;
const as = (u) => tokenFor(u.role, String(u._id));
const call = (path, actor, method = 'GET', body) => api(env.baseUrl, path, { token: actor ? as(actor) : undefined, method, body });
const available = async (v) => (await call('/api/services/vendor/available', v)).body;
const requests = async (v) => (await call('/api/services/vendor/requests', v)).body;
const notes = async (u, role = 'vendor') => (await call(`/api/notifications?userId=${u._id}&role=${role}`, u)).body;
const decideCatalog = (vendor, serviceId, status, message) => call(`/api/admin/vendors/${vendor._id}/services/${serviceId}/status`, admin, 'PATCH', { status, message });

before(async () => {
    env = await startTestEnvironment({ env: { SHIPROCKET_ENABLED: 'false', WHATSAPP_ENABLED: 'false' } });
    await mongoose.connect(env.mongoUri);
    const mk = (i, extra) => ({ phone: `996600000${i}`, displayName: `Svc actor ${i}`, status: 'approved', location: { lat: 1, lng: 1 }, ...extra });
    [admin, v1, v2, pendingVendor, customer] = await User.create([
        mk(0, { role: 'Admin', adminAccessType: 'Read/Write' }), mk(1, { role: 'Vendor' }), mk(2, { role: 'Vendor' }),
        mk(3, { role: 'Vendor', status: 'pending' }), mk(4, { role: 'Customer' }),
    ]);
    [catA, catB] = await Category.create([{ mainCategory: 'Laundry', subCategory: 'Wash' }, { mainCategory: 'Dry Cleaning', subCategory: 'Suits' }]);
    [masterA, masterB, masterC] = await MasterService.create([
        { itemName: 'Shirt Wash', categoryId: catA._id, basePrice: 50, discountedPrice: 40, isActive: true, skuId: 'T-A' },
        { itemName: 'Retired Service', categoryId: catA._id, basePrice: 10, discountedPrice: 10, isActive: false, skuId: 'T-B' },
        { itemName: 'Suit Clean', categoryId: catB._id, basePrice: 300, discountedPrice: 250, isActive: true, skuId: 'T-C' },
    ]);
}, { timeout: 90000 });
after(async () => { await mongoose.disconnect(); if (env) await env.stop(); });

describe('8a. the full list of active services is visible, and a vendor can ask to provide one', () => {
    test('lists every ACTIVE catalogue service, never an inactive one', async () => {
        const list = await available(v1);
        const names = list.map((s) => s.name).sort();
        assert.deepEqual(names, ['Shirt Wash', 'Suit Clean']);
        const shirt = list.find((s) => s.name === 'Shirt Wash');
        assert.equal(shirt.category, 'Laundry');
        assert.equal(shirt.subCategory, 'Wash');
        assert.equal(shirt.basePrice, 50);
    });

    test('only vendors can use it; anonymous callers get 401', async () => {
        assert.equal((await call('/api/services/vendor/available', customer)).status, 403);
        assert.equal((await call('/api/services/vendor/available', null)).status, 401);
        assert.equal((await call('/api/services/vendor/request', customer, 'POST', { serviceId: String(masterA._id) })).status, 403);
    });

    test('"Provide this service" creates a request that is awaiting the admin', async () => {
        const res = await call('/api/services/vendor/request', v1, 'POST', { serviceId: String(masterA._id) });
        assert.equal(res.status, 201, JSON.stringify(res.body));
        assert.equal(res.body.request.status, 'awaiting');

        const rows = await requests(v1);
        const row = rows.find((r) => r.serviceId === String(masterA._id));
        assert.equal(row.status, 'awaiting');
        assert.equal(row.kind, 'catalog');
        assert.equal(row.name, 'Shirt Wash');
        assert.equal(row.category, 'Laundry');

        // it is no longer offered in the available list, and is NOT live yet
        assert.ok(!(await available(v1)).some((s) => s.name === 'Shirt Wash'));
        const stored = (await User.findById(v1._id).lean()).shopDetails.services.find((s) => s.id === String(masterA._id));
        assert.equal(stored.status, 'pending');
        assert.equal(stored.active, false);
    });

    test('the admin is told about the request', async () => {
        const n = (await notes(admin, 'admin')).find((x) => /wants to provide/i.test(x.title));
        assert.ok(n, 'admin notification expected');
        assert.match(n.message, /Shirt Wash/);
    });

    test('the same request cannot be sent twice, bad ids and inactive services are refused', async () => {
        assert.equal((await call('/api/services/vendor/request', v1, 'POST', { serviceId: String(masterA._id) })).status, 409);
        assert.equal((await call('/api/services/vendor/request', v1, 'POST', { serviceId: 'nope' })).status, 400);
        assert.equal((await call('/api/services/vendor/request', v1, 'POST', {})).status, 400);
        assert.equal((await call('/api/services/vendor/request', v1, 'POST', { serviceId: String(masterB._id) })).status, 404);
        assert.equal((await call('/api/services/vendor/request', v1, 'POST', { serviceId: String(new mongoose.Types.ObjectId()) })).status, 404);
    });

    test("another vendor's list is not affected by v1's request", async () => {
        assert.ok((await available(v2)).some((s) => s.name === 'Shirt Wash'));
        assert.equal((await requests(v2)).length, 0);
    });
});

describe('8c. every request shows a clear status: awaiting, approved or denied', () => {
    test('admin approval turns it into "approved" and tells the vendor', async () => {
        const res = await decideCatalog(v1, masterA._id, 'approved', 'Welcome aboard');
        assert.equal(res.status, 200, JSON.stringify(res.body));
        const row = (await requests(v1)).find((r) => r.serviceId === String(masterA._id));
        assert.equal(row.status, 'approved');
        assert.equal(row.adminMessage, 'Welcome aboard');
        assert.ok((await notes(v1)).some((n) => n.type === 'service_update' && /approved/i.test(n.title) && /Shirt Wash/.test(n.message)));
    });

    test('an approved service cannot be requested again', async () => {
        assert.equal((await call('/api/services/vendor/request', v1, 'POST', { serviceId: String(masterA._id) })).status, 409);
    });

    test('admin denial shows "denied" with the reason, and the vendor may ask again', async () => {
        assert.equal((await call('/api/services/vendor/request', v1, 'POST', { serviceId: String(masterC._id) })).status, 201);
        const res = await decideCatalog(v1, masterC._id, 'rejected', 'Need a steam press first');
        assert.equal(res.status, 200);

        const row = (await requests(v1)).find((r) => r.serviceId === String(masterC._id));
        assert.equal(row.status, 'denied');
        assert.equal(row.adminMessage, 'Need a steam press first');
        assert.ok((await notes(v1)).some((n) => /denied/i.test(n.title) && /steam press/.test(n.message)));

        const again = (await available(v1)).find((s) => s.name === 'Suit Clean');
        assert.ok(again, 'a denied service is offered again');
        assert.equal(again.previouslyDenied, true);
        assert.equal(again.deniedReason, 'Need a steam press first');

        assert.equal((await call('/api/services/vendor/request', v1, 'POST', { serviceId: String(masterC._id) })).status, 201);
        assert.equal((await requests(v1)).find((r) => r.serviceId === String(masterC._id)).status, 'awaiting');
    });
});

describe('8b. an approved vendor-created service becomes available to ALL vendors, with a notification', () => {
    let custom;

    test('the vendor asks for a brand-new service: it shows as awaiting, and is not in anyone\'s list yet', async () => {
        const res = await call('/api/services', v1, 'POST', { name: 'Silk Saree Care', category: 'Premium Care', subCategory: 'Sarees', basePrice: 120, unit: 'Per Kg', description: 'Gentle hand wash' });
        assert.equal(res.status, 201, JSON.stringify(res.body));
        custom = res.body;
        assert.equal(custom.approvalStatus, 'Pending');

        const row = (await requests(v1)).find((r) => r.serviceId === String(custom._id));
        assert.equal(row.status, 'awaiting');
        assert.equal(row.kind, 'custom');
        assert.equal(row.name, 'Silk Saree Care');
        assert.ok(!(await available(v2)).some((s) => s.name === 'Silk Saree Care'));
        assert.equal(await MasterService.countDocuments({ itemName: 'Silk Saree Care' }), 0);
    });

    test('a vendor cannot approve their own request', async () => {
        await call(`/api/services/${custom._id}`, v1, 'PUT', { approvalStatus: 'Approved', adminMessage: 'self' });
        assert.equal((await Service.findById(custom._id)).approvalStatus, 'Pending');
    });

    test('admin approval adds it to the catalogue and tells every active vendor', async () => {
        const before = await Notification.countDocuments({ type: 'service_available' });
        const res = await call(`/api/services/${custom._id}`, admin, 'PUT', { approvalStatus: 'Approved', adminMessage: 'Great idea' });
        assert.equal(res.status, 200, JSON.stringify(res.body));
        assert.equal(res.body.catalog.addedToCatalog, true);

        // 1. it is a real catalogue service now (category created, unit mapped, active)
        const master = await MasterService.findOne({ itemName: 'Silk Saree Care' }).populate('categoryId');
        assert.ok(master, 'catalogue entry created');
        assert.equal(master.isActive, true);
        assert.equal(master.basePrice, 120);
        assert.equal(master.unit, 'per_kg');
        assert.equal(master.categoryId.mainCategory, 'Premium Care');
        assert.equal(master.categoryId.subCategory, 'Sarees');
        assert.match(master.skuId, /^SPZ-PRE-SAR-/);

        // 2. every OTHER active vendor can now select it
        const seen = (await available(v2)).find((s) => s.name === 'Silk Saree Care');
        assert.ok(seen, 'all vendors can select it');
        assert.equal(seen.category, 'Premium Care');

        // 3. and was notified: v2 (active) yes, pending vendor / customer no, requester gets their own message
        assert.ok((await notes(v2)).some((n) => n.type === 'service_available' && /Silk Saree Care/.test(n.message)));
        assert.ok(!(await notes(pendingVendor)).some((n) => n.type === 'service_available'));
        assert.ok(!(await notes(customer, 'user')).some((n) => n.type === 'service_available'));
        assert.equal(await Notification.countDocuments({ type: 'service_available' }) - before, 1, 'only v2 (v1 is the requester)');
        assert.equal(res.body.catalog.vendorsNotified, 1);
        assert.ok((await notes(v1)).some((n) => /service approved/i.test(n.title)));
    });

    test('the requester sees it as approved, owns it (switched off), and is not offered it a second time', async () => {
        const row = (await requests(v1)).find((r) => r.name === 'Silk Saree Care');
        assert.equal(row.status, 'approved');
        assert.equal(row.adminMessage, 'Great idea');
        assert.equal((await requests(v1)).filter((r) => r.name === 'Silk Saree Care').length, 1, 'listed once, not twice');
        assert.ok(!(await available(v1)).some((s) => s.name === 'Silk Saree Care'));

        const master = await MasterService.findOne({ itemName: 'Silk Saree Care' });
        const entry = (await User.findById(v1._id).lean()).shopDetails.services.find((s) => s.id === String(master._id));
        assert.equal(entry.status, 'approved');
        assert.equal(entry.active, false);
    });

    test('a second vendor can ask to provide the new catalogue service like any other', async () => {
        const master = await MasterService.findOne({ itemName: 'Silk Saree Care' });
        assert.equal((await call('/api/services/vendor/request', v2, 'POST', { serviceId: String(master._id) })).status, 201);
        assert.equal((await requests(v2))[0].status, 'awaiting');
    });

    test('approving again changes nothing and does not notify everyone twice', async () => {
        const before = await Notification.countDocuments({ type: 'service_available' });
        await call(`/api/services/${custom._id}`, admin, 'PUT', { approvalStatus: 'Approved', adminMessage: 'again' });
        assert.equal(await MasterService.countDocuments({ itemName: 'Silk Saree Care' }), 1);
        assert.equal(await Notification.countDocuments({ type: 'service_available' }), before);
    });

    test('a request for a service that already exists in the catalogue does not duplicate it or spam anyone', async () => {
        const dup = (await call('/api/services', v2, 'POST', { name: 'shirt wash', category: 'Laundry', subCategory: 'Wash', basePrice: 45, unit: 'Per Item' })).body;
        const before = await Notification.countDocuments({ type: 'service_available' });
        const res = await call(`/api/services/${dup._id}`, admin, 'PUT', { approvalStatus: 'Approved' });
        assert.equal(res.status, 200);
        assert.equal(res.body.catalog.addedToCatalog, false);
        assert.equal(await MasterService.countDocuments({ itemName: /^shirt wash$/i }), 1);
        assert.equal(await Notification.countDocuments({ type: 'service_available' }), before);
    });

    test('a denied request is shown as denied with the reason, creates nothing, and tells nobody else', async () => {
        const bad = (await call('/api/services', v2, 'POST', { name: 'Mystery Service', category: 'Other', subCategory: 'Misc', basePrice: 5, unit: 'Per Item' })).body;
        const before = await Notification.countDocuments({ type: 'service_available' });
        const res = await call(`/api/services/${bad._id}`, admin, 'PUT', { approvalStatus: 'Rejected', adminMessage: 'Not a laundry service' });
        assert.equal(res.status, 200);

        const row = (await requests(v2)).find((r) => r.name === 'Mystery Service');
        assert.equal(row.status, 'denied');
        assert.equal(row.adminMessage, 'Not a laundry service');
        assert.equal(await MasterService.countDocuments({ itemName: 'Mystery Service' }), 0);
        assert.equal(await Notification.countDocuments({ type: 'service_available' }), before);
        assert.ok((await notes(v2)).some((n) => /denied/i.test(n.title) && /Not a laundry service/.test(n.message)));
    });

    test('approving through the vendor-detail admin route behaves the same way', async () => {
        const viaDetail = (await call('/api/services', v1, 'POST', { name: 'Curtain Wash', category: 'Home', subCategory: 'Curtains', basePrice: 200, unit: 'Per Kg' })).body;
        const res = await decideCatalog(v1, viaDetail._id, 'approved', 'ok');
        assert.equal(res.status, 200, JSON.stringify(res.body));
        assert.ok(await MasterService.findOne({ itemName: 'Curtain Wash' }), 'added to catalogue');
        assert.ok((await available(v2)).some((s) => s.name === 'Curtain Wash'));
    });
});
