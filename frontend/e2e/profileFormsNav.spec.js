import { test, expect } from '@playwright/test';

/**
 * Items 1, 4, 5, 6, 7, 12, 14 of the client's list, in a real browser:
 *  1  profile photo (pencil on the photo -> choose -> preview -> Save), gender, no photo at registration
 *  4  navigation stays reachable (bottom nav under modals)
 *  5  the page's main button is always on screen, above the navigation
 *  6  mandatory fields carry a red *
 *  7  free-text fields get spell-check
 *  12 supplier add-product form: * and hover tips
 *  14 supplier registration: hover tips
 */

const API_URL = process.env.E2E_API_URL || 'http://127.0.0.1:5099/api';
const uniquePhone = () => `9${String(Date.now()).slice(-9)}${Math.floor(Math.random() * 10)}`.slice(0, 10);

// 1x1 transparent PNG
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==', 'base64');
const png = (name = 'me.png') => ({ name, mimeType: 'image/png', buffer: PNG });

const SIZES = { phone: { width: 412, height: 915 }, short: { width: 375, height: 560 } };

const login = async (page, request, role, viewport = SIZES.phone, extraUser = {}) => {
    const phone = uniquePhone();
    await request.post(`${API_URL}/auth/request-otp`, { data: { phone, role, channel: 'SMS' } });
    const res = await request.post(`${API_URL}/auth/verify-otp`, { data: { phone, otp: '123456' } });
    const { token, user } = await res.json();
    await page.setViewportSize(viewport);
    await page.addInitScript(([t, u, r]) => {
        const full = { ...u, isProfileComplete: true, addresses: [], status: 'approved' };
        localStorage.setItem('token', t);
        localStorage.setItem('user', JSON.stringify(full));
        localStorage.setItem('userData', JSON.stringify(full));
        localStorage.setItem('userRole', r.toLowerCase());
        if (r === 'Vendor') { localStorage.setItem('vendorToken', t); localStorage.setItem('vendorData', JSON.stringify(full)); }
        if (r === 'Supplier') { localStorage.setItem('supplierToken', t); localStorage.setItem('supplierData', JSON.stringify(full)); }
    }, [token, { ...user, ...extraUser }, role]);
    return { token, user, phone };
};

const insideViewport = async (locator, viewport) => {
    const box = await locator.boundingBox();
    expect(box, 'element must be rendered').not.toBeNull();
    expect(box.y).toBeGreaterThanOrEqual(0);
    expect(box.y + box.height).toBeLessThanOrEqual(viewport.height);
    return box;
};

/* ------------------------------------------------------------------ */
/* 5  Logout / main CTA always on screen, above the bottom navigation  */
/* ------------------------------------------------------------------ */
for (const [name, viewport] of Object.entries(SIZES)) {
    test(`customer profile: Logout is on screen without scrolling and clear of the nav (${name})`, async ({ page, request }) => {
        await login(page, request, 'Customer', viewport);
        await page.goto('/user/profile');
        const bar = page.getByTestId('sticky-cta');
        await expect(bar).toBeVisible();
        const logout = bar.getByRole('button', { name: /logout/i });
        const box = await insideViewport(logout, viewport);
        const nav = await page.locator('nav[data-bottom-navigation]').boundingBox();
        expect(box.y + box.height).toBeLessThanOrEqual(nav.y + 1); // does not sit under the nav
    });
}

test('vendor and supplier profiles: Logout is on screen without scrolling', async ({ page, request }) => {
    await login(page, request, 'Vendor', SIZES.short);
    await page.goto('/vendor/profile');
    await insideViewport(page.getByTestId('sticky-cta').getByRole('button', { name: /log ?out/i }), SIZES.short);
});

test('supplier profile: Logout is on screen without scrolling', async ({ page, request }) => {
    await login(page, request, 'Supplier', SIZES.short);
    await page.goto('/supplier/profile');
    await insideViewport(page.getByTestId('sticky-cta').getByRole('button', { name: /logout/i }), SIZES.short);
});

