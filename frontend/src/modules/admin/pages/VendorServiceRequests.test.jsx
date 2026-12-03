import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';

const { api, toast, fakeSocket } = vi.hoisted(() => {
  const handlers = {};
  return {
    api: { getRequests: vi.fn(), updateStatus: vi.fn(), updateService: vi.fn(), getCategories: vi.fn() },
    toast: { success: vi.fn(), error: vi.fn() },
    fakeSocket: {
      handlers,
      on: (e, fn) => { (handlers[e] ||= new Set()).add(fn); },
      off: (e, fn) => { handlers[e]?.delete(fn); },
      emit: (e, d) => [...(handlers[e] || [])].forEach((fn) => fn(d)),
      count: (e) => (handlers[e] ? handlers[e].size : 0),
    },
  };
});
vi.mock('../../../lib/api', () => ({
  adminApi: {
    getVendorServiceRequests: (...a) => api.getRequests(...a),
    updateServiceStatus: (...a) => api.updateStatus(...a),
  },
  serviceApi: { update: (...a) => api.updateService(...a) },
  categoryApi: { getAll: (...a) => api.getCategories(...a) },
}));
vi.mock('../../../lib/socket', () => ({ default: fakeSocket }));
vi.mock('react-hot-toast', () => ({ default: toast }));

import VendorServiceRequests from './VendorServiceRequests';

const CATALOG = {
  _id: 'v1:m1', kind: 'catalog', serviceId: 'm1',
  vendorId: { _id: 'v1', displayName: 'Ujjwal', phone: '9000000001', shopDetails: { name: 'Ujjwal Laundry' } },
  name: 'Cotton shirt', category: 'Laundry', subCategory: 'Household', basePrice: 500, unit: 'item', description: 'Hand finished',
  createdAt: '2026-12-03T10:00:00Z',
};
const CUSTOM = {
  _id: 's9', kind: 'custom', serviceId: 's9',
  vendorId: { _id: 'v1', displayName: 'Ujjwal', phone: '9000000001', shopDetails: { name: 'Ujjwal Laundry' } },
  name: 'Shoe cleaning', category: 'Wash', subCategory: 'Shoes', basePrice: 500, unit: 'Piece', description: '',
  createdAt: '2026-12-03T11:00:00Z',
};

const CATEGORIES = [
  { _id: 'c1', mainCategory: 'Laundry', subCategory: 'Household', isActive: true },
  { _id: 'c2', mainCategory: 'Laundry', subCategory: 'Wash', isActive: true },
  { _id: 'c3', mainCategory: 'Dry Cleaning', subCategory: 'Accessories', isActive: true },
  { _id: 'c4', mainCategory: 'Old Stuff', subCategory: 'Gone', isActive: false },
];

const renderPage = () => render(<MemoryRouter><VendorServiceRequests /></MemoryRouter>);
// the row in the table (the name can also appear in the open approve / reject window)
const rowOf = async (name) => { await screen.findAllByText(name); return screen.getAllByText(name).map((e) => e.closest('tr')).find(Boolean); };
const inTable = (name) => screen.queryAllByText(name).filter((e) => e.closest('tr'));

