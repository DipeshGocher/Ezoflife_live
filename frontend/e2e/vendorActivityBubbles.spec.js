import { test, expect } from '@playwright/test';
import jwt from 'jsonwebtoken';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

/**
 * Vendor home page order-activity bubbles, in a real browser (separate from the red support bubbles):
 *  Available    a bubble per new order; gone when it is accepted
 *  In Progress  count of orders not opened yet (1, 2, 3...); View order clears that order's bubble
 *  Completed    a bubble when an order finishes; tapping the section clears it
 */
const mongoose = createRequire(fileURLToPath(new URL('../../backend/package.json', import.meta.url)))('mongoose');
const API_URL = process.env.E2E_API_URL || 'http://127.0.0.1:5099/api';
const MONGO_URL = `mongodb://127.0.0.1:${process.env.E2E_MONGO_PORT || 27099}/ezoflife_e2e`;
const SECRET = process.env.JWT_SECRET || 'e2e_secret_key';
const adminHeaders = () => ({ Authorization: `Bearer ${jwt.sign({ id: '6a7d56c980a151d5ad8b17d0', role: 'Admin', phone: '0000000000' }, SECRET, { expiresIn: '30m' })}` });
const phone = (suffix) => `9${String(Date.now()).slice(-5)}${suffix}`.slice(0, 10);

const login = async (request, role, phoneNumber) => {
    await request.post(`${API_URL}/auth/request-otp`, { data: { phone: phoneNumber, role, channel: 'SMS' } });
    const res = await request.post(`${API_URL}/auth/verify-otp`, { data: { phone: phoneNumber, otp: '123456' } });
    const body = await res.json();
    const done = await request.patch(`${API_URL}/auth/profile/update/${body.user._id}`, { headers: adminHeaders(), data: { status: 'approved', isProfileComplete: true, displayName: `Activity ${role}` } });
    return { id: body.user._id, token: body.token, user: await done.json() };
};

const seedOrders = async (customer, vendor, specs) => {
    await mongoose.connect(MONGO_URL);
    const ids = [];
    for (const [label, status] of specs) {
        const _id = new mongoose.Types.ObjectId();
        ids.push(String(_id));
        await mongoose.connection.collection('orders').insertOne({
            _id, orderId: label, customer: new mongoose.Types.ObjectId(customer.id), vendor: new mongoose.Types.ObjectId(vendor.id), status, totalAmount: 250,
            items: [{ name: 'Shirt', quantity: 1 }], createdAt: new Date(), updatedAt: new Date(),
        });
    }
    await mongoose.disconnect();
    return ids;
};

const setStatus = async (id, status) => {
    await mongoose.connect(MONGO_URL);
    await mongoose.connection.collection('orders').updateOne({ _id: new mongoose.Types.ObjectId(id) }, { $set: { status, updatedAt: new Date() } });
    await mongoose.disconnect();
};

const asVendor = (page, v) => page.setViewportSize({ width: 412, height: 915 }).then(() => page.addInitScript(([u, t]) => {
    localStorage.setItem('token', t); localStorage.setItem('vendorToken', t); localStorage.setItem('user', JSON.stringify(u));
    localStorage.setItem('userData', JSON.stringify(u)); localStorage.setItem('vendorData', JSON.stringify(u)); localStorage.setItem('userRole', 'vendor');
}, [v.user, v.token]));

const tab = (page, name) => page.getByRole('button', { name: new RegExp(`^${name}`, 'i') });
const activity = (page, name) => tab(page, name).locator('[data-testid="notification-bubble"][data-tone="activity"]');
// the vendor sees a dot; how many it stands for is in its accessible label ("3 orders you have not opened yet")

test.describe('vendor home page: order-activity bubbles', () => {
    test('In Progress counts unopened orders, View order clears one at a time; Completed clears when tapped', async ({ page, request }) => {
        const vendor = await login(request, 'Vendor', phone('7701'));
        const customer = await login(request, 'Customer', phone('7702'));
        const [p1, p2, p3] = await seedOrders(customer, vendor, [['ACT-P1', 'PROCESSING'], ['ACT-P2', 'READY_FOR_DISPATCH'], ['ACT-P3', 'IN_TRANSIT']]);
        await seedOrders(customer, vendor, [['ACT-OLD-DONE', 'DELIVERED']]);

        await asVendor(page, vendor);
        await page.goto('/vendor/dashboard');
        await expect(tab(page, 'In Progress')).toBeVisible();

        // three accepted orders, none opened: the tab counts 3; the order that was already finished makes no bubble
        await expect(activity(page, 'In Progress')).toHaveAttribute('aria-label', /^3 /);
        await expect(activity(page, 'In Progress')).toHaveAttribute('data-dot', 'true');
        await expect(activity(page, 'In Progress')).toHaveText('');
        await expect(activity(page, 'Completed')).toHaveCount(0);
        await expect(activity(page, 'Available')).toHaveCount(0);

        await tab(page, 'In Progress').click();
        const views = page.getByRole('button', { name: /view order/i });
        await expect(views).toHaveCount(3);
        for (let i = 0; i < 3; i += 1) await expect(views.nth(i).getByTestId('notification-bubble')).toBeVisible();
        await page.screenshot({ path: 'test-results/vendor-activity-inprogress.png' });

        // looking is not enough: switching tabs does not clear anything
        await tab(page, 'Completed').click();
        await tab(page, 'In Progress').click();
        await expect(activity(page, 'In Progress')).toHaveAttribute('aria-label', /^3 /);

        // opening one order takes it off; the count falls to 2
        await views.first().click();
        await expect(page).toHaveURL(/\/vendor\/order\//);
        const openedFirst = page.url().split('/').pop();
        await page.goto('/vendor/dashboard');
        await tab(page, 'In Progress').click();
        await expect(activity(page, 'In Progress')).toHaveAttribute('aria-label', /^2 /);

        // opening another order by its link (not from the list) also counts
        const another = [p1, p2, p3].find((id) => id !== openedFirst);
        await page.goto(`/vendor/order/${another}`);
        await page.goto('/vendor/dashboard');
        await expect(activity(page, 'In Progress')).toHaveAttribute('aria-label', /^1 /);

        // the last one
        await tab(page, 'In Progress').click();
        // (the only card that still carries a bubble)
        await page.getByRole('button', { name: /view order/i }).filter({ has: page.getByTestId('notification-bubble') }).click();
        await page.goto('/vendor/dashboard');
        await expect(activity(page, 'In Progress')).toHaveCount(0);

        // an order finishes: Completed gets a bubble; tapping the section clears it, for good
        await setStatus(p1, 'DELIVERED');
        await page.reload();
        await expect(activity(page, 'Completed')).toHaveAttribute('aria-label', /^1 /);
        await expect(activity(page, 'In Progress')).toHaveCount(0);
        await page.screenshot({ path: 'test-results/vendor-activity-completed.png' });
        await tab(page, 'Completed').click();
        await expect(activity(page, 'Completed')).toHaveCount(0);
        await page.reload();
        await expect(activity(page, 'Completed')).toHaveCount(0);
        expect(p2).toBeTruthy();
    });
});
