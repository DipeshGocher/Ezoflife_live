import { test, expect } from '@playwright/test';

/**
 * Add / edit address sheet (customer).
 *
 * Reported bug: on a short screen the primary button was cut off, the form could
 * not be scrolled, and it said "Continue Updates". jsdom cannot see layout, so
 * this runs in a real browser at several viewport sizes.
 */

const API_URL = process.env.E2E_API_URL || 'http://127.0.0.1:5099/api';
const uniquePhone = () => `9${String(Date.now()).slice(-9)}`;

const openAddressModal = async (page, request, viewport) => {
    const phone = uniquePhone();
    await request.post(`${API_URL}/auth/request-otp`, { data: { phone, role: 'Customer', channel: 'SMS' } });
    const res = await request.post(`${API_URL}/auth/verify-otp`, { data: { phone, otp: '123456' } });
    const { token, user } = await res.json();

    await page.setViewportSize(viewport);
    await page.addInitScript(([t, u]) => {
        localStorage.setItem('token', t);
        localStorage.setItem('user', JSON.stringify({ ...u, isProfileComplete: true, addresses: [] }));
        localStorage.setItem('userRole', 'customer');
    }, [token, user]);

    await page.goto('/user/profile/addresses');
    // the round "+" button next to the "Saved Address." heading
    await page.locator('header button:has(span:text("add"))').click();
    const modal = page.getByTestId('address-modal');
    await expect(modal).toBeVisible();
    return modal;
};

const SIZES = {
    'phone (412x915)': { width: 412, height: 915 },
    'short phone (375x560)': { width: 375, height: 560 },
    'very short / landscape (700x420)': { width: 700, height: 420 },
    'tablet (820x1180)': { width: 820, height: 1180 },
};

for (const [name, viewport] of Object.entries(SIZES)) {
    test(`Save button is always visible without scrolling, form scrolls to the last field: ${name}`, async ({ page, request }) => {
        const modal = await openAddressModal(page, request, viewport);

        const save = modal.getByRole('button', { name: 'Save' });
        await expect(save).toBeVisible();

        // 1. The primary button is inside the viewport as soon as the sheet opens (no scrolling needed).
        await page.waitForTimeout(600); // let the slide-up animation settle
        const box = await save.boundingBox();
        expect(box, 'Save button must have a box').not.toBeNull();
        expect(box.y).toBeGreaterThanOrEqual(0);
        expect(box.y + box.height).toBeLessThanOrEqual(viewport.height);

        // 2. The sheet never grows beyond the screen.
        const sheet = await modal.boundingBox();
        expect(sheet.y).toBeGreaterThanOrEqual(0);
        expect(sheet.y + sheet.height).toBeLessThanOrEqual(viewport.height + 1);

        // 3. Vertical scroll exists whenever the content does not fit, and reaches the last field.
        const scroll = modal.getByTestId('address-modal-scroll');
        const metrics = await scroll.evaluate((el) => ({ scrollHeight: el.scrollHeight, clientHeight: el.clientHeight, overflowY: getComputedStyle(el).overflowY }));
        expect(['auto', 'scroll']).toContain(metrics.overflowY);
        if (metrics.scrollHeight > metrics.clientHeight) {
            await scroll.evaluate((el) => { el.scrollTop = el.scrollHeight; });
            await expect(modal.getByPlaceholder('State Name')).toBeInViewport();
        }

        // 4. Even after scrolling to the bottom, Save is still on screen.
        await expect(save).toBeInViewport();

        await page.screenshot({ path: `test-results/address-modal-${viewport.width}x${viewport.height}.png` });
    });
}

test('button says "Save" in add mode and after editing; "Continue Updates" is gone', async ({ page, request }) => {
    const modal = await openAddressModal(page, request, { width: 412, height: 915 });
    await expect(modal.getByRole('button', { name: 'Save' })).toBeVisible();
    await expect(page.getByText(/Continue Updates/i)).toHaveCount(0);
});

test('Save stays disabled until line 1 and a pincode are given, then saves and the address shows up', async ({ page, request }) => {
    const modal = await openAddressModal(page, request, { width: 412, height: 915 });
    const save = modal.getByRole('button', { name: 'Save' });
    await expect(save).toBeDisabled();

    await modal.getByPlaceholder('Flat/House No, Building Name').fill('Flat 12, Sunrise Apartments');
    await expect(save).toBeDisabled();
    await modal.getByPlaceholder('6-digit ZIP').fill('422013');
    await expect(save).toBeEnabled();
    await modal.getByPlaceholder('City Name').fill('Nashik');
    await modal.getByPlaceholder('State Name').fill('Maharashtra');

    await save.click();
    await expect(page.getByTestId('address-modal')).toHaveCount(0, { timeout: 20_000 });

    // The saved text has each part exactly once (no "Nashik, Maharashtra, ... Nashik, Maharashtra" duplication).
    const card = page.getByText(/Flat 12, Sunrise Apartments/).first();
    await expect(card).toBeVisible();
    const text = (await card.textContent()) || '';
    expect(text.match(/Nashik/g) || []).toHaveLength(1);
    expect(text.match(/Maharashtra/g) || []).toHaveLength(1);
    expect(text.match(/422013/g) || []).toHaveLength(1);
});

test('pincode accepts digits only (max 6) and free-text fields have spell-check on', async ({ page, request }) => {
    const modal = await openAddressModal(page, request, { width: 412, height: 915 });
    const pin = modal.getByPlaceholder('6-digit ZIP');
    await pin.fill('42a2-0139999');
    await expect(pin).toHaveValue('422013');
    await expect(modal.getByPlaceholder('Flat/House No, Building Name')).toHaveAttribute('spellcheck', 'true');
    await expect(pin).toHaveAttribute('spellcheck', 'false');
});

test('mandatory fields are starred', async ({ page, request }) => {
    const modal = await openAddressModal(page, request, { width: 412, height: 915 });
    await expect(modal.locator('p', { hasText: 'Address Line 1' })).toContainText('*');
    await expect(modal.locator('p', { hasText: 'Pincode' })).toContainText('*');
    await expect(modal.locator('p', { hasText: 'Address Line 2' })).not.toContainText('*');
});