describe('Admin "Vendor Service Request" page', () => {
  beforeEach(() => {
    Object.values(api).forEach((m) => m.mockReset());
    toast.success.mockReset();
    toast.error.mockReset();
    Object.keys(fakeSocket.handlers).forEach((k) => delete fakeSocket.handlers[k]);
    api.getRequests.mockResolvedValue([CUSTOM, CATALOG]);
    api.updateStatus.mockResolvedValue({ message: 'ok' });
    api.updateService.mockResolvedValue({});
    api.getCategories.mockResolvedValue(CATEGORIES);
  });

  it('lists the catalogue "Provide this service" request next to the new-service one (the reported bug)', async () => {
    renderPage();
    expect(await screen.findByText('Cotton shirt')).toBeTruthy();
    expect(screen.getByText('Shoe cleaning')).toBeTruthy();
    expect(screen.getAllByText('Ujjwal Laundry')).toHaveLength(2);
    expect(api.getRequests).toHaveBeenCalledTimes(1);
  });

  it('tags each row so the admin can tell the two kinds apart', async () => {
    renderPage();
    const cat = within(await rowOf('Cotton shirt')).getByTestId('request-kind');
    const cus = within(await rowOf('Shoe cleaning')).getByTestId('request-kind');
    expect(cat.dataset.kind).toBe('catalog');
    expect(cat.textContent).toBe('From catalogue');
    expect(cus.dataset.kind).toBe('custom');
    expect(cus.textContent).toBe('New service');
  });

  it('shows the price and unit of a catalogue request', async () => {
    renderPage();
    const row = await rowOf('Cotton shirt');
    expect(row.textContent).toMatch(/₹500/);
    expect(row.textContent).toMatch(/item/);
    expect(row.textContent).toMatch(/Hand finished/);
  });

  it('approving a catalogue request decides it on the VENDOR (not as a Service document) and refreshes the queue', async () => {
    renderPage();
    fireEvent.click(within(await rowOf('Cotton shirt')).getByRole('button', { name: 'Approve' }));
    expect(screen.getByTestId('approve-note').textContent).toMatch(/Only they are notified/i);
    expect(screen.getByTestId('approve-note').textContent).not.toMatch(/every vendor/i);
    fireEvent.change(screen.getByPlaceholderText(/congratulations message/i), { target: { value: 'Welcome aboard' } });

    api.getRequests.mockResolvedValue([CUSTOM]); // after the decision it has left the queue
    fireEvent.click(screen.getByRole('button', { name: 'Approve & Send' }));

    await waitFor(() => expect(api.updateStatus).toHaveBeenCalledWith('v1', 'm1', { status: 'approved', message: 'Welcome aboard' }));
    expect(api.updateService).not.toHaveBeenCalled();
    await waitFor(() => expect(inTable('Cotton shirt')).toHaveLength(0));
    expect(inTable('Shoe cleaning')).toHaveLength(1);
    expect(toast.success).toHaveBeenCalledWith(expect.stringMatching(/approved successfully/i));
  });

  it('rejecting a catalogue request sends the reason', async () => {
    renderPage();
    fireEvent.click(within(await rowOf('Cotton shirt')).getByRole('button', { name: 'Reject' }));
    fireEvent.change(screen.getByPlaceholderText(/reason for rejection/i), { target: { value: 'Need a steam press' } });
    fireEvent.click(screen.getByRole('button', { name: 'Reject & Send' }));
    await waitFor(() => expect(api.updateStatus).toHaveBeenCalledWith('v1', 'm1', { status: 'rejected', message: 'Need a steam press' }));
    expect(api.updateService).not.toHaveBeenCalled();
  });

  it('approving a NEW service still goes through the service update, with the catalogue-wide note', async () => {
    renderPage();
    fireEvent.click(within(await rowOf('Shoe cleaning')).getByRole('button', { name: 'Approve' }));
    expect(screen.getByTestId('approve-note').textContent).toMatch(/every vendor/i);
    fireEvent.change(screen.getByPlaceholderText(/congratulations message/i), { target: { value: 'ok' } });
    fireEvent.click(screen.getByRole('button', { name: 'Approve & Send' }));
    await waitFor(() => expect(api.updateService).toHaveBeenCalledWith('s9', { approvalStatus: 'Approved', status: 'Inactive', adminMessage: 'ok', category: 'Wash', subCategory: 'Shoes' }));
    expect(api.updateStatus).not.toHaveBeenCalled();
  });

  it('a message is required, and Cancel closes the window without deciding anything', async () => {
    renderPage();
    fireEvent.click(within(await rowOf('Cotton shirt')).getByRole('button', { name: 'Approve' }));
    expect(screen.getByRole('button', { name: 'Approve & Send' }).disabled).toBe(true);
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Approve & Send' })).toBeNull());
    expect(api.updateStatus).not.toHaveBeenCalled();
    expect(api.updateService).not.toHaveBeenCalled();
  });

  it('a failed decision shows an error and keeps the request in the queue', async () => {
    api.updateStatus.mockRejectedValue(new Error('boom'));
    renderPage();
    fireEvent.click(within(await rowOf('Cotton shirt')).getByRole('button', { name: 'Approve' }));
    fireEvent.change(screen.getByPlaceholderText(/congratulations message/i), { target: { value: 'ok' } });
    fireEvent.click(screen.getByRole('button', { name: 'Approve & Send' }));
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith(expect.stringMatching(/Action failed/i)));
    expect(inTable('Cotton shirt')).toHaveLength(1);
  });

  it('shows the empty state when nothing is waiting', async () => {
    api.getRequests.mockResolvedValue([]);
    renderPage();
    expect(await screen.findByText(/No pending vendor service requests found/i)).toBeTruthy();
  });

  it('shows a new request by itself when a vendor asks (no reload), without flashing the loading state', async () => {
    api.getRequests.mockResolvedValue([CUSTOM]);
    renderPage();
    await screen.findByText('Shoe cleaning');
    expect(screen.queryByText('Cotton shirt')).toBeNull();

    api.getRequests.mockResolvedValue([CUSTOM, CATALOG]);
    fakeSocket.emit('new_notification', { role: 'admin', notification: { type: 'service_update', title: 'Vendor wants to provide a service' } });
    expect(screen.queryByText(/Loading Service Requests/i)).toBeNull();
    expect(await screen.findByText('Cotton shirt')).toBeTruthy();
  });

  it('ignores other kinds of notification, and stops listening when closed', async () => {
    const { unmount } = renderPage();
    await screen.findByText('Cotton shirt');
    const base = api.getRequests.mock.calls.length;
    fakeSocket.emit('new_notification', { role: 'admin', notification: { type: 'order_available' } });
    await new Promise((r) => setTimeout(r, 450));
    expect(api.getRequests.mock.calls.length).toBe(base);
    expect(fakeSocket.count('new_notification')).toBe(1);
    unmount();
    expect(fakeSocket.count('new_notification')).toBe(0);
  });

  it('filters by vendor still work on the combined list (vendor name filter options include both kinds)', async () => {
    api.getRequests.mockResolvedValue([CUSTOM, { ...CATALOG, _id: 'v2:m1', vendorId: { _id: 'v2', displayName: 'Other', phone: '9', shopDetails: { name: 'Other Laundry' } } }]);
    renderPage();
    expect(await screen.findByText('Other Laundry')).toBeTruthy();
    expect(screen.getByText('Ujjwal Laundry')).toBeTruthy();
  });
});

