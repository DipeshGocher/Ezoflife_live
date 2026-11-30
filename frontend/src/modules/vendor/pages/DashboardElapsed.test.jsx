import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor, within, act } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';

const { api, socketMock } = vi.hoisted(() => ({
  api: {
    getVendorOrders: vi.fn(),
    getPoolOrders: vi.fn(),
    getEarningsSummary: vi.fn(),
    getPayoutHistory: vi.fn(),
    getMyAwaiting: vi.fn(),
  },
  socketMock: { on: vi.fn(), off: vi.fn(), emit: vi.fn(), connected: false, connect: vi.fn(), disconnect: vi.fn() },
}));

vi.mock('../../../lib/api', () => ({
  orderApi: { getVendorOrders: (...a) => api.getVendorOrders(...a), getPoolOrders: (...a) => api.getPoolOrders(...a) },
  authApi: { updateFcmToken: vi.fn() },
  vendorPaymentApi: { getEarningsSummary: (...a) => api.getEarningsSummary(...a), getPayoutHistory: (...a) => api.getPayoutHistory(...a) },
  ticketApi: { getMyAwaiting: (...a) => api.getMyAwaiting(...a) },
}));
vi.mock('../../../lib/socket', () => ({ default: socketMock, subscribeSocketRooms: () => () => {} }));
vi.mock('../../../lib/firebase', () => ({ requestForToken: vi.fn().mockResolvedValue(null) }));
vi.mock('../components/VendorHeader', () => ({ default: () => <header>header</header> }));
vi.mock('../components/InvoicePreview', () => ({ default: () => null }));
vi.mock('../../../shared/stores/notificationStore', () => ({
  default: () => ({ fetchNotifications: vi.fn().mockResolvedValue(undefined) }),
}));

import Dashboard from './Dashboard';
import useSupportBadgeStore from '../../../shared/stores/supportBadgeStore';

const HOUR = 3600_000;
const orderAged = (id, status, ageMs) => ({
  _id: id, orderId: '#' + id, status, totalAmount: 552, items: [{ name: 'Shirt', quantity: 2 }],
  createdAt: new Date(Date.now() - ageMs).toISOString(), updatedAt: new Date().toISOString(),
});

const tab = (name) => screen.getByRole('button', { name: new RegExp(`^${name}`, 'i') });
const openInProgress = async () => {
  render(<MemoryRouter><Dashboard /></MemoryRouter>);
  await waitFor(() => expect(within(tab('In Progress')).getAllByText('1')).toBeTruthy());
  fireEvent.click(tab('In Progress'));
  await waitFor(() => expect(screen.getAllByText(/Time elapsed/i).length).toBeGreaterThan(0));
};

describe('vendor dashboard: time elapsed reads in days, not hundreds of hours', () => {
  beforeEach(() => {
    Object.values(api).forEach((m) => m.mockReset());
    useSupportBadgeStore.getState().reset();
    localStorage.clear();
    localStorage.setItem('vendorData', JSON.stringify({ _id: 'v1', status: 'approved' }));
    api.getPoolOrders.mockResolvedValue([]);
    api.getEarningsSummary.mockResolvedValue({});
    api.getPayoutHistory.mockResolvedValue([]);
    api.getMyAwaiting.mockResolvedValue({ total: 0, tickets: [] });
  });

  it('an order that has been open for 616h 18m shows 25d 16h (the reported case)', async () => {
    api.getVendorOrders.mockResolvedValue([orderAged('ON-4442', 'READY_FOR_DISPATCH', 616 * HOUR + 18 * 60_000)]);
    await openInProgress();
    expect(document.body.textContent).toContain('25d 16h');
    expect(document.body.textContent).not.toMatch(/616h/);
  });

  it('a young order still shows hours and minutes', async () => {
    api.getVendorOrders.mockResolvedValue([orderAged('ON-1', 'PROCESSING', 3 * HOUR + 5 * 60_000)]);
    await openInProgress();
    expect(document.body.textContent).toMatch(/3h [5-6]m/);
  });
});
