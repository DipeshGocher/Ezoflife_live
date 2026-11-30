import { test, expect } from '@playwright/test';
import jwt from 'jsonwebtoken';

/**
 * Login must be quick and must never leave a silent, endless spinner.
 *
 *  - every role (customer, vendor, supplier, admin) logs in through the real screens, and we record how long it takes
 *  - a slow server shows a clear "waking up" notice instead of a silent spinner, and the login still completes
 *  - a server error (502) while asking for the OTP is retried automatically and the person never notices
 *  - tapping a vendor/supplier button repeatedly sends one request, not many
 */
const API_URL = process.env.E2E_API_URL || 'http://127.0.0.1:5099/api';
const SECRET = process.env.JWT_SECRET || 'e2e_secret_key';
const adminHeaders = () => ({ Authorization: `Bearer ${jwt.sign({ id: '6a7d56c980a151d5ad8b17d0', role: 'Admin', phone: '0000000000' }, SECRET, { expiresIn: '30m' })}` });
const ADMIN_PHONE = '9990009999'; // the fixture admin the e2e stack creates
const newPhone = (tail) => `9${String(Date.now()).slice(-5)}${tail}`.slice(0, 10);

/** Create an approved account so the login screens have someone to log in. */
const account = async (request, role, phone) => {
    await request.post(`${API_URL}/auth/request-otp`, { data: { phone, role, channel: 'SMS' } });
    const res = await request.post(`${API_URL}/auth/verify-otp`, { data: { phone, otp: '123456' } });
    const id = (await res.json()).user._id;
    const done = await request.patch(`${API_URL}/auth/profile/update/${id}`, {
        headers: adminHeaders(),
        data: { status: 'approved', isProfileComplete: true, displayName: `Speed ${role}`, address: '1 Test Rd, Nashik', addresses: [{ type: 'Home', address: '1 Test Rd, Nashik', city: 'Nashik', pincode: '422013', location: { lat: 19.9975, lng: 73.7898 }, isDefault: true }] },
    });
    expect(done.ok()).toBe(true);
    return phone;
};

const enterOtp = async (page) => {
    const first = page.locator('input').first();
    await first.waitFor();
    await first.click();
    await page.keyboard.type('123456', { delay: 30 });
    // the customer and admin screens verify by themselves; the vendor and supplier screens have a button
    const verify = page.getByRole('button', { name: /verify/i });
    if (await verify.count()) await verify.first().click();
};

test.use({ viewport: { width: 412, height: 915 } });

const timings = [];
test.afterAll(() => { console.log('LOGIN TIMINGS (ms from typing the number to landing inside the app):', JSON.stringify(timings)); });

test.describe('every role logs in through the real screens', () => {
    test('customer', async ({ page, request }) => {
        const phone = await account(request, 'Customer', newPhone('1101'));
        await page.goto('/user/auth');
        const started = Date.now();
        await page.locator('input[type="tel"]').first().fill(phone);
        await page.waitForURL(/\/user\/otp/);
        await enterOtp(page);
        await page.waitForURL(/\/user\/(home|profile\/create)/, { timeout: 30000 });
        timings.push({ role: 'customer', ms: Date.now() - started });
    });

    test('vendor', async ({ page, request }) => {
        const phone = await account(request, 'Vendor', newPhone('1102'));
        await page.goto('/vendor/auth');
        const started = Date.now();
        await page.locator('input[type="tel"]').first().fill(phone);
        await page.getByRole('button', { name: /request otp/i }).click();
        await page.waitForURL(/\/vendor\/otp/);
        await enterOtp(page);
        await page.waitForURL(/\/vendor\/(dashboard|approval-pending|register|upload-documents)/, { timeout: 30000 });
        timings.push({ role: 'vendor', ms: Date.now() - started });
    });

    test('supplier', async ({ page, request }) => {
        const phone = await account(request, 'Supplier', newPhone('1103'));
        await page.goto('/supplier/auth');
        const started = Date.now();
        await page.locator('input[type="tel"]').first().fill(phone);
        await page.getByRole('button', { name: /authenticate source/i }).click();
        await page.waitForURL(/\/supplier\/otp/);
        await enterOtp(page);
        await page.waitForURL(/\/supplier\/dashboard/, { timeout: 30000 });
        timings.push({ role: 'supplier', ms: Date.now() - started });
    });

    test('admin', async ({ page }) => {
        await page.goto('/admin/login');
        const started = Date.now();
        await page.locator('input[type="tel"]').first().fill(ADMIN_PHONE);
        await page.waitForURL(/\/admin\/otp/);
        await enterOtp(page);
        await page.waitForURL(/\/admin\/dashboard/, { timeout: 30000 });
        timings.push({ role: 'admin', ms: Date.now() - started });
    });
});

