import React from 'react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';

const { api, toast } = vi.hoisted(() => ({
  api: { getProfile: vi.fn(), getAll: vi.fn(), getAvailable: vi.fn(), getRequests: vi.fn(), request: vi.fn() },
  toast: { success: vi.fn(), error: vi.fn() },
}));
vi.mock('../../../lib/api', () => ({
  BASE_URL: 'http://api.test',
  authApi: { getProfile: (...a) => api.getProfile(...a), updateProfile: vi.fn() },
  serviceApi: { getAll: (...a) => api.getAll(...a), create: vi.fn(), update: vi.fn() },
  promotionApi: {},
  vendorServiceApi: {
    getAvailable: (...a) => api.getAvailable(...a),
    getRequests: (...a) => api.getRequests(...a),
    request: (...a) => api.request(...a),
  },
}));
// A tiny stand-in for the shared socket so a test can "push" what the server emits.
const { fakeSocket } = vi.hoisted(() => {
  const handlers = {};
  const mgr = {};
  const s = {
    handlers, mgr,
    on: (e, fn) => { (handlers[e] ||= new Set()).add(fn); },
    off: (e, fn) => { handlers[e]?.delete(fn); },
    emit: (e, data) => { [...(handlers[e] || [])].forEach((fn) => fn(data)); },
    count: (e) => (handlers[e] ? handlers[e].size : 0),
    io: {
      on: (e, fn) => { (mgr[e] ||= new Set()).add(fn); },
      off: (e, fn) => { mgr[e]?.delete(fn); },
      fire: (e) => [...(mgr[e] || [])].forEach((fn) => fn()),
    },
  };
  return { fakeSocket: s };
});
vi.mock('../../../lib/socket', () => ({ default: fakeSocket }));
vi.mock('react-hot-toast', () => ({ default: toast }));
vi.mock('../components/VendorHeader', () => ({ default: () => null }));

import VendorMyServices from './VendorMyServices';
import { StatusBadge, AvailableServicesPanel, ServiceRequestsPanel } from '../components/ServiceCatalogTabs';

const AVAILABLE = [
  { id: 'm1', name: 'Shirt Wash', category: 'Laundry', subCategory: 'Wash', basePrice: 50, unit: 'per_item', offeredByAdmin: false, previouslyDenied: false },
  { id: 'm2', name: 'Suit Clean', category: 'Dry Cleaning', subCategory: 'Suits', basePrice: 300, unit: 'per_item', offeredByAdmin: true, previouslyDenied: false },
  { id: 'm3', name: 'Curtain Wash', category: 'Home', subCategory: 'Curtains', basePrice: 200, unit: 'per_kg', previouslyDenied: true, deniedReason: 'Need a bigger machine' },
];
const REQUESTS = [
  { requestId: 'r1', kind: 'catalog', serviceId: 'x1', name: 'Blanket Wash', category: 'Home', subCategory: '', price: 120, unit: 'per_item', status: 'awaiting', adminMessage: '', requestedAt: '2026-11-20T10:00:00Z' },
  { requestId: 'r2', kind: 'custom', serviceId: 'x2', name: 'Silk Saree Care', category: 'Premium', subCategory: 'Sarees', price: 120, unit: 'per_kg', status: 'approved', adminMessage: 'Great idea', requestedAt: '2026-11-19T10:00:00Z' },
  { requestId: 'r3', kind: 'custom', serviceId: 'x3', name: 'Mystery', category: 'Other', subCategory: 'Misc', price: 5, unit: 'per_item', status: 'denied', adminMessage: 'Not a laundry service', requestedAt: '2026-11-18T10:00:00Z' },
];

