import { test, expect } from '@playwright/test';
import { pick } from './pick.js';
import jwt from 'jsonwebtoken';

/**
 * Client items 16 and 17 in a real browser against the real backend.
 *
 *  16  the drop-off date picked on the home page must survive to the cart (the cart used to overwrite it with
 *      "pickup + the service's completion time", which ignored the admin's minimum days)
 *  17  express delivery rules per service type: the Iron example (pickup before 1 PM -> same day from 6 PM,
 *      otherwise next day from 9 AM), a service type with express switched off, and the admin screen
 */

const API_URL = process.env.E2E_API_URL || 'http://127.0.0.1:5099/api';
const SECRET = process.env.JWT_SECRET || 'e2e_secret_key';
const ADMIN_ID = '6a7d56c980a151d5ad8b17d0';
const adminToken = () => jwt.sign({ id: ADMIN_ID, role: 'Admin', phone: '0000000000' }, SECRET, { expiresIn: '30m' });
const adminHeaders = () => ({ Authorization: `Bearer ${adminToken()}` });
const uid = () => `${Date.now()}${Math.floor(Math.random() * 1000)}`;
const phone = (suffix) => `9${String(Date.now()).slice(-5)}${suffix}`.slice(0, 10);
const RULES_KEY = 'express_delivery_rules';

const labelFor = (offset) => {
    const d = new Date(); d.setDate(d.getDate() + offset);
    const day = offset === 0 ? 'TODAY' : offset === 1 ? 'TOMORROW' : d.toLocaleDateString('en-US', { weekday: 'short' }).toUpperCase();
    return `${day}, ${d.toLocaleDateString('en-US', { month: 'short', day: 'numeric' })}`;
};

const setConfig = async (request, key, value) => {
    const res = await request.post(`${API_URL}/admin/config`, { headers: adminHeaders(), data: { key, value } });
    expect(res.ok(), await res.text()).toBe(true);
};

const login = async (request, role, phoneNumber) => {
    await request.post(`${API_URL}/auth/request-otp`, { data: { phone: phoneNumber, role, channel: 'SMS' } });
    const res = await request.post(`${API_URL}/auth/verify-otp`, { data: { phone: phoneNumber, otp: '123456' } });
    const body = await res.json();
    const id = body.user?._id || body.user?.id;
    const activated = await request.patch(`${API_URL}/auth/profile/update/${id}`, { headers: adminHeaders(), data: { status: 'approved', isProfileComplete: true } });
    expect(activated.ok()).toBe(true);
    return { id, token: body.token, user: await activated.json() };
};

const customerWithAddress = async (request, suffix) => {
    const customer = await login(request, 'Customer', phone(suffix));
    const address = { type: 'Home', address: 'Samraat Amozon, Gangapur Rd, Nashik, Maharashtra - 422013', city: 'Nashik', pincode: '422013', location: { lat: 19.9975, lng: 73.7898 }, isDefault: true };
    const saved = await request.patch(`${API_URL}/auth/profile/update/${customer.id}`, { headers: { Authorization: `Bearer ${customer.token}` }, data: { addresses: [address], displayName: 'E2E Customer' } });
    expect(saved.ok(), await saved.text()).toBe(true);
    return { ...customer, user: { ...customer.user, ...(await saved.json()) }, address };
};

/** A master service in its own category, so a rule for that category name matches only this service. */
const seedService = async (request, { name, subCategory, completionTime = 2 }) => {
    const cat = await (await request.post(`${API_URL}/categories`, { headers: adminHeaders(), data: { mainCategory: 'E2E Laundry', subCategory, isActive: true } })).json();
    const categoryId = cat._id || cat.category?._id || cat.data?._id;
    const svc = await (await request.post(`${API_URL}/master-services`, {
        headers: adminHeaders(),
        data: { itemName: name, categoryId, basePrice: 60, discountedPrice: 60, unit: 'per_item', gst: 5, completionTime, isActive: true },
    })).json();
    return svc._id ? svc : (svc.service || svc.data);
};

const asCustomer = (page, customer, extraStorage = {}) =>
    page.setViewportSize({ width: 412, height: 915 }).then(() => page.addInitScript(([u, t, storage]) => {
        localStorage.setItem('token', t);
        localStorage.setItem('user', JSON.stringify(u));
        localStorage.setItem('userData', JSON.stringify(u));
        localStorage.setItem('userRole', 'customer');
        Object.entries(storage).forEach(([k, v]) => localStorage.setItem(k, typeof v === 'string' ? v : JSON.stringify(v)));
    }, [customer.user, customer.token, extraStorage]));

