import { test, expect } from '@playwright/test';
import { pick } from './pick.js';
import jwt from 'jsonwebtoken';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

/**
 * Client items 8, 13 (a, b) in a real browser against the real backend:
 *  8  vendor services: full catalogue list, "provide this service", request statuses, approval -> every vendor
 *  13 B2B orders: vendor cannot change a placed order (contact the supplier), supplier can reject with a reason,
 *     supplier is told why delivery was free
 */

// mongoose lives in the backend package (same trick e2e/stack.js uses)
const mongoose = createRequire(fileURLToPath(new URL('../../backend/package.json', import.meta.url)))('mongoose');

const API_URL = process.env.E2E_API_URL || 'http://127.0.0.1:5099/api';
const MONGO_URL = `mongodb://127.0.0.1:${process.env.E2E_MONGO_PORT || 27099}/ezoflife_e2e`;
const SECRET = process.env.JWT_SECRET || 'e2e_secret_key';
const adminHeaders = () => ({ Authorization: `Bearer ${jwt.sign({ id: '6a7d56c980a151d5ad8b17d0', role: 'Admin', phone: '0000000000' }, SECRET, { expiresIn: '30m' })}` });
const uid = () => `${Date.now()}${Math.floor(Math.random() * 1000)}`;
const phone = (suffix) => `9${String(Date.now()).slice(-5)}${suffix}`.slice(0, 10);

const login = async (request, role, phoneNumber) => {
    await request.post(`${API_URL}/auth/request-otp`, { data: { phone: phoneNumber, role, channel: 'SMS' } });
    const res = await request.post(`${API_URL}/auth/verify-otp`, { data: { phone: phoneNumber, otp: '123456' } });
    const body = await res.json();
    const id = body.user?._id || body.user?.id;
    const activated = await request.patch(`${API_URL}/auth/profile/update/${id}`, { headers: adminHeaders(), data: { status: 'approved', isProfileComplete: true } });
    expect(activated.ok()).toBe(true);
    return { id, token: body.token, user: await activated.json(), phone: phoneNumber };
};

const session = (page, s, role, viewport = { width: 412, height: 915 }) =>
    page.setViewportSize(viewport).then(() => page.addInitScript(([u, t, r]) => {
        localStorage.setItem('token', t);
        localStorage.setItem('user', JSON.stringify(u));
        localStorage.setItem('userData', JSON.stringify(u));
        localStorage.setItem('userRole', r.toLowerCase());
        if (r === 'Vendor') { localStorage.setItem('vendorToken', t); localStorage.setItem('vendorData', JSON.stringify(u)); }
        if (r === 'Supplier') { localStorage.setItem('supplierToken', t); localStorage.setItem('supplierData', JSON.stringify(u)); }
    }, [s.user, s.token, role]));

const seedCatalogueService = async (request, name, price = 80) => {
    const cat = await (await request.post(`${API_URL}/categories`, { headers: adminHeaders(), data: { mainCategory: 'E2E Laundry', subCategory: `Wash ${uid()}`, isActive: true } })).json();
    const categoryId = cat._id || cat.category?._id || cat.data?._id;
    const svc = await (await request.post(`${API_URL}/master-services`, {
        headers: adminHeaders(),
        data: { itemName: name, categoryId, basePrice: price, discountedPrice: price, unit: 'per_item', gst: 5, completionTime: 2, isActive: true },
    })).json();
    return svc._id ? svc : (svc.service || svc.data);
};