describe('Admin can correct the Category and Sub Category of a NEW service when approving it', () => {
  const optionsOf = (id) => [...document.querySelectorAll(`#${id} option`)].map((o) => o.value);
  const openApprove = async (name) => fireEvent.click(within(await rowOf(name)).getByRole('button', { name: 'Approve' }));
  const type = (testId, value) => fireEvent.change(screen.getByTestId(testId), { target: { value } });
  const fillMessage = () => fireEvent.change(screen.getByPlaceholderText(/congratulations message/i), { target: { value: 'ok' } });

  beforeEach(() => {
    Object.values(api).forEach((m) => m.mockReset());
    Object.keys(fakeSocket.handlers).forEach((k) => delete fakeSocket.handlers[k]);
    api.getRequests.mockResolvedValue([CUSTOM, CATALOG]);
    api.updateStatus.mockResolvedValue({});
    api.updateService.mockResolvedValue({});
    api.getCategories.mockResolvedValue(CATEGORIES);
  });

  it('the approve window for a new service shows both fields, already filled with what the vendor wrote', async () => {
    renderPage();
    await openApprove('Shoe cleaning');
    expect(screen.getByTestId('edit-category').value).toBe('Wash');
    expect(screen.getByTestId('edit-subcategory').value).toBe('Shoes');
  });

  it('they are NOT shown for a catalogue request, nor when rejecting', async () => {
    renderPage();
    await openApprove('Cotton shirt');
    expect(screen.queryByTestId('edit-category')).toBeNull();
    expect(screen.queryByTestId('edit-subcategory')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Approve & Send' })).toBeNull());

    fireEvent.click(within(await rowOf('Shoe cleaning')).getByRole('button', { name: 'Reject' }));
    expect(screen.queryByTestId('edit-category')).toBeNull();
  });

  it('the admin can change both, and the CHANGED values are what gets sent with the approval', async () => {
    renderPage();
    await openApprove('Shoe cleaning');
    type('edit-category', 'Dry Cleaning');
    type('edit-subcategory', 'Accessories');
    fillMessage();
    fireEvent.click(screen.getByRole('button', { name: 'Approve & Send' }));
    await waitFor(() => expect(api.updateService).toHaveBeenCalledWith('s9', { approvalStatus: 'Approved', status: 'Inactive', adminMessage: 'ok', category: 'Dry Cleaning', subCategory: 'Accessories' }));
    expect(api.updateStatus).not.toHaveBeenCalled();
  });

  it('leaving them as they are sends the vendor\'s own values', async () => {
    renderPage();
    await openApprove('Shoe cleaning');
    fillMessage();
    fireEvent.click(screen.getByRole('button', { name: 'Approve & Send' }));
    await waitFor(() => expect(api.updateService).toHaveBeenCalledWith('s9', expect.objectContaining({ category: 'Wash', subCategory: 'Shoes' })));
  });

  it('extra spaces around the typed values are trimmed before sending', async () => {
    renderPage();
    await openApprove('Shoe cleaning');
    type('edit-category', '  Premium Care  ');
    type('edit-subcategory', ' Leather ');
    fillMessage();
    fireEvent.click(screen.getByRole('button', { name: 'Approve & Send' }));
    await waitFor(() => expect(api.updateService).toHaveBeenCalledWith('s9', expect.objectContaining({ category: 'Premium Care', subCategory: 'Leather' })));
  });

  it('a brand-new category can be typed (it is not limited to the existing ones)', async () => {
    renderPage();
    await openApprove('Shoe cleaning');
    type('edit-category', 'Bridal');
    type('edit-subcategory', 'Gowns');
    fillMessage();
    fireEvent.click(screen.getByRole('button', { name: 'Approve & Send' }));
    await waitFor(() => expect(api.updateService).toHaveBeenCalledWith('s9', expect.objectContaining({ category: 'Bridal', subCategory: 'Gowns' })));
  });

  it('suggests the existing active categories, and only the sub-categories of the chosen category', async () => {
    renderPage();
    await openApprove('Shoe cleaning');
    await waitFor(() => expect(optionsOf('approve-category-options')).toEqual(['Dry Cleaning', 'Laundry'])); // no inactive "Old Stuff"
    type('edit-category', 'Laundry');
    expect(optionsOf('approve-subcategory-options')).toEqual(['Household', 'Wash']);
    type('edit-category', 'dry cleaning'); // case does not matter
    expect(optionsOf('approve-subcategory-options')).toEqual(['Accessories']);
    type('edit-category', 'Something new');
    expect(optionsOf('approve-subcategory-options')).toEqual([]);
  });

  it('Approve stays disabled while the category or sub-category is empty', async () => {
    renderPage();
    await openApprove('Shoe cleaning');
    fillMessage();
    const btn = () => screen.getByRole('button', { name: 'Approve & Send' });
    expect(btn().disabled).toBe(false);
    type('edit-category', '   ');
    expect(btn().disabled).toBe(true);
    type('edit-category', 'Wash');
    type('edit-subcategory', '');
    expect(btn().disabled).toBe(true);
    type('edit-subcategory', 'Shoes');
    expect(btn().disabled).toBe(false);
  });

  it('a rejection sends no category at all', async () => {
    renderPage();
    fireEvent.click(within(await rowOf('Shoe cleaning')).getByRole('button', { name: 'Reject' }));
    fireEvent.change(screen.getByPlaceholderText(/reason for rejection/i), { target: { value: 'no' } });
    fireEvent.click(screen.getByRole('button', { name: 'Reject & Send' }));
    await waitFor(() => expect(api.updateService).toHaveBeenCalledWith('s9', { approvalStatus: 'Rejected', status: 'Inactive', adminMessage: 'no' }));
  });

  it('each request opens with its OWN category, not the previous one\'s edit', async () => {
    api.getRequests.mockResolvedValue([CUSTOM, { ...CUSTOM, _id: 's10', serviceId: 's10', name: 'Bag cleaning', category: 'Dry Cleaning', subCategory: 'Accessories' }]);
    renderPage();
    await openApprove('Shoe cleaning');
    type('edit-category', 'Edited');
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    await waitFor(() => expect(screen.queryByTestId('edit-category')).toBeNull());
    await openApprove('Bag cleaning');
    expect(screen.getByTestId('edit-category').value).toBe('Dry Cleaning');
    expect(screen.getByTestId('edit-subcategory').value).toBe('Accessories');
  });

  it('still works when the list of categories cannot be loaded (suggestions are optional)', async () => {
    api.getCategories.mockRejectedValue(new Error('offline'));
    renderPage();
    await openApprove('Shoe cleaning');
    expect(optionsOf('approve-category-options')).toEqual([]);
    type('edit-category', 'Premium Care');
    fillMessage();
    fireEvent.click(screen.getByRole('button', { name: 'Approve & Send' }));
    await waitFor(() => expect(api.updateService).toHaveBeenCalledWith('s9', expect.objectContaining({ category: 'Premium Care' })));
  });
});