/* ====================================================================== */
test.describe('16. the cart keeps the drop-off chosen on the home page', () => {
    test('a valid drop-off (pickup + 3 days) is still the drop-off in the cart', async ({ page, request }) => {
        const svc = await seedService(request, { name: `E2E Press ${uid()}`, subCategory: `Cart ${uid()}` });
        const customer = await customerWithAddress(request, '9101');
        await asCustomer(page, customer, {
            cart_quantities: { [svc._id]: 1 }, selected_tier: 'Essential', is_express: 'false',
            pickup_date: labelFor(1), pickup_time: '07:00 AM - 09:00 AM',
            delivery_date: labelFor(4), delivery_time: '07:00 AM - 09:00 AM',
            pickup_address: customer.address, drop_address: customer.address,
        });
        await page.goto('/user/cart');
        await expect(page.getByTestId('cart-pickup-slot')).toContainText(labelFor(1));
        // before the fix this was reset to pickup + the service's completion time (2) = +3
        await expect(page.getByTestId('cart-drop-slot')).toContainText(labelFor(4));
        await page.screenshot({ path: 'test-results/cart-dropoff-kept.png' });
    });

    test('a drop-off that is too early (an old saved choice) is corrected to the earliest allowed', async ({ page, request }) => {
        const svc = await seedService(request, { name: `E2E Press ${uid()}`, subCategory: `Cart ${uid()}`, completionTime: 1 });
        const customer = await customerWithAddress(request, '9102');
        await asCustomer(page, customer, {
            cart_quantities: { [svc._id]: 1 }, selected_tier: 'Essential', is_express: 'false',
            pickup_date: labelFor(1), pickup_time: '09:00 AM - 11:00 AM',
            delivery_date: labelFor(2), delivery_time: '09:00 AM - 11:00 AM',
            pickup_address: customer.address, drop_address: customer.address,
        });
        await page.goto('/user/cart');
        await expect(page.getByTestId('cart-drop-slot')).toContainText(labelFor(4));
    });

    test('the cart follows the admin\'s number of days', async ({ page, request }) => {
        await setConfig(request, 'normal_min_dropoff_days', 5);
        try {
            const svc = await seedService(request, { name: `E2E Press ${uid()}`, subCategory: `Cart ${uid()}`, completionTime: 1 });
            const customer = await customerWithAddress(request, '9103');
            await asCustomer(page, customer, {
                cart_quantities: { [svc._id]: 1 }, selected_tier: 'Essential', is_express: 'false',
                pickup_date: labelFor(1), pickup_time: '09:00 AM - 11:00 AM',
                delivery_date: labelFor(4), delivery_time: '09:00 AM - 11:00 AM',
                pickup_address: customer.address, drop_address: customer.address,
            });
            await page.goto('/user/cart');
            await expect(page.getByTestId('cart-drop-slot')).toContainText(labelFor(6));
        } finally { await setConfig(request, 'normal_min_dropoff_days', 3); }
    });
});