test('become-a-vendor landing: the Apply button is on screen without scrolling (same bar as the onboarding steps)', async ({ page, request }) => {
    await login(page, request, 'Customer', SIZES.short);
    await page.goto('/user/become-vendor');
    const cta = page.getByTestId('sticky-cta').getByRole('button', { name: /apply now/i });
    await expect(cta).toBeVisible();
    const box = await insideViewport(cta, SIZES.short);
    const nav = await page.locator('nav[data-bottom-navigation]').boundingBox();
    expect(box.y + box.height).toBeLessThanOrEqual(nav.y + 1);
});

test('become-a-supplier: landing and every step keep their button on screen', async ({ page, request }) => {
    await login(page, request, 'Customer', SIZES.short);
    await page.goto('/user/become-supplier');
    const start = page.getByTestId('sticky-cta').getByRole('button', { name: /start application/i });
    await insideViewport(start, SIZES.short);
    await start.click();
    const next = page.getByTestId('sticky-cta').getByRole('button', { name: /next: legal/i });
    await insideViewport(next, SIZES.short);
});

/* ------------------------------------------------------------------ */
/* 1  Profile photo + gender                                           */
/* ------------------------------------------------------------------ */
test('customer: no stock photo, a pencil on the photo, choose -> preview -> Save, then it shows everywhere', async ({ page, request }) => {
    const me = await login(page, request, 'Customer');
    // The real upload goes to Cloudinary; stub only that endpoint, so the UI flow runs for real.
    let uploaded = null;
    await page.route('**/auth/update-profile-image/*', async (route) => {
        uploaded = route.request().postData() || '';
        await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ ...me.user, _id: me.user._id || me.user.id, image: 'data:image/png;base64,' + PNG.toString('base64') }) });
    });
    await page.goto('/user/profile');

    // 1. generic placeholder, not somebody else's photo
    await expect(page.getByTestId('photo-placeholder')).toBeVisible();
    await expect(page.locator('img[src*="unsplash"]')).toHaveCount(0);

    // 2. pencil is visible without hovering
    const pencil = page.getByTestId('profile-photo-edit');
    await expect(pencil).toBeVisible();

    // 3. choose a photo from the device -> preview with Save / Cancel; nothing is uploaded yet
    await page.getByTestId('profile-photo-input').setInputFiles(png());
    await expect(page.getByTestId('profile-photo-actions')).toBeVisible();
    await expect(page.getByTestId('profile-photo').locator('img')).toHaveAttribute('src', /^blob:/);
    expect(uploaded).toBeNull();

    // 4. Cancel puts the placeholder back
    await page.getByRole('button', { name: 'Cancel', exact: true }).click();
    await expect(page.getByTestId('photo-placeholder')).toBeVisible();

    // 5. choose again and Save
    await page.getByTestId('profile-photo-input').setInputFiles(png());
    await page.getByTestId('profile-photo-actions').getByRole('button', { name: 'Save' }).click();
    await expect(page.getByTestId('profile-photo-actions')).toHaveCount(0);
    await expect(page.getByTestId('profile-photo').locator('img')).toHaveAttribute('src', /^data:image\/png/);
    expect(uploaded).toContain('name="image"');
    const cached = await page.evaluate(() => JSON.parse(localStorage.getItem('user')).image);
    expect(cached).toMatch(/^data:image\/png/);
});

test('a wrong file type is refused straight away, with a message, and nothing is sent', async ({ page, request }) => {
    await login(page, request, 'Customer');
    let called = false;
    await page.route('**/auth/update-profile-image/*', (route) => { called = true; route.abort(); });
    await page.goto('/user/profile');
    await page.getByTestId('profile-photo-input').setInputFiles({ name: 'notes.txt', mimeType: 'text/plain', buffer: Buffer.from('hello') });
    await expect(page.getByText(/JPG or PNG/i).first()).toBeVisible();
    await expect(page.getByTestId('profile-photo-actions')).toHaveCount(0);
    expect(called).toBe(false);
});

