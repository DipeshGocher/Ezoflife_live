import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';

const { api, toast } = vi.hoisted(() => ({
  api: { getSupplierOrders: vi.fn(), reject: vi.fn() },
  toast: Object.assign(vi.fn(), { success: vi.fn(), error: vi.fn() }),
}));
vi.mock('../../../lib/api', () => ({
  b2bOrderApi: { getSupplierOrders: (...a) => api.getSupplierOrders(...a), reject: (...a) => api.reject(...a), updateStatus: vi.fn(), updateDeliveryDate: vi.fn() },
  authApi: { getProfile: vi.fn(async () => ({})) },
}));
vi.mock('react-hot-toast', () => ({ default: toast }));
vi.mock('../../../shared/stores/notificationStore', () => {
  const state = { fetchNotifications: vi.fn(), unreadCount: 0, notifications: [] };
  const useStore = (selector) => (typeof selector === 'function' ? selector(state) : state);
  useStore.getState = () => state;
  return { default: useStore };
});

import SupplierDashboard from './SupplierDashboard';

const base = { vendor: { displayName: 'Vendor One' }, createdAt: '2026-12-01T10:00:00Z', updatedAt: '2026-12-02T10:00:00Z', totalAmount: 500, items: [{ name: 'Rice', quantity: 2 }], supplier: 'sup1' };
const delivered = { ...base, _id: 'd1', b2bOrderId: 'B2B-DELIVERED', status: 'DELIVERED' };
const rejected = { ...base, _id: 'r1', b2bOrderId: 'B2B-REJECTED', status: 'REJECTED', rejection: { reason: 'Stock khatam ho gaya', rejectedAt: '2026-12-02T09:00:00Z' } };

beforeEach(() => {
  vi.clearAllMocks();
  localStorage.setItem('supplierData', JSON.stringify({ _id: 'sup1' }));
  api.getSupplierOrders.mockResolvedValue([delivered, rejected]);
});

const openCompleted = async () => {
  render(<MemoryRouter><SupplierDashboard /></MemoryRouter>);
  fireEvent.click(await screen.findByText('Completed'));
  await screen.findByText('#B2B-REJECTED');
};
const card = (id) => screen.getByText('#' + id).closest('div.relative');

describe('supplier dashboard: rejected orders in the Completed tab', () => {
  it('a rejected order is marked with a red "Rejected" label and shows the reason', async () => {
    await openCompleted();
    const c = within(card('B2B-REJECTED'));
    expect(c.getByTestId('rejected-badge').textContent).toBe('Rejected');
    expect(c.getByTestId('rejection-note').textContent).toContain('Reason: Stock khatam ho gaya');
    expect(c.getByTestId('rejection-note').textContent).toMatch(/You rejected this order on/);
  });

  it('a rejected order has no invoice download and no delivery timer', async () => {
    await openCompleted();
    const c = within(card('B2B-REJECTED'));
    expect(c.queryByText('Download Invoice')).toBeNull();
    expect(c.queryByText('Time for Delivery')).toBeNull();
  });

  it('a delivered order is unchanged: no label, invoice and delivery timer still there', async () => {
    await openCompleted();
    const c = within(card('B2B-DELIVERED'));
    expect(c.queryByTestId('rejected-badge')).toBeNull();
    expect(c.queryByTestId('rejection-note')).toBeNull();
    expect(c.getByText('Download Invoice')).toBeTruthy();
    expect(c.getByText('Time for Delivery')).toBeTruthy();
  });

  it('an old rejected order with no saved reason still reads sensibly', async () => {
    api.getSupplierOrders.mockResolvedValue([{ ...rejected, rejection: undefined }]);
    await openCompleted();
    expect(within(card('B2B-REJECTED')).getByTestId('rejection-note').textContent).toContain('No reason was recorded.');
  });
});