/* ====================================================================== */
/* 8. Vendor services                                                      */
/* ====================================================================== */
test.describe('8. vendor services', () => {
    test('full catalogue list, "provide this service", and the three request statuses', async ({ page, request }) => {
        const name = `E2E Shirt Wash ${uid()}`;
        const svc = await seedCatalogueService(request, name);
        const vendor = await login(request, 'Vendor', phone('6101'));
        await session(page, vendor, 'Vendor');
        await page.goto('/vendor/my-services');

        // a. the whole active catalogue is listed, with a way to accept
        await page.getByTestId('tab-available').click();
        const card = page.getByTestId('available-service').filter({ hasText: name });
        await expect(card).toBeVisible();
        await expect(card.getByRole('button', { name: 'Provide this service' })).toBeVisible();

        // asking moves it to Service Requests, awaiting the admin
        await card.getByRole('button', { name: 'Provide this service' }).click();
        const request1 = page.getByTestId('service-request').filter({ hasText: name });
        await expect(request1).toBeVisible();
        await expect(request1.getByTestId('request-status')).toHaveText('Awaiting Admin response');
        await page.getByTestId('tab-available').click();
        await expect(page.getByTestId('available-service').filter({ hasText: name })).toHaveCount(0);

        // c. admin approves -> "Approved" with the admin's message, and it is now an Active service
        const approve = await request.patch(`${API_URL}/admin/vendors/${vendor.id}/services/${svc._id}/status`, { headers: adminHeaders(), data: { status: 'approved', message: 'Welcome aboard' } });
        expect(approve.ok(), await approve.text()).toBe(true);
        await page.reload();
        await page.getByTestId('tab-requests').click();
        const approved = page.getByTestId('service-request').filter({ hasText: name });
        await expect(approved.getByTestId('request-status')).toHaveText('Approved');
        await expect(approved).toContainText('Welcome aboard');
        await page.getByTestId('tab-active').click();
        await expect(page.getByText(name).first()).toBeVisible();

        await page.screenshot({ path: 'test-results/vendor-service-requests.png' });
    });

    test('a denied request shows "Denied" with the reason, and the service is offered again', async ({ page, request }) => {
        const name = `E2E Denied ${uid()}`;
        const svc = await seedCatalogueService(request, name);
        const vendor = await login(request, 'Vendor', phone('6102'));
        await session(page, vendor, 'Vendor');
        await page.goto('/vendor/my-services');
        await page.getByTestId('tab-available').click();
        await page.getByTestId('available-service').filter({ hasText: name }).getByRole('button', { name: 'Provide this service' }).click();
        await expect(page.getByTestId('service-request').filter({ hasText: name })).toBeVisible();

        await request.patch(`${API_URL}/admin/vendors/${vendor.id}/services/${svc._id}/status`, { headers: adminHeaders(), data: { status: 'rejected', message: 'Need a steam press first' } });
        await page.reload();
        await page.getByTestId('tab-requests').click();
        const row = page.getByTestId('service-request').filter({ hasText: name });
        await expect(row.getByTestId('request-status')).toHaveText('Denied');
        await expect(row).toContainText('Need a steam press first');

        await page.getByTestId('tab-available').click();
        const again = page.getByTestId('available-service').filter({ hasText: name });
        await expect(again).toContainText(/Denied earlier: Need a steam press first/);
    });

    test('b. a service the vendor invents: awaiting, then (admin approves) it becomes available to ALL vendors, who are notified', async ({ page, request }) => {
        const name = `E2E Saree Care ${uid()}`;
        const vendor = await login(request, 'Vendor', phone('6103'));
        const other = await login(request, 'Vendor', phone('6104'));
        await session(page, vendor, 'Vendor');
        await page.goto('/vendor/my-services');

        await page.getByRole('button', { name: 'Create', exact: true }).click();
        await page.getByPlaceholder('e.g. Premium Silk Coat').fill(name);
        await page.getByPlaceholder('e.g. Dry Cleaning').fill('Premium Care');
        await page.getByPlaceholder('e.g. Winter Wear').fill('Sarees');
        await page.getByPlaceholder('0.00').first().fill('150');
        await page.locator('form').getByRole('button', { name: /submit|create|add/i }).last().click();

        await page.getByTestId('tab-requests').click();
        const row = page.getByTestId('service-request').filter({ hasText: name });
        await expect(row.getByTestId('request-status')).toHaveText('Awaiting Admin response');

        // not visible to other vendors yet
        const before = await (await request.get(`${API_URL}/services/vendor/available`, { headers: { Authorization: `Bearer ${other.token}` } })).json();
        expect(before.some((s) => s.name === name)).toBe(false);

        // admin approves it
        const mine = await (await request.get(`${API_URL}/services/vendor/requests`, { headers: { Authorization: `Bearer ${vendor.token}` } })).json();
        const requestId = mine.find((r) => r.name === name).requestId;
        const approved = await request.put(`${API_URL}/services/${requestId}`, { headers: adminHeaders(), data: { approvalStatus: 'Approved', adminMessage: 'Great idea' } });
        expect(approved.ok(), await approved.text()).toBe(true);
        expect((await approved.json()).catalog.addedToCatalog).toBe(true);

        // every other vendor can now select it, and was told
        const after = await (await request.get(`${API_URL}/services/vendor/available`, { headers: { Authorization: `Bearer ${other.token}` } })).json();
        expect(after.some((s) => s.name === name && s.category === 'Premium Care')).toBe(true);
        const notes = await (await request.get(`${API_URL}/notifications?userId=${other.id}&role=vendor`, { headers: { Authorization: `Bearer ${other.token}` } })).json();
        expect(notes.some((n) => n.type === 'service_available' && n.message.includes(name))).toBe(true);

        // the requester sees "Approved"
        await page.reload();
        await page.getByTestId('tab-requests').click();
        await expect(page.getByTestId('service-request').filter({ hasText: name }).getByTestId('request-status')).toHaveText('Approved');
    });
});

