import { test, expect } from '@playwright/test';
import jwt from 'jsonwebtoken';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

/**
 * Client item 9 in a real browser.
 *  - the vendor and the customer get a bubble (on the section and on the exact order) when support answers
 *  - the admin bubble counts down the moment the admin replies or changes the status (not 15 seconds later)
 */
const mongoose = createRequire(fileURLToPath(new URL('../../backend/package.json', import.meta.url)))('mongoose');
const API_URL = process.env.E2E_API_URL || 'http://127.0.0.1:5099/api';
const MONGO_URL = `mongodb://127.0.0.1:${process.env.E2E_MONGO_PORT || 27099}/ezoflife_e2e`;
const SECRET = process.env.JWT_SECRET || 'e2e_secret_key';
const ADMIN_ID = '6a7d56c980a151d5ad8b17d0';
const adminToken = () => jwt.sign({ id: ADMIN_ID, role: 'Admin', phone: '0000000000' }, SECRET, { expiresIn: '30m' });
const adminHeaders = () => ({ Authorization: `Bearer ${adminToken()}` });
const phone = (suffix) => `9${String(Date.now()).slice(-5)}${suffix}`.slice(0, 10);

const login = async (request, role, phoneNumber) => {
    await request.post(`${API_URL}/auth/request-otp`, { data: { phone: phoneNumber, role, channel: 'SMS' } });
    const res = await request.post(`${API_URL}/auth/verify-otp`, { data: { phone: phoneNumber, otp: '123456' } });
    const body = await res.json();
    const id = body.user._id;
    const done = await request.patch(`${API_URL}/auth/profile/update/${id}`, { headers: adminHeaders(), data: { status: 'approved', isProfileComplete: true, displayName: `Bubble ${role}` } });
    return { id, token: body.token, user: await done.json() };
};

const seedOrder = async (customer, vendor, label, status) => {
    await mongoose.connect(MONGO_URL);
    const _id = new mongoose.Types.ObjectId();
    await mongoose.connection.collection('orders').insertOne({
        _id, orderId: label, customer: new mongoose.Types.ObjectId(customer.id), vendor: new mongoose.Types.ObjectId(vendor.id), status, totalAmount: 250,
        items: [{ name: 'Shirt', quantity: 2 }], createdAt: new Date(), updatedAt: new Date(),
    });
    await mongoose.disconnect();
    return String(_id);
};

const openTicket = async (request, who, orderId, subject) => {
    const res = await request.post(`${API_URL}/tickets`, { headers: { Authorization: `Bearer ${who.token}` }, data: { order: orderId, subject, category: 'Others', message: 'Need help please' } });
    expect(res.ok(), await res.text()).toBe(true);
    return (await res.json())._id;
};

const asVendor = (page, v) => page.setViewportSize({ width: 412, height: 915 }).then(() => page.addInitScript(([u, t]) => {
    localStorage.setItem('token', t); localStorage.setItem('vendorToken', t); localStorage.setItem('user', JSON.stringify(u));
    localStorage.setItem('userData', JSON.stringify(u)); localStorage.setItem('vendorData', JSON.stringify(u)); localStorage.setItem('userRole', 'vendor');
}, [v.user, v.token]));

const adminCount = async (request) => (await (await request.get(`${API_URL}/admin/sidebar-counts`, { headers: adminHeaders() })).json()).supportTickets;

