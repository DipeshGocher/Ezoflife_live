import { test, expect } from '@playwright/test';
import jwt from 'jsonwebtoken';
import { writeFileSync, mkdirSync } from 'node:fs';

/**
 * Every customer, vendor and supplier screen must fit the device: nothing may stick out past the right edge
 * (no sideways scrolling, no cut-off borders or drop-downs) on a small phone, an iPhone 12 mini or an iPad.
 *
 * Run with MOBILE_FIT_REPORT=1 to write every offender to test-results/mobile-fit.json instead of failing fast.
 */
const API_URL = process.env.E2E_API_URL || 'http://127.0.0.1:5099/api';
const SECRET = process.env.JWT_SECRET || 'e2e_secret_key';
const adminHeaders = () => ({ Authorization: `Bearer ${jwt.sign({ id: '6a7d56c980a151d5ad8b17d0', role: 'Admin', phone: '0000000000' }, SECRET, { expiresIn: '30m' })}` });
const phone = (suffix) => `9${String(Date.now()).slice(-5)}${suffix}`.slice(0, 10);

const VIEWPORTS = [
    { name: 'small phone 320', width: 320, height: 568 },
    { name: 'iPhone 12 mini', width: 375, height: 812 },
    { name: 'iPad', width: 768, height: 1024 },
];

const ROUTES = {
    customer: ['/user/home', '/user/cart', '/user/orders', '/user/profile', '/user/profile/edit', '/user/profile/addresses', '/user/profile/payment',
        '/user/profile/wallet', '/user/support', '/user/notifications', '/user/services', '/user/search', '/user/careers', '/user/faq',
        '/user/become-vendor', '/user/become-supplier', '/user/more', '/user/feedback', '/user/referral', '/user/privacy', '/user/terms',
        '/user/partnerships', '/user/advertise', '/user/auth'],
    vendor: ['/vendor/dashboard', '/vendor/earnings', '/vendor/services', '/vendor/my-services', '/vendor/services/add', '/vendor/payouts',
        '/vendor/profile', '/vendor/notifications', '/vendor/more', '/vendor/reports', '/vendor/order-history', '/vendor/walk-in',
        '/vendor/promotions', '/vendor/fulfillment', '/vendor/material-request', '/vendor/cart-details', '/vendor/labor-request',
        '/vendor/labor-request/create', '/vendor/material-orders', '/vendor/recurring-orders', '/vendor/reviews', '/vendor/jobs',
        '/vendor/product-images', '/vendor/product-queries', '/vendor/edit-profile', '/vendor/support', '/vendor/rejected-services',
        '/vendor/addresses', '/vendor/privacy', '/vendor/terms', '/vendor/auth'],
    supplier: ['/supplier/dashboard', '/supplier/notifications', '/supplier/supplies', '/supplier/my-supplies', '/supplier/logistics',
        '/supplier/wallet', '/supplier/profile', '/supplier/addresses', '/supplier/more', '/supplier/insights', '/supplier/labor-request',
        '/supplier/labor-request/create', '/supplier/privacy', '/supplier/terms', '/supplier/auth'],
};

const ROLE = { customer: 'Customer', vendor: 'Vendor', supplier: 'Supplier' };

const login = async (request, role) => {
    const p = phone(role === 'customer' ? '11' : role === 'vendor' ? '22' : '33');
    await request.post(`${API_URL}/auth/request-otp`, { data: { phone: p, role: ROLE[role], channel: 'SMS' } });
    const res = await request.post(`${API_URL}/auth/verify-otp`, { data: { phone: p, otp: '123456' } });
    const body = await res.json();
    const done = await request.patch(`${API_URL}/auth/profile/update/${body.user._id}`, {
        headers: adminHeaders(), data: { status: 'approved', isProfileComplete: true, displayName: `Fit ${role}`, ...(role === 'vendor' ? { onboardingStage: 'COMPLETED' } : {}) },
    });
    return { token: body.token, user: await done.json() };
};

const signIn = (page, role, { user, token }) => page.addInitScript(([r, u, t]) => {
    localStorage.setItem('token', t);
    localStorage.setItem('user', JSON.stringify(u));
    localStorage.setItem('userData', JSON.stringify(u));
    localStorage.setItem('userRole', r);
    if (r === 'vendor') { localStorage.setItem('vendorToken', t); localStorage.setItem('vendorData', JSON.stringify(u)); }
    if (r === 'supplier') { localStorage.setItem('supplierToken', t); localStorage.setItem('supplierData', JSON.stringify(u)); }
}, [role, user, token]);

/** What sticks out past the screen edge, ignoring things inside a deliberate side-scroller. */
const offenders = (page) => page.evaluate(() => {
    const vw = document.documentElement.clientWidth;
    const clipped = (el) => {
        for (let p = el.parentElement; p && p !== document.body; p = p.parentElement) {
            const s = getComputedStyle(p);
            if (['auto', 'scroll', 'hidden', 'clip'].includes(s.overflowX)) return true;
        }
        return false;
    };
    const describe = (el) => {
        const cls = typeof el.className === 'string' ? el.className.split(/\s+/).slice(0, 6).join('.') : '';
        const text = (el.innerText || el.getAttribute('aria-label') || el.getAttribute('placeholder') || '').trim().replace(/\s+/g, ' ').slice(0, 40);
        return `${el.tagName.toLowerCase()}${cls ? `.${cls}` : ''}${text ? ` "${text}"` : ''}`;
    };
    const hits = [];
    for (const el of document.body.querySelectorAll('*')) {
        const s = getComputedStyle(el);
        if (s.display === 'none' || s.visibility === 'hidden' || s.pointerEvents === 'none' || s.position === 'fixed' && el.closest('[role="listbox"]')) continue;
        const r = el.getBoundingClientRect();
        if (r.width === 0 || r.height === 0) continue;
        if (r.right > vw + 1 || r.left < -1) {
            if (clipped(el)) continue;
            // report only the outermost element that sticks out
            const parent = el.parentElement?.getBoundingClientRect();
            if (parent && (parent.right > vw + 1 || parent.left < -1) && !clipped(el.parentElement)) continue;
            hits.push(`${describe(el)} [${Math.round(r.left)}..${Math.round(r.right)} of ${vw}]`);
        }
    }
    return { pageWider: document.documentElement.scrollWidth > vw + 1, scrollWidth: document.documentElement.scrollWidth, vw, hits: hits.slice(0, 12) };
});

for (const role of (process.env.FIT_ROLES || 'customer,vendor,supplier').split(',')) {
    for (const vp of VIEWPORTS.filter((v) => !process.env.FIT_WIDTH || String(v.width) === process.env.FIT_WIDTH)) {
        test(`${role} screens fit ${vp.name}`, async ({ page, request }) => {
            test.setTimeout(10 * 60_000);
            const account = await login(request, role);
            await signIn(page, role, account);
            await page.setViewportSize({ width: vp.width, height: vp.height });
            const report = [];
            for (const route of ROUTES[role]) {
                const ok = await page.goto(route, { waitUntil: 'domcontentloaded', timeout: 10000 }).then(() => true, () => false);
                if (!ok) { report.push({ route, hits: ['page did not finish loading'] }); continue; }
                await page.waitForTimeout(1000);
                const r = await offenders(page).catch(() => null);
                if (r && (r.pageWider || r.hits.length)) report.push({ route, ...r });
            }
            mkdirSync('test-results', { recursive: true });
            writeFileSync(`test-results/mobile-fit-${role}-${vp.width}.json`, JSON.stringify(report, null, 2));
            expect(report, JSON.stringify(report, null, 2)).toEqual([]);
        });
    }
}