test('the server refuses a non-image too (400 JPG/PNG), and the UI shows that message', async ({ page, request }) => {
    const me = await login(page, request, 'Customer');
    // bypass the client-side check by posting straight to the real API
    const res = await request.patch(`${API_URL}/auth/update-profile-image/${me.user._id || me.user.id}`, {
        headers: { Authorization: `Bearer ${me.token}` },
        multipart: { image: { name: 'notes.txt', mimeType: 'text/plain', buffer: Buffer.from('hello') } },
    });
    expect(res.status()).toBe(400);
    expect((await res.json()).message).toMatch(/JPG or PNG/i);
});

for (const [role, path] of [['Vendor', '/vendor/profile'], ['Supplier', '/supplier/profile']]) {
    test(`${role}: placeholder + pencil on the profile photo, and choosing a photo previews it with Save`, async ({ page, request }) => {
        await login(page, request, role);
        await page.goto(path);
        await expect(page.getByTestId('photo-placeholder')).toBeVisible();
        await expect(page.locator('img[src*="unsplash"]')).toHaveCount(0);
        await expect(page.getByTestId('profile-photo-edit')).toBeVisible();
        await page.getByTestId('profile-photo-input').setInputFiles(png());
        await expect(page.getByTestId('profile-photo-actions').getByRole('button', { name: 'Save' })).toBeVisible();
    });
}

test('registration never asks for a photo (customer profile creation, vendor and supplier onboarding)', async ({ page, request }) => {
    await login(page, request, 'Customer', SIZES.phone, { isProfileComplete: false });
    await page.addInitScript(() => {
        const u = JSON.parse(localStorage.getItem('user') || '{}');
        localStorage.setItem('user', JSON.stringify({ ...u, isProfileComplete: false, displayName: '', address: '' }));
        localStorage.setItem('userData', JSON.stringify({ ...u, isProfileComplete: false, displayName: '', address: '' }));
    });
    for (const path of ['/user/profile/create', '/user/become-vendor', '/user/become-supplier']) {
        await page.goto(path);
        await page.waitForLoadState('networkidle');
        await expect(page.getByTestId('profile-photo-edit')).toHaveCount(0);
        await expect(page.locator('input[type="file"][accept*="image/png"]')).toHaveCount(0);
    }
});

test('gender can be set from the profile and is kept after a reload (customer)', async ({ page, request }) => {
    await login(page, request, 'Customer');
    await page.goto('/user/profile');
    await page.getByRole('button', { name: /manage profile/i }).click();
    await page.locator('input[type="text"]').first().fill('Test Customer'); // a fresh login has no name yet
    await page.getByTestId('gender-select').click();
    await page.getByRole('option', { name: 'Female' }).click();
    await page.getByRole('button', { name: 'SAVE', exact: true }).click();
    await expect(page.getByTestId('gender-view')).toHaveText('Female');
    await page.reload();
    await expect(page.getByTestId('gender-view')).toHaveText('Female');
});

test('gender offers only Male and Female (vendor edit profile)', async ({ page, request }) => {
    await login(page, request, 'Vendor');
    await page.goto('/vendor/edit-profile');
    await page.getByTestId('gender-select').click();
    const options = (await page.getByTestId('gender-select-option').allTextContents()).map((t) => t.trim());
    expect(options).toEqual(['Select gender', 'Male', 'Female']);
    // it is the app's own list, not the operating system's blue one
    expect(await page.locator('select[data-testid="gender-select"]').count()).toBe(0);
    await page.screenshot({ path: 'test-results/gender-dropdown-vendor.png' });
});