test.describe('9. admin: the bubble counts down at once', () => {
    test.use({ viewport: { width: 1400, height: 900 } });

    const signInAdmin = async (page) => {
        await page.goto('/admin/login');
        await page.evaluate(({ token }) => {
            localStorage.setItem('adminAuth', 'true'); localStorage.setItem('adminToken', token);
            localStorage.setItem('adminData', JSON.stringify({ _id: '6a7d56c980a151d5ad8b17d0', role: 'Admin' }));
            localStorage.setItem('token', token); localStorage.setItem('userRole', 'admin');
        }, { token: adminToken() });
    };

    test('replying and resolving take the bubble down on the ticket, on the tab and in the sidebar, without waiting for the next poll', async ({ page, request }) => {
        const vendor = await login(request, 'Vendor', phone('9101'));
        const customer = await login(request, 'Customer', phone('9102'));
        const orderA = await seedOrder(customer, vendor, 'BUB-A', 'PROCESSING');
        const orderB = await seedOrder(customer, vendor, 'BUB-B', 'PROCESSING');
        const before = await adminCount(request);
        await openTicket(request, vendor, orderA, 'Ticket A about order');
        await openTicket(request, vendor, orderB, 'Ticket B about order');
        expect(await adminCount(request)).toBe(before + 2);

        await signInAdmin(page);
        await page.goto('/admin/help-desk?activeTab=Vendor');
        const rows = page.getByTestId('needs-reply');
        await expect(rows).toHaveCount(2);
        const tabBubble = page.getByRole('button', { name: /Vendor Issues/i }).getByTestId('notification-bubble');
        await expect(tabBubble).toHaveText('2');
        await page.screenshot({ path: 'test-results/admin-helpdesk-bubbles.png' });

        // reply to the open ticket: its bubble goes, and the sidebar asks for fresh counts right away
        const refreshed = page.waitForResponse((r) => r.url().includes('/admin/sidebar-counts') && r.request().method() === 'GET', { timeout: 5000 });
        await page.getByPlaceholder('ENTER MESSAGE...').fill('We are looking into it');
        await page.getByPlaceholder('ENTER MESSAGE...').press('Enter');
        const counts = await (await refreshed).json();
        expect(counts.supportTickets).toBe(before + 1);
        await expect(rows).toHaveCount(1);
        await expect(tabBubble).toHaveText('1');

        // resolve the other one: everything is settled
        await rows.first().click();
        const refreshed2 = page.waitForResponse((r) => r.url().includes('/admin/sidebar-counts') && r.request().method() === 'GET', { timeout: 5000 });
        await page.getByRole('button', { name: /resolve ticket/i }).click();
        expect((await (await refreshed2).json()).supportTickets).toBe(before);
        await expect(rows).toHaveCount(0);
        await expect(tabBubble).toHaveCount(0);
    });
});

test.describe('9. vendor: bubble on the section and on the exact order', () => {
    test('support replies -> bubble on In Progress and on that order; the vendor replying clears it', async ({ page, request }) => {
        const vendor = await login(request, 'Vendor', phone('9201'));
        const customer = await login(request, 'Customer', phone('9202'));
        const inProgress = await seedOrder(customer, vendor, 'BUB-INP', 'PROCESSING');
        const done = await seedOrder(customer, vendor, 'BUB-DONE', 'DELIVERED');
        const t1 = await openTicket(request, vendor, inProgress, 'Problem with in-progress order');
        await openTicket(request, vendor, done, 'Problem with finished order');

        // nothing yet: support has not answered
        await asVendor(page, vendor);
        await page.goto('/vendor/dashboard');
        await expect(page.getByRole('button', { name: /^In Progress/i })).toBeVisible();
        await expect(page.locator('[data-testid="notification-bubble"][data-tone="support"]')).toHaveCount(0);

        // support answers the in-progress order only
        const answer = await request.post(`${API_URL}/tickets/${t1}/messages`, { headers: adminHeaders(), data: { message: 'Please send a photo' } });
        expect(answer.ok(), await answer.text()).toBe(true);
        await page.reload();
        const inProgressTab = page.getByRole('button', { name: /^In Progress/i });
        await expect(inProgressTab.locator('[data-testid="notification-bubble"][data-tone="support"]')).toHaveText('1');
        await expect(page.getByRole('button', { name: /^Completed/i }).locator('[data-testid="notification-bubble"][data-tone="support"]')).toHaveCount(0);
        await expect(page.getByRole('button', { name: /^Available/i }).locator('[data-testid="notification-bubble"][data-tone="support"]')).toHaveCount(0);

        // opening the section shows the bubble on the exact order
        await inProgressTab.click();
        await expect(page.getByRole('button', { name: /Contact support \(support replied\)/i })).toBeVisible();
        await page.screenshot({ path: 'test-results/vendor-bubble.png' });

        // looking at it does not clear it
        await page.reload();
        await expect(page.getByRole('button', { name: /^In Progress/i }).locator('[data-testid="notification-bubble"][data-tone="support"]')).toHaveText('1');

        // the vendor answering does
        const reply = await request.post(`${API_URL}/tickets/${t1}/messages`, { headers: { Authorization: `Bearer ${vendor.token}` }, data: { message: 'Photo sent' } });
        expect(reply.ok()).toBe(true);
        await page.reload();
        await expect(page.locator('[data-testid="notification-bubble"][data-tone="support"]')).toHaveCount(0);
    });
});

