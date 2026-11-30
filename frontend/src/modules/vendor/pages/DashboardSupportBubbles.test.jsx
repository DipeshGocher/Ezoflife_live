import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor, within, act } from '@testing-library/react';
import { MemoryRouter, Routes, Route, useParams } from 'react-router-dom';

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

const order = (id, status, label) => ({
  _id: id, orderId: label, status, totalAmount: 250, items: [{ name: 'Shirt', quantity: 2 }],
  createdAt: new Date(Date.now() - 3600_000).toISOString(), updatedAt: new Date().toISOString(),
});

const ORDERS = [
  order('o1', 'PROCESSING', '#IN-1'),
  order('o2', 'IN_TRANSIT', '#IN-2'),
  order('o3', 'DELIVERED', '#DONE-3'),
  order('o4', 'DELIVERED', '#DONE-4'),
];

const supportIn = (el, mustExist = false) => {
  const found = within(el).queryAllByTestId('notification-bubble').filter((b) => b.getAttribute('data-tone') === 'support');
  if (mustExist && found.length !== 1) throw new Error(`expected exactly one support bubble, found ${found.length}`);
  return found[0] || null;
};
const tab = (name) => screen.getByRole('button', { name: new RegExp(`^${name}`, 'i') });

const ChatStub = () => <p>chat for {useParams().orderId}</p>;

const renderDash = () => render(<MemoryRouter><Dashboard /></MemoryRouter>);

describe('Vendor dashboard support bubbles', () => {
  beforeEach(() => {
    Object.values(api).forEach((m) => m.mockReset());
    useSupportBadgeStore.getState().reset();
    localStorage.clear();
    localStorage.setItem('vendorData', JSON.stringify({ _id: 'v1', status: 'approved' }));
    api.getVendorOrders.mockResolvedValue(ORDERS);
    api.getPoolOrders.mockResolvedValue([]);
    api.getEarningsSummary.mockResolvedValue({});
    api.getPayoutHistory.mockResolvedValue([]);
  });

  it('puts a bubble on the section that holds the order, not on the others', async () => {
    api.getMyAwaiting.mockResolvedValue({ total: 2, tickets: [{ ticketId: 't1', orderId: 'o1' }, { ticketId: 't3', orderId: 'o3' }] });
    renderDash();

    await waitFor(() => expect(supportIn(tab('In Progress'))).not.toBeNull());
    expect(supportIn(tab('In Progress'), true).textContent).toBe('1');
    expect(supportIn(tab('Completed'), true).textContent).toBe('1');
    expect(supportIn(tab('Available'))).toBeNull();
  });

  it('counts several orders in the same section', async () => {
    api.getMyAwaiting.mockResolvedValue({ total: 2, tickets: [{ ticketId: 't1', orderId: 'o1' }, { ticketId: 't2', orderId: 'o2' }] });
    renderDash();
    await waitFor(() => expect(supportIn(tab('In Progress'), true).textContent).toBe('2'));
    expect(supportIn(tab('Completed'))).toBeNull();
  });

  it('opening the section keeps the bubble, and marks the exact order', async () => {
    api.getMyAwaiting.mockResolvedValue({ total: 1, tickets: [{ ticketId: 't1', orderId: 'o1' }] });
    renderDash();
    await waitFor(() => expect(supportIn(tab('In Progress'))).not.toBeNull());

    fireEvent.click(tab('In Progress'));

    // the tab bubble is still there after clicking into the section...
    expect(supportIn(tab('In Progress'), true).textContent).toBe('1');
    // ...and exactly one order (o1, not o2) is flagged
    await waitFor(() => expect(screen.getAllByTestId('order-support-bubble')).toHaveLength(1));
    const card = screen.getByText('#IN-1').closest('div.relative');
    expect(within(card).getByTestId('order-support-bubble')).toBeTruthy();
    expect(screen.getByText('#IN-2').closest('div.relative').querySelector('[data-testid="order-support-bubble"]')).toBeNull();
  });

  it('the bubble goes away only when the server says the action happened (vendor replied)', async () => {
    api.getMyAwaiting.mockResolvedValue({ total: 1, tickets: [{ ticketId: 't1', orderId: 'o1' }] });
    renderDash();
    await waitFor(() => expect(supportIn(tab('In Progress'))).not.toBeNull());

    // time passes / user navigates tabs: still there
    fireEvent.click(tab('Completed'));
    fireEvent.click(tab('In Progress'));
    expect(supportIn(tab('In Progress'))).not.toBeNull();

    // vendor replies in the chat -> server clears awaiting -> chat page triggers refresh
    api.getMyAwaiting.mockResolvedValue({ total: 0, tickets: [] });
    await act(async () => { await useSupportBadgeStore.getState().refresh(); });

    await waitFor(() => expect(supportIn(tab('In Progress'))).toBeNull());
    expect(screen.queryAllByTestId('order-support-bubble')).toHaveLength(0);
  });

  it('shows no bubbles at all when support has not replied to anything', async () => {
    api.getMyAwaiting.mockResolvedValue({ total: 0, tickets: [] });
    renderDash();
    await waitFor(() => expect(api.getMyAwaiting).toHaveBeenCalled());
    expect(screen.queryAllByTestId('notification-bubble').filter((b) => b.getAttribute('data-tone') === 'support')).toHaveLength(0);
  });

  it('clicking the Support replied pill opens that order chat', async () => {
    api.getMyAwaiting.mockResolvedValue({ total: 1, tickets: [{ ticketId: 't1', orderId: 'o1' }] });
    render(
      <MemoryRouter initialEntries={['/vendor/dashboard']}>
        <Routes>
          <Route path="/vendor/dashboard" element={<Dashboard />} />
          <Route path="/vendor/order-chat/:orderId" element={<ChatStub />} />
        </Routes>
      </MemoryRouter>,
    );
    await waitFor(() => expect(supportIn(tab('In Progress'))).not.toBeNull());
    fireEvent.click(tab('In Progress'));
    fireEvent.click(await screen.findByTestId('order-support-bubble'));
    expect(await screen.findByText('chat for o1')).toBeTruthy();
  });
});