describe('catalogue panels', () => {
  it('StatusBadge shows exactly the three client wordings', () => {
    const { rerender } = render(<StatusBadge status="awaiting" />);
    expect(screen.getByTestId('request-status').textContent).toBe('Awaiting Admin response');
    rerender(<StatusBadge status="approved" />);
    expect(screen.getByTestId('request-status').textContent).toBe('Approved');
    rerender(<StatusBadge status="denied" />);
    expect(screen.getByTestId('request-status').textContent).toBe('Denied');
  });

  it('available panel lists every service with a Provide button, flags admin offers and earlier denials', () => {
    const onProvide = vi.fn();
    render(<AvailableServicesPanel services={AVAILABLE} onProvide={onProvide} />);
    expect(screen.getAllByTestId('available-service')).toHaveLength(3);
    expect(screen.getByText('Offered by admin')).toBeTruthy();
    expect(screen.getByText(/Denied earlier: Need a bigger machine/)).toBeTruthy();
    fireEvent.click(screen.getAllByRole('button', { name: 'Provide this service' })[1]);
    expect(onProvide).toHaveBeenCalledWith('m2');
  });

  it('available panel shows a friendly empty state', () => {
    render(<AvailableServicesPanel services={[]} onProvide={vi.fn()} />);
    expect(screen.getByTestId('panel-empty').textContent).toMatch(/already have every available service/i);
  });

  it('requests panel shows each request with its status and the admin message', () => {
    render(<ServiceRequestsPanel requests={REQUESTS} />);
    const rows = screen.getAllByTestId('service-request');
    expect(rows).toHaveLength(3);
    expect(within(rows[0]).getByTestId('request-status').dataset.status).toBe('awaiting');
    expect(within(rows[1]).getByTestId('request-status').dataset.status).toBe('approved');
    expect(within(rows[2]).getByTestId('request-status').dataset.status).toBe('denied');
    expect(within(rows[2]).getByText(/Admin: Not a laundry service/)).toBeTruthy();
    expect(within(rows[1]).getByText(/New service you proposed/)).toBeTruthy();
    expect(within(rows[0]).getByText(/From the catalogue/)).toBeTruthy();
  });

  it('requests panel empty state', () => {
    render(<ServiceRequestsPanel requests={[]} />);
    expect(screen.getByTestId('panel-empty').textContent).toMatch(/No service requests yet/i);
  });
});

describe('Vendor "My Services" page', () => {
  beforeEach(() => {
    Object.values(api).forEach((m) => m.mockReset());
    toast.success.mockReset();
    toast.error.mockReset();
    localStorage.clear();
    localStorage.setItem('user', JSON.stringify({ _id: 'v1' }));
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: true, json: async () => [] }));
    api.getProfile.mockResolvedValue({ shopDetails: { services: [
      { id: 'a1', name: 'Wash & Fold', status: 'approved', active: true, vendorRate: 60, adminRate: 60 },
      { id: 'a2', name: 'Pending One', status: 'pending', active: false, vendorRate: 70, adminRate: 70 },
      { id: 'a3', name: 'Denied One', status: 'rejected', active: false, vendorRate: 80, adminRate: 80 },
    ] } });
    api.getAll.mockResolvedValue([]);
    api.getAvailable.mockResolvedValue(AVAILABLE);
    api.getRequests.mockResolvedValue(REQUESTS);
  });
  afterEach(() => vi.unstubAllGlobals());

  const renderPage = () => render(<MemoryRouter><VendorMyServices /></MemoryRouter>);

  it('has three tabs, with counts for what needs attention', async () => {
    renderPage();
    expect(await screen.findByTestId('tab-active')).toBeTruthy();
    expect(screen.getByTestId('tab-available').textContent).toMatch(/Available Services\s*3/);
    expect(screen.getByTestId('tab-requests').textContent).toMatch(/Service Requests\s*1/); // one awaiting
  });

  it('does not sit on a skeleton for 5 seconds any more', async () => {
    renderPage();
    await waitFor(() => expect(screen.getByTestId('tab-active')).toBeTruthy(), { timeout: 2000 });
  });

  it('Active tab shows only approved services (pending / denied ones live under Service Requests)', async () => {
    renderPage();
    await screen.findByTestId('tab-active');
    await waitFor(() => expect(screen.queryByText('Wash & Fold')).not.toBeNull());
    expect(screen.queryByText('Pending One')).toBeNull();
    expect(screen.queryByText('Denied One')).toBeNull();
  });

  it('Available tab: the full list, and "Provide this service" sends a request then jumps to Service Requests', async () => {
    api.request.mockResolvedValue({ request: { status: 'awaiting' } });
    renderPage();
    fireEvent.click(await screen.findByTestId('tab-available'));
    expect(await screen.findAllByTestId('available-service')).toHaveLength(3);

    fireEvent.click(screen.getAllByRole('button', { name: 'Provide this service' })[0]);
    await waitFor(() => expect(api.request).toHaveBeenCalledWith('m1'));
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith(expect.stringMatching(/awaiting the admin/i)));
    // the lists are reloaded from the server and the vendor lands on the requests tab
    expect(await screen.findByTestId('service-requests')).toBeTruthy();
    expect(api.getRequests.mock.calls.length).toBeGreaterThanOrEqual(2);
  });

  it('a refused request (e.g. already asked) shows the server message and stays on the Available tab', async () => {
    api.request.mockRejectedValue(new Error('You already asked for this service. It is awaiting the admin.'));
    renderPage();
    fireEvent.click(await screen.findByTestId('tab-available'));
    fireEvent.click((await screen.findAllByRole('button', { name: 'Provide this service' }))[0]);
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith('You already asked for this service. It is awaiting the admin.'));
    expect(screen.getByTestId('available-services')).toBeTruthy();
  });

  it('Service Requests tab shows Awaiting Admin response, Approved and Denied', async () => {
    renderPage();
    fireEvent.click(await screen.findByTestId('tab-requests'));
    const statuses = (await screen.findAllByTestId('request-status')).map((e) => e.textContent);
    expect(statuses).toEqual(['Awaiting Admin response', 'Approved', 'Denied']);
  });

  it('Edit/Save belongs to the Active tab only', async () => {
    renderPage();
    await screen.findByTestId('tab-active');
    expect(screen.queryByRole('button', { name: 'Edit' })).not.toBeNull();
    fireEvent.click(screen.getByTestId('tab-available'));
    expect(screen.queryByRole('button', { name: 'Edit' })).toBeNull();
  });
});