test.describe('9. customer: same logic as the vendor', () => {
    test('support replies -> bubble on the Active tab, on that order and in the bottom navigation; resolving clears it', async ({ page, request }) => {
        const vendor = await login(request, 'Vendor', phone('9301'));
        const customer = await login(request, 'Customer', phone('9302'));
        const active = await seedOrder(customer, vendor, 'CUS-ACT', 'PROCESSING');
        const t = await openTicket(request, customer, active, 'Where is my order');
        await request.post(`${API_URL}/tickets/${t}/messages`, { headers: adminHeaders(), data: { message: 'It is on the way' } });

        await page.setViewportSize({ width: 412, height: 915 });
        await page.addInitScript(([u, tk]) => {
            const full = { ...u, isProfileComplete: true, status: 'approved' };
            localStorage.setItem('token', tk); localStorage.setItem('user', JSON.stringify(full)); localStorage.setItem('userData', JSON.stringify(full)); localStorage.setItem('userRole', 'customer');
        }, [customer.user, customer.token]);
        await page.goto('/user/orders');
        // the customer gets a plain dot, never a number
        const activeDot = page.getByRole('button', { name: /^Active/i }).getByTestId('notification-bubble');
        await expect(activeDot).toHaveAttribute('data-dot', 'true');
        await expect(activeDot).toHaveText('');
        const navDot = page.locator('[data-bottom-navigation]').getByTestId('notification-bubble');
        await expect(navDot).toHaveAttribute('data-dot', 'true');
        await expect(navDot).toHaveText('');
        await expect(page.getByRole('button', { name: /Chat \(support replied\)/i })).toBeVisible();
        await page.screenshot({ path: 'test-results/customer-bubble.png' });

        // opening the chat once settles the dot, everywhere (tab, order, bottom navigation)
        await page.getByRole('button', { name: /Chat \(support replied\)/i }).click();
        await expect(page).toHaveURL(/\/user\/chat\//);
        await expect(page.locator('[data-bottom-navigation]').getByTestId('notification-bubble')).toHaveCount(0, { timeout: 10000 });
        await page.goto('/user/orders');
        await expect(page.getByTestId('notification-bubble')).toHaveCount(0);
        await page.screenshot({ path: 'test-results/customer-dot-settled.png' });

        // support writes again: the dot is back, so the customer knows there is a new reply
        await request.post(`${API_URL}/tickets/${t}/messages`, { headers: adminHeaders(), data: { message: 'One more thing: please check your email' } });
        await page.reload();
        await expect(page.getByRole('button', { name: /^Active/i }).getByTestId('notification-bubble')).toHaveAttribute('data-dot', 'true');
        await expect(page.locator('[data-bottom-navigation]').getByTestId('notification-bubble')).toHaveCount(1);

        // and opening the chat settles it again
        await page.getByRole('button', { name: /Chat \(support replied\)/i }).click();
        await expect(page.locator('[data-bottom-navigation]').getByTestId('notification-bubble')).toHaveCount(0, { timeout: 10000 });

        // a reply that arrives while the chat is open is seen at once: no dot is left behind
        await expect(page).toHaveURL(/\/user\/chat\//);
        await request.post(`${API_URL}/tickets/${t}/messages`, { headers: adminHeaders(), data: { message: 'Live reply while you are reading' } });
        await expect(page.getByText('Live reply while you are reading').first()).toBeVisible({ timeout: 15000 });
        await page.waitForTimeout(2500);
        await expect(page.locator('[data-bottom-navigation]').getByTestId('notification-bubble')).toHaveCount(0);

        // a status change from support raises it once more; resolving clears it for good
        await request.patch(`${API_URL}/tickets/admin/${t}/status`, { headers: adminHeaders(), data: { status: 'Open' } });
        await page.goto('/user/orders');
        await expect(page.getByRole('button', { name: /^Active/i }).getByTestId('notification-bubble')).toHaveCount(1);
        await request.patch(`${API_URL}/tickets/admin/${t}/status`, { headers: adminHeaders(), data: { status: 'Resolved' } });
        await page.reload();
        await expect(page.getByTestId('notification-bubble')).toHaveCount(0);
    });
});