/* ====================================================================== */
test.describe('17. express delivery rules (customer app)', () => {
    const IRON = { serviceType: '', enabled: true, cutoffTime: '13:00', daysBeforeCutoff: 0, timeBeforeCutoff: '18:00', daysAfterCutoff: 1, timeAfterCutoff: '09:00' };

    const openExpressPicker = async (page, request, { serviceType, suffix, rule = {} }) => {
        const sub = `Iron ${uid()}`;
        const svc = await seedService(request, { name: `E2E Shirt Press ${uid()}`, subCategory: sub });
        await setConfig(request, RULES_KEY, [{ ...IRON, serviceType: serviceType ?? sub, ...rule }]);
        const customer = await customerWithAddress(request, suffix);
        await asCustomer(page, customer, { cart_quantities: { [svc._id]: 1 }, selected_tier: 'Essential', pickup_address: customer.address, drop_address: customer.address });
        await page.goto('/user/home');
        await page.getByRole('button', { name: /schedule pickup/i }).click();
        await expect(page.getByText('Select Date').first()).toBeVisible();
        await page.getByRole('button', { name: 'Express Delivery' }).click();
        return { svc, sub };
    };

    const pickPickup = async (page, offset, slot) => {
        await page.getByText('Select Date').first().click();
        await page.getByRole('button', { name: labelFor(offset), exact: true }).click();
        await page.getByText('Select Time').first().click();
        await page.getByRole('button', { name: new RegExp(`^${slot}$`) }).first().click();
    };

    /** Open the drop-off time list (the last "Time" control in the picker) and read the slots it offers. */
    const dropTimes = async (page) => {
        const control = page.locator('button').filter({ hasText: /^\s*(Select Time|\d\d:\d\d [AP]M - \d\d:\d\d [AP]M)\s*$/ }).last();
        await control.click();
        const texts = await page.locator('div.max-h-40.overflow-y-auto').last().locator('button').allTextContents();
        return texts.map((t) => t.trim()).filter((t) => /^\d\d:\d\d [AP]M - \d\d:\d\d [AP]M$/.test(t));
    };

    test.afterEach(async ({ request }) => { await setConfig(request, RULES_KEY, []); });

    test('Iron picked up before 1 PM: same day, from 6 PM (earlier evening slots are not offered)', async ({ page, request }) => {
        await openExpressPicker(page, request, { suffix: '9201' });
        await pickPickup(page, 1, '09:00 AM - 11:00 AM');

        await expect(page.getByTestId('express-promise')).toContainText('from 6:00 PM');
        await expect(page.getByTestId('express-promise')).toContainText('Pickup before 1:00 PM: drop-off the same day, from 6:00 PM');
        // the drop-off date is the pickup date itself
        await expect(page.getByText(labelFor(1), { exact: true })).toHaveCount(2);

        expect(await dropTimes(page)).toEqual(['07:00 PM - 09:00 PM', '08:00 PM - 10:00 PM']);
        await page.screenshot({ path: 'test-results/express-iron-before-cutoff.png' });
    });

    test('Iron picked up after 1 PM: next day, from 9 AM', async ({ page, request }) => {
        await openExpressPicker(page, request, { suffix: '9202' });
        await pickPickup(page, 1, '01:00 PM - 03:00 PM');

        await expect(page.getByText(labelFor(2), { exact: true }).first()).toBeVisible();
        const times = await dropTimes(page);
        expect(times).not.toContain('07:00 AM - 09:00 AM');
        expect(times[0]).toBe('09:00 AM - 11:00 AM');
        await page.screenshot({ path: 'test-results/express-iron-after-cutoff.png' });
    });

    test('a service type with express switched off: the customer is told, cannot confirm, and normal delivery is fine', async ({ page, request }) => {
        await openExpressPicker(page, request, { suffix: '9203', rule: { enabled: false } });
        await pickPickup(page, 1, '09:00 AM - 11:00 AM');

        const warning = page.getByTestId('express-unavailable');
        await expect(warning).toBeVisible();
        await expect(warning).toContainText('Express delivery is not available for');
        await expect(warning).toContainText('E2E Shirt Press');

        await page.getByRole('button', { name: 'Confirm Logistics' }).click();
        await expect(page.getByText(/Express delivery is not available for E2E Shirt Press/).first()).toBeVisible();
        await expect(page.getByTestId('express-unavailable')).toBeVisible(); // the picker stays open

        await page.getByRole('button', { name: 'Normal Delivery' }).click();
        await expect(page.getByTestId('express-unavailable')).toHaveCount(0);
        await expect(page.getByTestId('dropoff-rule')).toContainText('Earliest drop-off is 3 days after your pickup date');
        await page.screenshot({ path: 'test-results/express-unavailable.png' });
    });

    test('a service with no rule keeps the standard express promise (next day)', async ({ page, request }) => {
        await openExpressPicker(page, request, { suffix: '9204', serviceType: 'Some Other Type' });
        await pickPickup(page, 1, '09:00 AM - 11:00 AM');
        await expect(page.getByTestId('express-promise')).toContainText('earliest');
        await expect(page.getByText(labelFor(2), { exact: true }).first()).toBeVisible();
        await expect(page.getByTestId('express-unavailable')).toHaveCount(0);
    });

    test('the cart shows the express drop-off and refuses an express order for a service that has none', async ({ page, request }) => {
        const sub = `Iron ${uid()}`;
        const svc = await seedService(request, { name: `E2E Shirt Press ${uid()}`, subCategory: sub });
        await setConfig(request, RULES_KEY, [{ ...IRON, serviceType: sub, enabled: false }]);
        const customer = await customerWithAddress(request, '9205');
        await asCustomer(page, customer, {
            cart_quantities: { [svc._id]: 1 }, selected_tier: 'Essential', is_express: 'true',
            pickup_date: labelFor(1), pickup_time: '09:00 AM - 11:00 AM',
            delivery_date: labelFor(2), delivery_time: '09:00 AM - 11:00 AM',
            pickup_address: customer.address, drop_address: customer.address,
        });
        await page.goto('/user/cart');
        await expect(page.getByTestId('cart-express-unavailable')).toContainText('E2E Shirt Press');
    });
});