/* ====================================================================== */
/* 13. B2B orders                                                          */
/* ====================================================================== */
test.describe('13. B2B orders: locked for the vendor, rejectable by the supplier', () => {
    const setup = async (request, tag) => {
        const vendor = await login(request, 'Vendor', phone('7201'));
        const supplierPhone = `9${String(Date.now()).slice(-5)}${tag}`.slice(0, 10);
        const supplier = await login(request, 'Supplier', supplierPhone);
        await request.patch(`${API_URL}/auth/profile/update/${supplier.id}`, { headers: adminHeaders(), data: { supplierDetails: { businessName: 'Ujjawal Traders' } } });
        await request.put(`${API_URL}/b2b-orders/admin/platform-fee-config`, { headers: adminHeaders(), data: { enabled: false, type: 'FLAT', value: 40 } });

        await mongoose.connect(MONGO_URL);
        const supplyId = new mongoose.Types.ObjectId();
        await mongoose.connection.collection('vendormastersupplies').insertOne({
            _id: supplyId, skuId: `SKU-E2E-${uid()}`, categoryId: new mongoose.Types.ObjectId(), materialName: 'Caustic Soda Flakes', quantity: '100 kg',
            wholesaleRate: 100, gst: 18, supplierId: `SUP-${supplierPhone.slice(-4)}`, serialNumber: Date.now() % 100000, isActive: 'y', approvalStatus: 'Approved',
            movFreeDelivery: 100, images: [], description: '', createdAt: new Date(), updatedAt: new Date(),
        });
        await mongoose.disconnect();

        const placed = await request.post(`${API_URL}/b2b-orders/place`, {
            headers: { Authorization: `Bearer ${vendor.token}` },
            data: { vendorId: vendor.id, items: [{ materialId: String(supplyId), name: 'Caustic Soda Flakes', quantity: 2, price: 1 }], pincode: '452001', city: 'Indore', shippingAddress: '1 Test Rd' },
        });
        expect(placed.status(), await placed.text()).toBe(201);
        const order = (await placed.json()).orders[0];
        return { vendor, supplier, supplierPhone, order };
    };

    test('the vendor sees "cannot be changed, contact the supplier" with the supplier\'s phone; the API refuses changes', async ({ page, request }) => {
        const { vendor, supplierPhone, order } = await setup(request, '7301');
        // the server refuses a vendor's change, naming the supplier
        const res = await request.patch(`${API_URL}/b2b-orders/${order._id}/status`, { headers: { Authorization: `Bearer ${vendor.token}` }, data: { status: 'CANCELLED' } });
        expect(res.status()).toBe(403);
        const body = await res.json();
        expect(body.code).toBe('ORDER_LOCKED');
        expect(body.message).toContain('Ujjawal Traders');
        expect(body.message).toContain(supplierPhone);

        await session(page, vendor, 'Vendor');
        await page.goto('/vendor/material-orders');
        const notice = page.getByTestId('order-locked-notice').first();
        await expect(notice).toBeVisible();
        await expect(notice).toContainText(/can’t be changed/i);
        await expect(notice).toContainText(/contact the supplier/i);
        const call = notice.getByTestId('supplier-phone');
        await expect(call).toContainText(supplierPhone);
        await expect(call).toHaveAttribute('href', `tel:${supplierPhone}`);
        await page.screenshot({ path: 'test-results/vendor-order-locked.png' });
    });

    test('the supplier is told why delivery was free, can reject with a reason, and the vendor sees it', async ({ page, request }) => {
        const { vendor, supplier, order } = await setup(request, '7302');
        await session(page, supplier, 'Supplier');
        await page.goto('/supplier/dashboard');

        // order card has Accept and Reject
        const reject = page.getByTestId('reject-order-card').first();
        await expect(reject).toBeVisible();

        // free delivery explained (open the full details)
        await page.getByRole('button', { name: /more/i }).first().click();
        await expect(page.getByTestId('free-delivery-notice')).toContainText(/Free delivery applied/);
        await expect(page.getByTestId('free-delivery-notice')).toContainText(/free-delivery minimum of ₹100/);
        await page.getByRole('button', { name: 'Close', exact: true }).last().click();

        // reject needs a reason
        await reject.click();
        const dialog = page.getByTestId('reject-dialog');
        await expect(dialog).toBeVisible();
        const confirm = dialog.getByRole('button', { name: 'Reject order' });
        await expect(confirm).toBeDisabled();
        await dialog.getByRole('textbox').fill('Out of stock until next week');
        await expect(confirm).toBeEnabled();
        await page.screenshot({ path: 'test-results/supplier-reject-dialog.png' });
        await confirm.click();
        await expect(page.getByTestId('reject-dialog')).toHaveCount(0);

        // stored, and the vendor is told
        const saved = await (await request.get(`${API_URL}/b2b-orders/${order._id}`, { headers: { Authorization: `Bearer ${vendor.token}` } })).json();
        expect(saved.status).toBe('REJECTED');
        expect(saved.rejection.reason).toBe('Out of stock until next week');
        const notes = await (await request.get(`${API_URL}/notifications?userId=${vendor.id}&role=vendor`, { headers: { Authorization: `Bearer ${vendor.token}` } })).json();
        expect(notes.some((n) => n.type === 'b2b_order_update' && /Out of stock until next week/.test(n.message))).toBe(true);

        // the vendor's order list shows the rejection and the reason
        const vendorPage = await page.context().newPage();
        await vendorPage.setViewportSize({ width: 412, height: 915 });
        await vendorPage.addInitScript(([u, t]) => {
            localStorage.setItem('token', t); localStorage.setItem('vendorToken', t);
            localStorage.setItem('user', JSON.stringify(u)); localStorage.setItem('vendorData', JSON.stringify(u)); localStorage.setItem('userRole', 'vendor');
        }, [vendor.user, vendor.token]);
        await vendorPage.goto('/vendor/material-orders');
        const rejected = vendorPage.getByTestId('order-rejected-notice').first();
        await expect(rejected).toContainText('Rejected by supplier');
        await expect(rejected).toContainText('Out of stock until next week');
        await expect(vendorPage.getByTestId('order-locked-notice')).toHaveCount(0);
    });
});

