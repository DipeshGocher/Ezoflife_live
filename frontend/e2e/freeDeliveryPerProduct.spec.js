import { test, expect } from '@playwright/test';
import jwt from 'jsonwebtoken';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

/**
 * Free delivery is decided per product (client feedback), in a real browser against the real backend:
 *  - the supplier sets minimum amount / minimum quantity / either-or-both on a product
 *  - the vendor's cart judges each product on its own and says what it still needs
 *  - the placed order records the decision for each product, and the supplier sees it
 */
const mongoose = createRequire(fileURLToPath(new URL('../../backend/package.json', import.meta.url)))('mongoose');

const API_URL = process.env.E2E_API_URL || 'http://127.0.0.1:5099/api';
const MONGO_URL = `mongodb://127.0.0.1:${process.env.E2E_MONGO_PORT || 27099}/ezoflife_e2e`;
const SECRET = process.env.JWT_SECRET || 'e2e_secret_key';
const adminHeaders = () => ({ Authorization: `Bearer ${jwt.sign({ id: '6a7d56c980a151d5ad8b17d0', role: 'Admin', phone: '0000000000' }, SECRET, { expiresIn: '30m' })}` });
const uid = () => `${Date.now()}${Math.floor(Math.random() * 1000)}`;
const PIN = '452001';
const ZONE_CHARGE = 40;

const login = async (request, role, phoneNumber, extra = {}) => {
    await request.post(`${API_URL}/auth/request-otp`, { data: { phone: phoneNumber, role, channel: 'SMS' } });
    const res = await request.post(`${API_URL}/auth/verify-otp`, { data: { phone: phoneNumber, otp: '123456' } });
    const body = await res.json();
    const id = body.user?._id || body.user?.id;
    const activated = await request.patch(`${API_URL}/auth/profile/update/${id}`, { headers: adminHeaders(), data: { status: 'approved', isProfileComplete: true, ...extra } });
    expect(activated.ok(), await activated.text()).toBe(true);
    return { id, token: body.token, user: await activated.json(), phone: phoneNumber };
};

const session = (page, s, role) =>
    page.addInitScript(([u, t, r]) => {
        localStorage.setItem('token', t);
        localStorage.setItem('user', JSON.stringify(u));
        localStorage.setItem('userData', JSON.stringify(u));
        localStorage.setItem('userRole', r.toLowerCase());
        if (r === 'Vendor') { localStorage.setItem('vendorToken', t); localStorage.setItem('vendorData', JSON.stringify(u)); }
        if (r === 'Supplier') { localStorage.setItem('supplierToken', t); localStorage.setItem('supplierData', JSON.stringify(u)); }
    }, [s.user, s.token, role]);

const setup = async (request) => {
    const tag = String(Date.now()).slice(-4);
    const supplierPhone = `9${String(Date.now()).slice(-5)}${tag}`.slice(0, 10);
    const vendor = await login(request, 'Vendor', `9${String(Date.now()).slice(-5)}${(Number(tag) + 1) % 10000}`.padEnd(10, '0').slice(0, 10), {
        displayName: 'FD Vendor',
    });
    // the shop address is not editable through the profile endpoint, so write it where the app reads it
    const shopDetails = { name: 'FD Shop', address: '1 Test Rd', city: 'Indore', pincode: PIN };
    await mongoose.connect(MONGO_URL);
    await mongoose.connection.collection('users').updateOne({ _id: new mongoose.Types.ObjectId(vendor.id) }, { $set: { shopDetails, pincode: PIN } });
    await mongoose.disconnect();
    vendor.user = { ...vendor.user, shopDetails, pincode: PIN };
    const supplier = await login(request, 'Supplier', supplierPhone);
    await request.put(`${API_URL}/b2b-orders/admin/platform-fee-config`, { headers: adminHeaders(), data: { enabled: false, type: 'FLAT', value: 40 } });

    const supplierId = `SUP-${supplierPhone.slice(-4)}`;
    const ids = { amount: new mongoose.Types.ObjectId(), qty: new mongoose.Types.ObjectId(), plain: new mongoose.Types.ObjectId() };
    const product = (id, name, extra) => ({
        _id: id, skuId: `SKU-FD-${uid()}`, categoryId: new mongoose.Types.ObjectId(), materialName: name, quantity: '1000 kg', unit: 'Kg',
        wholesaleRate: 100, gst: 18, supplierId, supplierFacilityName: 'FD Supplier', serialNumber: Math.floor(Math.random() * 1e8), isActive: 'y', approvalStatus: 'Approved',
        movFreeDelivery: 0, freeDeliveryMinQty: 0, freeDeliveryMode: 'any', images: [], description: '', createdAt: new Date(), updatedAt: new Date(), ...extra,
    });
    await mongoose.connect(MONGO_URL);
    const db = mongoose.connection;
    await db.collection('vendormastersupplies').insertMany([
        product(ids.amount, 'FD Caustic Soda', { movFreeDelivery: 500 }),
        product(ids.qty, 'FD Floor Cleaner', { freeDeliveryMinQty: 10 }),
        product(ids.plain, 'FD Plain Soap', {}),
    ]);
    await db.collection('supplierservicezones').insertOne({
        zoneId: `ZONE-FD-${uid()}`, supplierId, zoneName: 'Indore', pincodes: [PIN], deliveryCharges: ZONE_CHARGE, minOrderValue: 0, isActive: true, platformFeeMode: 'DEFAULT', createdAt: new Date(), updatedAt: new Date(),
    });
    await mongoose.disconnect();
    return { vendor, supplier, ids, supplierId };
};