/* ====================================================================== */
test.describe('17. express delivery rules (admin screen)', () => {
    test.use({ viewport: { width: 1366, height: 900 } });

    test('the admin adds the Iron rule, saves it, and it is stored; the summary is in plain words', async ({ page, request }) => {
        await setConfig(request, RULES_KEY, []);
        await page.goto('/admin/login');
        await page.evaluate(({ token, id }) => {
            localStorage.setItem('adminAuth', 'true');
            localStorage.setItem('adminToken', token);
            localStorage.setItem('adminData', JSON.stringify({ _id: id, role: 'Admin', displayName: 'E2E Admin' }));
        }, { token: adminToken(), id: ADMIN_ID });
        await page.goto('/admin/pricing');

        const card = page.getByTestId('express-rules-card');
        await expect(card).toBeVisible();
        await expect(page.getByTestId('express-rules-empty')).toBeVisible();

        await page.getByTestId('add-express-rule').click();
        const rule = page.getByTestId('express-rule');
        await rule.getByTestId('rule-service-type').fill('Iron');
        await expect(rule.getByTestId('rule-summary')).toContainText('Pickup before 1:00 PM: drop-off the same day, from 6:00 PM. Otherwise: the next day, from 9:00 AM.');
        await page.screenshot({ path: 'test-results/admin-express-rules.png', fullPage: true });

        await page.getByRole('button', { name: /Save & Deploy/ }).click();
        await expect(page.getByText(/updated successfully/i).first()).toBeVisible();

        const stored = await (await request.get(`${API_URL}/admin/config`, { headers: adminHeaders() })).json();
        const row = stored.find((c) => c.key === RULES_KEY);
        expect(row.value).toHaveLength(1);
        expect(row.value[0]).toMatchObject({ serviceType: 'Iron', enabled: true, cutoffTime: '13:00', daysBeforeCutoff: 0, timeBeforeCutoff: '18:00', daysAfterCutoff: 1, timeAfterCutoff: '09:00' });

        // reload: the saved rule comes back
        await page.reload();
        await expect(page.getByTestId('rule-service-type')).toHaveValue('Iron');

        // an admin typing nonsense is stopped with a message and nothing is saved
        await pick(page.getByTestId('rule-days-before'), '2');
        await pick(page.getByTestId('rule-days-after'), '1');
        await page.getByRole('button', { name: /Save & Deploy/ }).click();
        await expect(page.getByText(/cannot get an earlier drop-off/i).first()).toBeVisible();
        const after = await (await request.get(`${API_URL}/admin/config`, { headers: adminHeaders() })).json();
        expect(after.find((c) => c.key === RULES_KEY).value[0].daysBeforeCutoff).toBe(0);

        await setConfig(request, RULES_KEY, []);
    });
});

/* ====================================================================== */
test.describe('2. the cart never invents a location', () => {
    test('an address with no map location cannot be ordered from: the customer is asked to pin it, and nothing is sent', async ({ page, request }) => {
        const svc = await seedService(request, { name: `E2E Press ${uid()}`, subCategory: `Loc ${uid()}`, completionTime: 1 });
        const customer = await customerWithAddress(request, '9301');
        const noLocation = { id: 'x1', type: 'Home', address: '12 Some Street, Somewhere', city: 'Somewhere' };
        await asCustomer(page, customer, {
            cart_quantities: { [svc._id]: 1 }, selected_tier: 'Essential', is_express: 'false',
            pickup_date: labelFor(1), pickup_time: '09:00 AM - 11:00 AM',
            delivery_date: labelFor(4), delivery_time: '09:00 AM - 11:00 AM',
            pickup_address: noLocation, drop_address: noLocation,
        });
        const sent = [];
        page.on('request', (r) => { if (/\/api\/orders(\/razorpay)?$/.test(new URL(r.url()).pathname) && r.method() === 'POST') sent.push(r.url()); });
        await page.goto('/user/cart');
        await page.getByRole('button', { name: /pay now/i }).click();
        await expect(page.getByText(/choose an address with a map location/i).first()).toBeVisible();
        expect(sent).toHaveLength(0);
    });
});
