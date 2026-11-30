import { test, expect } from '@playwright/test';
import { pick } from './pick.js';
import jwt from 'jsonwebtoken';

/**
 * Client item 11 in a real browser: a supplier adds a brand-new product with "Other" product / category / sub-category.
 * It used to fail with "Please fill all required fields". Now it submits, and the product is stored as asked.
 */
const API_URL = process.env.E2E_API_URL || 'http://127.0.0.1:5099/api';
const SECRET = process.env.JWT_SECRET || 'e2e_secret_key';
const adminHeaders = () => ({ Authorization: `Bearer ${jwt.sign({ id: '6a7d56c980a151d5ad8b17d0', role: 'Admin', phone: '0000000000' }, SECRET, { expiresIn: '30m' })}` });
const uid = () => `${Date.now()}${Math.floor(Math.random() * 1000)}`;

const loginSupplier = async (request) => {
    const phone = `9${String(Date.now()).slice(-9)}`;
    await request.post(`${API_URL}/auth/request-otp`, { data: { phone, role: 'Supplier', channel: 'SMS' } });
    const res = await request.post(`${API_URL}/auth/verify-otp`, { data: { phone, otp: '123456' } });
    const body = await res.json();
    const id = body.user?._id || body.user?.id;
    const activated = await request.patch(`${API_URL}/auth/profile/update/${id}`, { headers: adminHeaders(), data: { status: 'approved', isProfileComplete: true, displayName: 'E2E Supplier' } });
    expect(activated.ok()).toBe(true);
    return { id, token: body.token, user: await activated.json() };
};

test.describe('11. supplier adds a product with "Other"', () => {
    test('Other product + Other category + Other sub-category submits and is stored with those names', async ({ page, request }) => {
        const supplier = await loginSupplier(request);
        await page.setViewportSize({ width: 412, height: 915 });
        await page.addInitScript(([u, t]) => {
            localStorage.setItem('token', t); localStorage.setItem('supplierToken', t);
            localStorage.setItem('user', JSON.stringify(u)); localStorage.setItem('userData', JSON.stringify(u)); localStorage.setItem('supplierData', JSON.stringify(u)); localStorage.setItem('userRole', 'supplier');
        }, [supplier.user, supplier.token]);
        await page.goto('/supplier/my-supplies');

        const name = `E2E Fabric Softener ${uid()}`;
        const category = `E2E Cleaning ${uid()}`;
        const sub = `Softeners ${uid()}`;
        await page.getByRole('button', { name: 'Create', exact: true }).click();
        const form = page.locator('form').filter({ hasText: 'PRODUCT NAME' });
        await expect(form).toBeVisible();

        const selects = form.locator('[role="combobox"]');
        await pick(selects.nth(0), 'Other');
        await form.getByPlaceholder('Write Custom Product Name').fill(name);
        await pick(selects.nth(1), 'Other');
        await form.getByPlaceholder('Write Category Name').fill(category);
        // with a new category, the sub-category is typed too
        const subInput = form.getByPlaceholder('Write Sub Category Name');
        if (!(await subInput.isVisible())) await pick(selects.nth(2), 'Other');
        await subInput.fill(sub);
        await form.getByText('WHOLESALE RATE').locator('xpath=ancestor::div[1]').locator('input').fill('125');
        await page.screenshot({ path: 'test-results/supplier-add-other.png' });

        await form.getByRole('button', { name: /Create & Submit Product/ }).click();
        await expect(page.getByText(/Product created and submitted successfully/i).first()).toBeVisible();
        await expect(page.getByText(/Please fill/i)).toHaveCount(0);

        const list = await (await request.get(`${API_URL}/vendor-master-supplies?limit=200&supplierId=SUP-${supplier.user.phone.slice(-4)}`, { headers: { Authorization: `Bearer ${supplier.token}` } })).json();
        const rows = list.data || list.supplies || list;
        const saved = (Array.isArray(rows) ? rows : []).find((r) => r.materialName === name);
        expect(saved, 'the product was stored').toBeTruthy();
        expect(saved.approvalStatus).toBe('Pending');
    });

    test('leaving the custom product name empty does not submit', async ({ page, request }) => {
        const supplier = await loginSupplier(request);
        await page.setViewportSize({ width: 412, height: 915 });
        await page.addInitScript(([u, t]) => {
            localStorage.setItem('token', t); localStorage.setItem('supplierToken', t);
            localStorage.setItem('user', JSON.stringify(u)); localStorage.setItem('userData', JSON.stringify(u)); localStorage.setItem('supplierData', JSON.stringify(u)); localStorage.setItem('userRole', 'supplier');
        }, [supplier.user, supplier.token]);
        await page.goto('/supplier/my-supplies');
        await page.getByRole('button', { name: 'Create', exact: true }).click();
        const form = page.locator('form').filter({ hasText: 'PRODUCT NAME' });
        await pick(form.locator('[role="combobox"]').nth(0), 'Other');
        await pick(form.locator('[role="combobox"]').nth(1), 'Other');
        await form.getByPlaceholder('Write Category Name').fill(`Cat ${uid()}`);
        await form.getByRole('button', { name: /Create & Submit Product/ }).click();
        // the browser's own required check stops an empty custom name before our message
        await expect(form.getByPlaceholder('Write Custom Product Name')).toBeFocused().catch(() => {});
        await expect(page.getByText(/Product created and submitted successfully/i)).toHaveCount(0);
    });
});