const addTo = async (page, name, times) => {
    const card = page.getByText(name, { exact: true }).first().locator('xpath=ancestor::div[.//button[@title="Item Details"]][1]');
    await card.getByRole('button', { name: 'Add', exact: true }).click();
    for (let i = 1; i < times; i++) await card.locator('button:has(.material-symbols-outlined:text-is("add"))').click();
};

test.describe('free delivery is decided per product', () => {
    test('the cart judges each product alone, and the placed order records it for the supplier', async ({ page, request }) => {
        test.setTimeout(120_000);
        const { vendor, supplier, ids } = await setup(request);
        await session(page, vendor, 'Vendor');
        await page.goto('/vendor/material-request');

        // 5 x ₹100 = ₹500 of Caustic Soda (its own minimum), 4 Floor Cleaner (needs 10 units),
        // and 30 Plain Soap: a big order of ANOTHER product that must not help the other two.
        await addTo(page, 'FD Caustic Soda', 5);
        await addTo(page, 'FD Floor Cleaner', 4);
        await addTo(page, 'FD Plain Soap', 30);

        await page.locator('#vendor-header-cart-portal button').click();
        await expect(page).toHaveURL(/cart-details/);

        const statuses = page.getByTestId('item-delivery-status');
        await expect(statuses).toHaveCount(2); // Plain Soap has no offer, so no status
        const caustic = page.getByTestId('item-delivery-status').filter({ hasText: /Free delivery/ });
        await expect(caustic).toHaveCount(1);
        await expect(caustic).toHaveAttribute('data-free', 'true');
        const cleaner = page.getByTestId('item-delivery-status').filter({ hasText: /Delivery ₹40\.00/ });
        await expect(cleaner).toContainText('Add 6 units more of this product for free delivery');

        const strip = page.getByTestId('supplier-delivery-strip');
        await expect(strip).toHaveAttribute('data-free', 'false');
        // Floor Cleaner missed its rule (₹40) + the one shared charge for Plain Soap, which has no offer (₹40)
        await expect(strip).toContainText('₹80.00');
        await page.screenshot({ path: 'test-results/free-delivery-cart.png', fullPage: true });

        // place the order and read back what the server decided
        await page.getByRole('button', { name: /Confirm & Submit Order/ }).click();
        await expect.poll(async () => {
            const res = await request.get(`${API_URL}/b2b-orders/vendor/${vendor.id}`, { headers: { Authorization: `Bearer ${vendor.token}` } });
            const orders = res.ok() ? await res.json() : [];
            return Array.isArray(orders) ? orders.length : 0;
        }, { timeout: 30_000 }).toBeGreaterThan(0);

        const orders = await (await request.get(`${API_URL}/b2b-orders/vendor/${vendor.id}`, { headers: { Authorization: `Bearer ${vendor.token}` } })).json();
        const order = orders[0];
        const line = (id) => order.freeDelivery.lines.find((l) => l.materialId === String(id));
        expect(line(ids.amount).free).toBe(true);
        expect(line(ids.amount).charge).toBe(0);
        expect(line(ids.qty).free).toBe(false);
        expect(line(ids.qty).charge).toBe(ZONE_CHARGE);
        expect(line(ids.plain).hasRule).toBe(false);
        // Floor Cleaner's ₹40 + the shared charge for the product with no offer (₹40)
        expect(order.deliveryCharge).toBe(ZONE_CHARGE * 2);
        void supplier;
    });

    test('the supplier sets amount, quantity and either/both on a product, and it is saved', async ({ page, request }) => {
        test.setTimeout(120_000);
        const { supplier, ids, supplierId } = await setup(request);
        await session(page, supplier, 'Supplier');
        await page.goto('/supplier/my-supplies');

        await page.getByText('FD Plain Soap', { exact: true }).first().click();
        await page.locator('button:has(.material-symbols-outlined:text-is("edit"))').first().click();
        await expect(page.getByText('Save Changes')).toBeVisible();

        await page.getByTestId('free-delivery-min-qty').fill('12');
        await page.locator('label', { hasText: 'MOV FOR FREE DELIVERY' }).first().locator('xpath=ancestor::div[contains(@class,"space-y-1.5")][1]').locator('input').fill('250');
        await expect(page.getByTestId('free-delivery-mode')).toBeEnabled();
        await page.getByTestId('free-delivery-mode').selectOption('all');
        await expect(page.getByTestId('free-delivery-hint')).toContainText('₹250 and 12 units');
        await page.screenshot({ path: 'test-results/free-delivery-supplier-form.png' });
        await page.getByText('Save Changes').click();

        // (a supplier's edit goes back to admin review, so read it from the supplier's own list)
        await expect.poll(async () => {
            const res = await request.get(`${API_URL}/vendor-master-supplies?supplierId=${supplierId}`, { headers: { Authorization: `Bearer ${supplier.token}` } });
            const list = res.ok() ? await res.json() : [];
            const row = Array.isArray(list) ? list.find((r) => String(r._id) === String(ids.plain)) : null;
            return row ? `${row.movFreeDelivery}|${row.freeDeliveryMinQty}|${row.freeDeliveryMode}` : null;
        }, { timeout: 20_000 }).toBe('250|12|all');
    });
});