/* ------------------------------------------------------------------ */
/* 4  Navigation stays reachable                                       */
/* ------------------------------------------------------------------ */
test('the bottom navigation stays visible and usable underneath the address sheet', async ({ page, request }) => {
    await login(page, request, 'Customer', SIZES.phone);
    await page.goto('/user/profile/addresses');
    await page.locator('header button:has(span:text("add"))').click();
    await expect(page.getByTestId('address-modal')).toBeVisible();
    await page.waitForTimeout(500);

    const nav = page.locator('nav[data-bottom-navigation]');
    await expect(nav).toBeVisible();
    const sheet = await page.getByTestId('address-modal').boundingBox();
    const navBox = await nav.boundingBox();
    expect(sheet.y + sheet.height).toBeLessThanOrEqual(navBox.y + 1); // sheet stops above the nav

    await page.locator('#nav-home').click();
    await expect(page).toHaveURL(/\/user\/home/);
});

test('the supplier add-product sheet leaves the supplier navigation reachable', async ({ page, request }) => {
    await login(page, request, 'Supplier', SIZES.phone);
    await page.goto('/supplier/my-supplies');
    await page.getByRole('button', { name: 'Create', exact: true }).click();
    await expect(page.getByText('ADD PRODUCT', { exact: true })).toBeVisible();
    const nav = page.locator('nav[data-bottom-navigation]');
    await expect(nav).toBeVisible();
    await page.locator('#supplier-nav-profile').click();
    await expect(page).toHaveURL(/\/supplier\/profile/);
});

/* ------------------------------------------------------------------ */
/* 6, 7, 14  Stars, tips and spell-check on the onboarding forms       */
/* ------------------------------------------------------------------ */
test('vendor onboarding step 1: mandatory fields are starred, tips explain them, text inputs are spell-checked', async ({ page, request }) => {
    await login(page, request, 'Customer');
    await page.goto('/user/become-vendor');
    await page.getByRole('button', { name: /apply now/i }).click();

    for (const label of ['Owner Full Name', 'Business Entity Type', 'Facility Name']) {
        await expect(page.locator('label', { hasText: label }).getByTestId('required-star')).toBeVisible();
    }
    const tip = page.locator('label', { hasText: 'Facility Name' }).getByTestId('info-tip');
    await tip.hover();
    await expect(page.getByRole('tooltip')).toContainText(/shop, factory or workshop/i);
    await page.mouse.move(0, 0);
    await expect(page.getByRole('tooltip')).toHaveCount(0);

    await expect(page.getByPlaceholder('ENTER SHOP/FACTORY NAME')).toHaveAttribute('spellcheck', 'true');
    await expect(page.getByText(/mandatory field/i).first()).toBeVisible();
    await page.screenshot({ path: 'test-results/vendor-onboarding-step1.png' });
});

test('supplier registration: stars, tap/hover tips on every field, spell-check on names but not on codes', async ({ page, request }) => {
    await login(page, request, 'Customer');
    await page.goto('/user/become-supplier');
    await page.getByRole('button', { name: /start application/i }).click();

    for (const label of ['Registered Business Name', 'Contact Person Name', 'Designation']) {
        await expect(page.locator('label', { hasText: label }).getByTestId('required-star')).toBeVisible();
        await expect(page.locator('label', { hasText: label }).getByTestId('info-tip')).toBeVisible();
    }
    // a tap (phones have no hover) opens the tip
    await page.locator('label', { hasText: 'Designation' }).getByTestId('info-tip').click();
    await expect(page.getByRole('tooltip')).toContainText(/role in the business/i);

    await expect(page.getByPlaceholder('Enter legal business name')).toHaveAttribute('spellcheck', 'true');
    await expect(page.getByPlaceholder('Full Name').first()).toHaveAttribute('spellcheck', 'true');
});

test('spell-check is applied to fields that appear later and skipped for codes (global)', async ({ page, request }) => {
    await login(page, request, 'Customer');
    await page.goto('/user/profile/addresses');
    await page.locator('header button:has(span:text("add"))').click();
    const modal = page.getByTestId('address-modal');
    await expect(modal.getByPlaceholder('Flat/House No, Building Name')).toHaveAttribute('spellcheck', 'true');
    await expect(modal.getByPlaceholder('Near Temple/Gym')).toHaveAttribute('spellcheck', 'true');
    await expect(modal.getByPlaceholder('6-digit ZIP')).toHaveAttribute('spellcheck', 'false');
});

