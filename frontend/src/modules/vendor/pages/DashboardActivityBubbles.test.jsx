import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor, within } from '@testing-library/react';
import { MemoryRouter, Routes, Route } from 'react-router-dom';

const { api, socketMock } = vi.hoisted(() => ({
  api: {
    getVendorOrders: vi.fn(),
    getPoolOrders: vi.fn(),
    vendorAcceptOrder: vi.fn(),
    getEarningsSummary: vi.fn(),
    getPayoutHistory: vi.fn(),
    getMyAwaiting: vi.fn(),
  },
  socketMock: { on: vi.fn(), off: vi.fn(), emit: vi.fn(), connected: false, connect: vi.fn(), disconnect: vi.fn() },
}));

vi.mock('../../../lib/api', () => ({
  orderApi: {
    getVendorOrders: (...a) => api.getVendorOrders(...a),
    getPoolOrders: (...a) => api.getPoolOrders(...a),
    vendorAcceptOrder: (...a) => api.vendorAcceptOrder(...a),
  },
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
vi.mock('../../../shared/stores/appDialogStore', () => ({ appDialog: { alert: vi.fn().mockResolvedValue(true), confirm: vi.fn().mockResolvedValue(true) } }));

import Dashboard from './Dashboard';
import useSupportBadgeStore from '../../../shared/stores/supportBadgeStore';

const mk = (id, status, label = id) => ({
  _id: id, orderId: `#${label}`, status, totalAmount: 250, items: [{ name: 'Shirt', quantity: 1 }],
  createdAt: new Date(Date.now() - 3600_000).toISOString(), updatedAt: new Date().toISOString(),
});
const pool = (id) => ({ ...mk(id, 'ORDER_PLACED'), pickupAddress: '1 Road', dropAddress: '1 Road' });

const tab = (name) => screen.getByRole('button', { name: new RegExp(`^${name}`, 'i') });
const activityBubble = (name) => {
  const hit = within(tab(name)).queryAllByTestId('notification-bubble').find((b) => b.getAttribute('data-tone') === 'activity');
  if (!hit) return null;
  // a plain dot: no number on screen, the count is in its accessible label ("3 orders you have not opened yet")
  expect(hit.getAttribute('data-dot')).toBe('true');
  expect(hit.textContent).toBe('');
  return hit.getAttribute('aria-label').match(/^(\d+)/)[1];
};
const supportBubble = (name) => {
  const hit = within(tab(name)).queryAllByTestId('notification-bubble').find((b) => b.getAttribute('data-tone') === 'support');
  return hit ? hit.textContent : null;
};

const Stub = () => <p>order details page</p>;
const mount = (initialTab) => render(
  <MemoryRouter initialEntries={[{ pathname: '/vendor/dashboard', state: initialTab ? { initialTab } : undefined }]}>
    <Routes>
      <Route path="/vendor/dashboard" element={<Dashboard />} />
      <Route path="/vendor/order/:id" element={<Stub />} />
    </Routes>
  </MemoryRouter>,
);

beforeEach(() => {
  vi.clearAllMocks();
  localStorage.clear();
  useSupportBadgeStore.getState().reset();
  localStorage.setItem('vendorData', JSON.stringify({ _id: 'v1', status: 'approved' }));
  api.getEarningsSummary.mockResolvedValue({});
  api.getPayoutHistory.mockResolvedValue([]);
  api.getMyAwaiting.mockResolvedValue({ total: 0, tickets: [] });
  api.getPoolOrders.mockResolvedValue([]);
  api.getVendorOrders.mockResolvedValue([]);
});

describe('Available: a bubble for each new order, gone once it is accepted or rejected', () => {
  it('the tab shows how many orders wait for a decision, and every order card has its own bubble', async () => {
    api.getPoolOrders.mockResolvedValue([pool('n1'), pool('n2')]);
    mount();
    await waitFor(() => expect(activityBubble('Available')).toBe('2'));
    const cardBubbles = screen.getAllByTestId('notification-bubble').filter((b) => b.getAttribute('aria-label') === '1 new order waiting for your decision');
    expect(cardBubbles).toHaveLength(2);
    expect(activityBubble('In Progress')).toBeNull();
    expect(activityBubble('Completed')).toBeNull();
  });

  it('accepting an order takes its bubble away (and it appears under In Progress)', async () => {
    api.getPoolOrders.mockResolvedValueOnce([pool('n1'), pool('n2')]).mockResolvedValue([pool('n2')]);
    api.getVendorOrders.mockResolvedValueOnce([]).mockResolvedValue([mk('n1', 'PICKUP_ASSIGNED')]);
    api.vendorAcceptOrder.mockResolvedValue({});
    mount();
    await waitFor(() => expect(activityBubble('Available')).toBe('2'));
    fireEvent.click(screen.getAllByRole('button', { name: /accept/i })[0]);
    await waitFor(() => expect(api.vendorAcceptOrder).toHaveBeenCalled());
    await waitFor(() => expect(activityBubble('Available')).toBe('1'));
    await waitFor(() => expect(activityBubble('In Progress')).toBe('1'));
  });

  it('no orders, no bubble', async () => {
    mount();
    await waitFor(() => expect(api.getPoolOrders).toHaveBeenCalled());
    expect(activityBubble('Available')).toBeNull();
  });
});

describe('In Progress: the count of orders not opened yet; opening one clears its bubble', () => {
  const three = () => [mk('p1', 'PROCESSING', 'P1'), mk('p2', 'READY_FOR_DISPATCH', 'P2'), mk('p3', 'IN_TRANSIT', 'P3')];

  it('shows 3 for three unopened orders, with a bubble on each order', async () => {
    api.getVendorOrders.mockResolvedValue(three());
    mount('In Progress');
    await waitFor(() => expect(activityBubble('In Progress')).toBe('3'));
    const viewButtons = screen.getAllByRole('button', { name: /view order/i });
    expect(viewButtons).toHaveLength(3);
    viewButtons.forEach((b) => expect(within(b).getByTestId('notification-bubble').getAttribute('data-tone')).toBe('activity'));
  });

  it('View order opens it, counts the tab down to 2, and the bubble is gone when the vendor comes back', async () => {
    api.getVendorOrders.mockResolvedValue(three());
    const first = mount('In Progress');
    await waitFor(() => expect(activityBubble('In Progress')).toBe('3'));
    fireEvent.click(screen.getAllByRole('button', { name: /view order/i })[0]);
    expect(await screen.findByText('order details page')).toBeTruthy();
    first.unmount();

    mount('In Progress');
    await waitFor(() => expect(activityBubble('In Progress')).toBe('2'));
    const viewButtons = screen.getAllByRole('button', { name: /view order/i });
    expect(viewButtons.filter((b) => within(b).queryByTestId('notification-bubble'))).toHaveLength(2);
  });

  it('looking at the tab does not clear it: only opening the orders does', async () => {
    api.getVendorOrders.mockResolvedValue(three());
    mount('In Progress');
    await waitFor(() => expect(activityBubble('In Progress')).toBe('3'));
    fireEvent.click(tab('Completed'));
    fireEvent.click(tab('In Progress'));
    expect(activityBubble('In Progress')).toBe('3');
  });

  it('a newly accepted order adds to the count', async () => {
    api.getVendorOrders.mockResolvedValueOnce(three());
    const first = mount('In Progress');
    await waitFor(() => expect(activityBubble('In Progress')).toBe('3'));
    for (const button of screen.getAllByRole('button', { name: /view order/i })) { fireEvent.click(button); first.unmount(); break; }
    api.getVendorOrders.mockResolvedValue([...three(), mk('p4', 'PROCESSING', 'P4')]);
    mount('In Progress');
    await waitFor(() => expect(activityBubble('In Progress')).toBe('3'));
  });

  it('is separate from the red support bubble, which keeps its own rule', async () => {
    api.getVendorOrders.mockResolvedValue([mk('p1', 'PROCESSING', 'P1')]);
    api.getMyAwaiting.mockResolvedValue({ total: 1, tickets: [{ ticketId: 't1', orderId: 'p1' }] });
    mount('In Progress');
    await waitFor(() => expect(supportBubble('In Progress')).toBe('1'));
    expect(activityBubble('In Progress')).toBe('1');
    fireEvent.click(screen.getAllByRole('button', { name: /view order/i })[0]);
    await screen.findByText('order details page');
    // opening the order settles the "new" bubble, but support is still waiting on the vendor
    expect(useSupportBadgeStore.getState().tickets).toHaveLength(1);
  });
});

describe('Completed: a bubble when an order finishes, gone as soon as the section is tapped', () => {
  it('orders that were already finished do not make a bubble the first time', async () => {
    api.getVendorOrders.mockResolvedValue([mk('d1', 'DELIVERED'), mk('d2', 'DELIVERED')]);
    mount();
    await waitFor(() => expect(api.getVendorOrders).toHaveBeenCalled());
    await waitFor(() => expect(tab('Completed').textContent).toMatch(/2/));
    expect(activityBubble('Completed')).toBeNull();
  });

  it('an order that completes later raises the bubble; tapping Completed clears it and it stays cleared', async () => {
    api.getVendorOrders.mockResolvedValueOnce([mk('d1', 'DELIVERED')]);
    const first = mount();
    await waitFor(() => expect(tab('Completed').textContent).toMatch(/1/));
    first.unmount();

    api.getVendorOrders.mockResolvedValue([mk('d1', 'DELIVERED'), mk('d2', 'DELIVERED')]);
    const second = mount();
    await waitFor(() => expect(activityBubble('Completed')).toBe('1'));
    fireEvent.click(tab('Completed'));
    await waitFor(() => expect(activityBubble('Completed')).toBeNull());
    second.unmount();

    mount();
    await waitFor(() => expect(tab('Completed').textContent).toMatch(/2/));
    expect(activityBubble('Completed')).toBeNull();
  });
});