/* ====================================================================== */
/* 16. Normal delivery: earliest drop-off (admin controlled, default 3)    */
/* ====================================================================== */
test.describe('16. earliest drop-off for normal delivery', () => {
    const labelFor = (offset) => {
        const d = new Date(); d.setDate(d.getDate() + offset);
        const day = offset === 0 ? 'TODAY' : offset === 1 ? 'TOMORROW' : d.toLocaleDateString('en-US', { weekday: 'short' }).toUpperCase();
        return `${day}, ${d.toLocaleDateString('en-US', { month: 'short', day: 'numeric' })}`;
    };

    const openSlotPicker = async (page, request) => {
        const customer = await login(request, 'Customer', phone('8801'));
        const address = { type: 'Home', address: 'Samraat Amozon, Gangapur Rd, Nashik, Maharashtra - 422013', city: 'Nashik', pincode: '422013', location: { lat: 19.9975, lng: 73.7898 }, isDefault: true };
        const saved = await request.patch(`${API_URL}/auth/profile/update/${customer.id}`, { headers: { Authorization: `Bearer ${customer.token}` }, data: { addresses: [address], displayName: 'E2E Customer' } });
        expect(saved.ok(), await saved.text()).toBe(true);
        await session(page, { ...customer, user: { ...customer.user, ...(await saved.json()) } }, 'Customer');
        await page.goto('/user/home');
        await page.getByRole('button', { name: /essential/i }).first().click();
        await page.getByRole('button', { name: /schedule pickup/i }).click();
        await expect(page.getByText('Select Date').first()).toBeVisible();
    };

    const pickTomorrowAndFirstSlot = async (page) => {
        await page.getByText('Select Date').first().click();
        await page.getByRole('button', { name: labelFor(1), exact: true }).click();
        await page.getByText('Select Time').first().click();
        await page.getByRole('button', { name: /^07:00 AM - 09:00 AM$/ }).first().click();
    };

    test('default: the drop-off date is set 3 days after the pickup date, and earlier days cannot be chosen', async ({ page, request }) => {
        await openSlotPicker(page, request);
        await pickTomorrowAndFirstSlot(page);

        await expect(page.getByTestId('dropoff-rule')).toContainText('Earliest drop-off is 3 days after your pickup date');
        // pickup = tomorrow (+1)  ->  drop-off = +4
        await expect(page.getByText(labelFor(4), { exact: true }).first()).toBeVisible();

        // the drop-off list starts at +4; +2 and +3 (less than 3 days after pickup) are not offered
        await page.getByText(labelFor(4), { exact: true }).first().click();
        const options = page.locator('button.w-full.text-left').filter({ hasText: /^(TODAY|TOMORROW|[A-Z]{3}), / });
        const texts = (await options.allTextContents()).map((t) => t.trim());
        expect(texts).toContain(labelFor(4));
        expect(texts).not.toContain(labelFor(2));
        expect(texts).not.toContain(labelFor(3));
        await page.screenshot({ path: 'test-results/dropoff-default.png' });
    });

    test('when the admin changes it to 5 days, the customer app follows', async ({ page, request }) => {
        const set = await request.post(`${API_URL}/admin/config`, { headers: adminHeaders(), data: { key: 'normal_min_dropoff_days', value: 5 } });
        expect(set.ok(), await set.text()).toBe(true);
        try {
            await openSlotPicker(page, request);
            await pickTomorrowAndFirstSlot(page);
            await expect(page.getByTestId('dropoff-rule')).toContainText('Earliest drop-off is 5 days after your pickup date');
            await expect(page.getByText(labelFor(6), { exact: true }).first()).toBeVisible(); // +1 pickup +5
        } finally {
            await request.post(`${API_URL}/admin/config`, { headers: adminHeaders(), data: { key: 'normal_min_dropoff_days', value: 3 } });
        }
    });
});