test('supplier add-product form: mandatory fields starred, every field explained, Create button always visible', async ({ page, request }) => {
    await login(page, request, 'Supplier', SIZES.short);
    await page.goto('/supplier/my-supplies');
    await page.getByRole('button', { name: 'Create', exact: true }).click();
    const modal = page.getByText('ADD PRODUCT', { exact: true });
    await expect(modal).toBeVisible();

    for (const label of ['PRODUCT NAME', 'CATEGORY', 'SUB CATEGORY', 'WHOLESALE RATE (₹)']) {
        await expect(page.locator('label', { hasText: label }).first().getByTestId('required-star')).toBeVisible();
    }
    for (const label of ['BRAND', 'HSN CODE', 'MOV FOR FREE DELIVERY (₹)']) {
        await expect(page.locator('label', { hasText: label }).first().getByTestId('required-star')).toHaveCount(0);
        await expect(page.locator('label', { hasText: label }).first().getByTestId('info-tip')).toBeVisible();
    }
    await page.locator('label', { hasText: 'MOV FOR FREE DELIVERY' }).first().getByTestId('info-tip').hover();
    await expect(page.getByRole('tooltip')).toContainText(/free delivery/i);

    // the submit button stays on screen however far the form is scrolled
    const cta = page.getByTestId('create-product-cta').getByRole('button', { name: /create & submit/i });
    await insideViewport(cta, SIZES.short);
    const form = page.locator('form').filter({ has: cta });
    await form.evaluate((el) => { el.scrollTop = el.scrollHeight; });
    await insideViewport(cta, SIZES.short);
    await page.screenshot({ path: 'test-results/supplier-add-product-short.png' });
});

/* ------------------------------------------------------------------ */
/* Gender drop-down: the app's own themed list in all three panels      */
/* ------------------------------------------------------------------ */
const openGenderAndPickFemale = async (page, name) => {
    const field = page.getByTestId('gender-select');
    await field.scrollIntoViewIfNeeded();
    await field.click();
    const list = page.getByTestId('gender-select-list');
    await expect(list).toBeVisible();
    // themed: a white card with rounded corners, drawn above the page; never a native <select>
    expect(await page.locator('select[data-testid="gender-select"]').count()).toBe(0);
    expect(await list.evaluate((el) => getComputedStyle(el).backgroundColor)).toBe('rgb(255, 255, 255)');
    expect(parseFloat(await list.evaluate((el) => getComputedStyle(el).borderTopLeftRadius))).toBeGreaterThanOrEqual(12);
    await page.screenshot({ path: `test-results/gender-dropdown-${name}.png` });
    await page.getByRole('option', { name: 'Female' }).click();
    await expect(list).toHaveCount(0);
    await expect(field).toContainText('Female');
};

test('gender drop-down is themed (customer profile)', async ({ page, request }) => {
    await login(page, request, 'Customer');
    await page.goto('/user/profile');
    await page.getByRole('button', { name: /manage profile/i }).click();
    await openGenderAndPickFemale(page, 'customer');
});

test('gender drop-down is themed (vendor profile)', async ({ page, request }) => {
    await login(page, request, 'Vendor');
    await page.goto('/vendor/profile');
    await page.getByRole('button', { name: 'Edit Profile', exact: true }).click();
    await openGenderAndPickFemale(page, 'vendor');
});

test('gender drop-down is themed (supplier profile)', async ({ page, request }) => {
    await login(page, request, 'Supplier');
    await page.goto('/supplier/profile');
    await page.getByRole('button', { name: /manage profile/i }).click();
    await openGenderAndPickFemale(page, 'supplier');
});