describe('Vendor "My Services" page: updates by itself when the admin decides (no hard refresh)', () => {
  const PENDING_PROFILE = { shopDetails: { services: [
    { id: 'a1', name: 'Wash & Fold', status: 'approved', active: true, vendorRate: 60, adminRate: 60 },
    { id: 'a2', name: 'Pending One', status: 'pending', active: false, vendorRate: 70, adminRate: 70 },
  ] } };
  const APPROVED_PROFILE = { shopDetails: { services: [
    { id: 'a1', name: 'Wash & Fold', status: 'approved', active: true, vendorRate: 60, adminRate: 60 },
    { id: 'a2', name: 'Pending One', status: 'approved', active: false, vendorRate: 70, adminRate: 70 },
  ] } };
  const notify = (type = 'service_update', recipient = 'v1') =>
    fakeSocket.emit('new_notification', { role: 'vendor', recipient, notification: { type, title: 'Service approved', message: 'ok' } });

  beforeEach(() => {
    Object.values(api).forEach((m) => m.mockReset());
    Object.keys(fakeSocket.handlers).forEach((k) => delete fakeSocket.handlers[k]);
    Object.keys(fakeSocket.mgr).forEach((k) => delete fakeSocket.mgr[k]);
    localStorage.clear();
    localStorage.setItem('user', JSON.stringify({ _id: 'v1' }));
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: true, json: async () => [] }));
    api.getProfile.mockResolvedValue(PENDING_PROFILE);
    api.getAll.mockResolvedValue([]);
    api.getAvailable.mockResolvedValue([]);
    api.getRequests.mockResolvedValue([]);
  });
  afterEach(() => vi.unstubAllGlobals());

  const renderPage = () => render(<MemoryRouter><VendorMyServices /></MemoryRouter>);

  it('shows a newly approved service in Active Services as soon as the admin approves it', async () => {
    renderPage();
    await waitFor(() => expect(screen.queryByText('Wash & Fold')).not.toBeNull());
    expect(screen.queryByText('Pending One')).toBeNull(); // still awaiting, so not active yet

    api.getProfile.mockResolvedValue(APPROVED_PROFILE); // the admin approves it on the server
    notify();                                            // ...and the server pushes the notification

    await waitFor(() => expect(screen.queryByText('Pending One')).not.toBeNull());
    expect(screen.queryByText('Wash & Fold')).not.toBeNull();
  });

  it('also reloads the Service Requests list, so the status flips from Awaiting to Approved', async () => {
    api.getRequests.mockResolvedValue([{ requestId: 'r1', kind: 'catalog', serviceId: 'a2', name: 'Pending One', category: 'Home', subCategory: '', price: 70, unit: 'per_item', status: 'awaiting', adminMessage: '', requestedAt: '2026-11-20T10:00:00Z' }]);
    renderPage();
    fireEvent.click(await screen.findByTestId('tab-requests'));
    expect((await screen.findByTestId('request-status')).dataset.status).toBe('awaiting');

    api.getRequests.mockResolvedValue([{ requestId: 'r1', kind: 'catalog', serviceId: 'a2', name: 'Pending One', category: 'Home', subCategory: '', price: 70, unit: 'per_item', status: 'approved', adminMessage: 'Welcome', requestedAt: '2026-11-20T10:00:00Z' }]);
    notify();
    await waitFor(() => expect(screen.getByTestId('request-status').dataset.status).toBe('approved'));
  });

  it('does not flash the loading skeleton while it refreshes in the background', async () => {
    renderPage();
    await waitFor(() => expect(screen.queryByText('Wash & Fold')).not.toBeNull());
    api.getProfile.mockResolvedValue(APPROVED_PROFILE);
    notify();
    // the list stays on screen the whole time; it is never replaced by a skeleton
    expect(screen.queryByText('Wash & Fold')).not.toBeNull();
    await waitFor(() => expect(screen.queryByText('Pending One')).not.toBeNull());
    expect(screen.queryByText('Wash & Fold')).not.toBeNull();
  });

  it('refreshes for "service_available" too, and ignores unrelated or other vendors\' notifications', async () => {
    renderPage();
    await waitFor(() => expect(screen.queryByText('Wash & Fold')).not.toBeNull());
    await new Promise((r) => setTimeout(r, 350));
    const base = api.getRequests.mock.calls.length;

    notify('order_available');              // not about services
    notify('service_update', 'someone-else'); // another vendor
    await new Promise((r) => setTimeout(r, 450));
    expect(api.getRequests.mock.calls.length).toBe(base);

    notify('service_available');
    await waitFor(() => expect(api.getRequests.mock.calls.length).toBe(base + 1));
  });

  it('a burst of notifications causes one reload, not one per notification', async () => {
    renderPage();
    await waitFor(() => expect(screen.queryByText('Wash & Fold')).not.toBeNull());
    await new Promise((r) => setTimeout(r, 350));
    const base = api.getProfile.mock.calls.length;
    notify(); notify(); notify();
    await waitFor(() => expect(api.getProfile.mock.calls.length).toBe(base + 1));
    await new Promise((r) => setTimeout(r, 450));
    expect(api.getProfile.mock.calls.length).toBe(base + 1);
  });

  it('reloads when the vendor comes back to the tab, and after the socket reconnects', async () => {
    renderPage();
    await waitFor(() => expect(screen.queryByText('Wash & Fold')).not.toBeNull());
    await new Promise((r) => setTimeout(r, 350));
    const base = api.getProfile.mock.calls.length;

    api.getProfile.mockResolvedValue(APPROVED_PROFILE);
    window.dispatchEvent(new Event('focus'));
    await waitFor(() => expect(screen.queryByText('Pending One')).not.toBeNull());
    expect(api.getProfile.mock.calls.length).toBe(base + 1);

    await new Promise((r) => setTimeout(r, 350));
    fakeSocket.io.fire('reconnect');
    await waitFor(() => expect(api.getProfile.mock.calls.length).toBe(base + 2));
  });

  it('stops listening when the page is closed', async () => {
    const { unmount } = renderPage();
    await waitFor(() => expect(screen.queryByText('Wash & Fold')).not.toBeNull());
    expect(fakeSocket.count('new_notification')).toBe(1);
    unmount();
    expect(fakeSocket.count('new_notification')).toBe(0);
    expect(fakeSocket.mgr.reconnect?.size || 0).toBe(0);
    const base = api.getProfile.mock.calls.length;
    notify();
    await new Promise((r) => setTimeout(r, 450));
    expect(api.getProfile.mock.calls.length).toBe(base);
  });
});