/* ====================================================================== */
/* 10. Recurring supply orders                                             */
/* ====================================================================== */
test.describe('10. recurring supply orders', () => {
    const setupPlan = async (request, tag, frequency = 'Weekly') => {
        const vendor = await login(request, 'Vendor', phone('7401'));
        const supplierPhone = `9${String(Date.now()).slice(-5)}${tag}`.slice(0, 10);
        await login(request, 'Supplier', supplierPhone);
        await request.put(`${API_URL}/b2b-orders/admin/platform-fee-config`, { headers: adminHeaders(), data: { enabled: false, type: 'FLAT', value: 40 } });
        await mongoose.connect(MONGO_URL);
        const supplyId = new mongoose.Types.ObjectId();
        await mongoose.connection.collection('vendormastersupplies').insertOne({
            _id: supplyId, skuId: `SKU-REC-${uid()}`, categoryId: new mongoose.Types.ObjectId(), materialName: `Laundry Soap ${tag}`, quantity: '100 kg',
            wholesaleRate: 100, gst: 18, supplierId: `SUP-${supplierPhone.slice(-4)}`, serialNumber: Date.now() % 100000, isActive: 'y', approvalStatus: 'Approved',
            images: [], description: '', createdAt: new Date(), updatedAt: new Date(),
        });
        await mongoose.disconnect();
        const placed = await request.post(`${API_URL}/b2b-orders/place`, {
            headers: { Authorization: `Bearer ${vendor.token}` },
            data: { vendorId: vendor.id, items: [{ materialId: String(supplyId), name: 'Laundry Soap', quantity: 3, price: 1 }], pincode: '452001', city: 'Indore', shippingAddress: '1 Test Rd', recurring: { frequency } },
        });
        expect(placed.status(), await placed.text()).toBe(201);
        const body = await placed.json();
        expect(body.recurringPlan.frequency).toBe(frequency);
        return { vendor, plan: body.recurringPlan, order: body.orders[0], name: `Laundry Soap ${tag}` };
    };

    test('the vendor sees the repeat order, can pause, resume, change how often, and cancel it', async ({ page, request }) => {
        const { vendor, plan, name } = await setupPlan(request, '7501');
        await session(page, vendor, 'Vendor');

        // the order history links to Recurring Orders and marks the order that started it
        await page.goto('/vendor/material-orders');
        await expect(page.getByTestId('recurring-badge').first()).toContainText('Repeat order');
        await page.getByTestId('open-recurring').click();
        await expect(page).toHaveURL(/\/vendor\/recurring-orders/);

        const card = page.getByTestId('recurring-plan').filter({ hasText: name });
        await expect(card).toBeVisible();
        await expect(card.getByTestId('plan-frequency')).toHaveText('Every week');
        await expect(card.getByTestId('plan-status')).toHaveText('Active');
        await expect(card).toContainText('Qty: 3');
        await expect(card.getByTestId('plan-next')).toContainText('Next order:');
        await page.screenshot({ path: 'test-results/vendor-recurring-orders.png' });

        // pause -> nothing will be placed; resume -> active again
        await card.getByTestId('plan-pause').click();
        await expect(card.getByTestId('plan-status')).toHaveText('Paused');
        await expect(card.getByTestId('plan-next')).toContainText('No orders will be placed');
        await card.getByTestId('plan-resume').click();
        await expect(card.getByTestId('plan-status')).toHaveText('Active');

        // change how often: the server moves the next date
        const before = (await (await request.get(`${API_URL}/recurring-supply`, { headers: { Authorization: `Bearer ${vendor.token}` } })).json()).plans.find((p) => p._id === plan._id);
        await pick(card.getByTestId('plan-frequency-select'), 'Monthly');
        await expect(card.getByTestId('plan-frequency')).toHaveText('Every month');
        const afterChange = (await (await request.get(`${API_URL}/recurring-supply`, { headers: { Authorization: `Bearer ${vendor.token}` } })).json()).plans.find((p) => p._id === plan._id);
        expect(afterChange.frequency).toBe('Monthly');
        expect(new Date(afterChange.nextRunAt).getTime()).toBeGreaterThan(new Date(before.nextRunAt).getTime() + 15 * 86400000);

        // cancel asks first, then removes it
        await card.getByTestId('plan-cancel').click();
        await page.getByRole('button', { name: 'Confirm', exact: true }).click();
        await expect(page.getByTestId('recurring-plan').filter({ hasText: name })).toHaveCount(0);
        await expect(page.getByTestId('recurring-empty')).toBeVisible();
        const stored = (await (await request.get(`${API_URL}/recurring-supply`, { headers: { Authorization: `Bearer ${vendor.token}` } })).json()).plans;
        expect(stored.find((p) => p._id === plan._id)).toBeUndefined();
    });

    test('another vendor cannot see or change it', async ({ request }) => {
        const { plan } = await setupPlan(request, '7502');
        const other = await login(request, 'Vendor', phone('7402'));
        const list = await (await request.get(`${API_URL}/recurring-supply`, { headers: { Authorization: `Bearer ${other.token}` } })).json();
        expect(list.plans.find((p) => p._id === plan._id)).toBeUndefined();
        const patch = await request.patch(`${API_URL}/recurring-supply/${plan._id}`, { headers: { Authorization: `Bearer ${other.token}` }, data: { status: 'Paused' } });
        expect(patch.status()).toBe(404);
    });
});