test.describe('a slow or failing server never leaves a silent spinner', () => {
    test('customer: when the server is slow a clear notice appears, and the login still completes', async ({ page, request }) => {
        const phone = await account(request, 'Customer', newPhone('1201'));
        let calls = 0;
        await page.route('**/auth/request-otp', async (route) => { calls += 1; await new Promise((r) => setTimeout(r, 6500)); await route.continue(); });
        await page.goto('/user/auth');
        await page.locator('input[type="tel"]').first().fill(phone);
        await expect(page.getByTestId('server-waking')).toBeVisible({ timeout: 8000 });
        await expect(page.getByTestId('server-waking')).toContainText(/waking up the server/i);
        await page.screenshot({ path: 'test-results/login-server-waking.png' });
        await page.waitForURL(/\/user\/otp/, { timeout: 20000 });
        await expect(page.getByTestId('server-waking')).toHaveCount(0);
        expect(calls).toBe(1);
        await enterOtp(page);
        await page.waitForURL(/\/user\/(home|profile\/create)/, { timeout: 30000 });
    });

    test('admin: a 502 from the server is retried automatically and the OTP page still opens', async ({ page }) => {
        let calls = 0;
        await page.route('**/auth/request-otp', async (route) => {
            calls += 1;
            if (calls === 1) return route.fulfill({ status: 502, contentType: 'text/html', body: '<html>Bad gateway</html>' });
            return route.continue();
        });
        await page.goto('/admin/login');
        await page.locator('input[type="tel"]').first().fill(ADMIN_PHONE);
        await page.waitForURL(/\/admin\/otp/, { timeout: 20000 });
        expect(calls).toBe(2);
    });

    test('customer: after a real failure the number can be tried again with one tap', async ({ page, request }) => {
        const phone = await account(request, 'Customer', newPhone('1202'));
        let calls = 0;
        await page.route('**/auth/request-otp', async (route) => {
            calls += 1;
            if (calls === 1) return route.fulfill({ status: 500, contentType: 'application/json', body: JSON.stringify({ message: 'Internal server error' }) });
            return route.continue();
        });
        await page.goto('/user/auth');
        await page.locator('input[type="tel"]').first().fill(phone);
        await expect(page.getByText('Internal server error')).toBeVisible();
        await page.getByTestId('retry-otp').click();
        await page.waitForURL(/\/user\/otp/, { timeout: 20000 });
    });

    test('vendor: tapping Request OTP many times sends one request and shows that it is working', async ({ page, request }) => {
        const phone = await account(request, 'Vendor', newPhone('1203'));
        let calls = 0;
        await page.route('**/auth/request-otp', async (route) => { calls += 1; await new Promise((r) => setTimeout(r, 2500)); await route.continue(); });
        await page.goto('/vendor/auth');
        await page.locator('input[type="tel"]').first().fill(phone);
        const button = page.getByRole('button', { name: /request otp/i });
        await button.click();
        await expect(page.getByRole('button', { name: /sending/i })).toBeDisabled();
        await page.getByRole('button', { name: /sending/i }).click({ force: true }).catch(() => {});
        await page.getByRole('button', { name: /sending/i }).click({ force: true }).catch(() => {});
        await page.waitForURL(/\/vendor\/otp/, { timeout: 20000 });
        expect(calls).toBe(1);
    });

    test('the app wakes the server as soon as it opens (health check on start-up)', async ({ page }) => {
        const seen = [];
        page.on('request', (r) => { if (/\/api\/health/.test(r.url())) seen.push(r.url()); });
        await page.goto('/user/auth');
        await expect.poll(() => seen.length, { timeout: 10000 }).toBeGreaterThan(0);
        expect(seen[0]).toMatch(/deep=1/);
    });
});
