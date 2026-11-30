import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor, within, act } from '@testing-library/react';
import { MemoryRouter, Routes, Route, useParams } from 'react-router-dom';

const { api, socketMock } = vi.hoisted(() => ({
  api: { getMyOrders: vi.fn(), getConfig: vi.fn(), getMyAwaiting: vi.fn() },
  socketMock: { on: vi.fn(), off: vi.fn() },
}));

vi.mock('../../../lib/api', () => ({
  orderApi: { getMyOrders: (...a) => api.getMyOrders(...a), cancelOrder: vi.fn() },
  adminApi: { getConfig: (...a) => api.getConfig(...a) },
  ticketApi: { getMyAwaiting: (...a) => api.getMyAwaiting(...a) },
}));
vi.mock('../../../lib/socket', () => ({ default: socketMock }));
vi.mock('../../../lib/customerInvoiceHtml', () => ({ renderCustomerInvoiceHtml: vi.fn() }));
vi.mock('react-hot-toast', () => ({ toast: { success: vi.fn(), error: vi.fn() }, default: { success: vi.fn(), error: vi.fn() } }));

import OrdersHistoryPage from './OrdersHistoryPage';
import useSupportBadgeStore from '../../../shared/stores/supportBadgeStore';

const order = (id, status, label) => ({
  _id: id, orderId: label, status, totalAmount: 300, items: [{ name: 'Shirt', quantity: 1, price: 100 }],
  createdAt: new Date().toISOString(), vendor: { displayName: 'Clean Co' },
});

const ChatStub = () => <p>chat for {useParams().orderId}</p>;
const renderPage = () => render(
  <MemoryRouter initialEntries={['/user/orders']}>
    <Routes>
      <Route path="/user/orders" element={<OrdersHistoryPage />} />
      <Route path="/user/chat/:orderId" element={<ChatStub />} />
    </Routes>
  </MemoryRouter>,
);
const tabBtn = (name) => screen.getByRole('button', { name: new RegExp(name, 'i') });

describe('Customer orders support bubbles', () => {
  beforeEach(() => {
    Object.values(api).forEach((m) => m.mockReset());
    useSupportBadgeStore.getState().reset();
    localStorage.clear();
    localStorage.setItem('user', JSON.stringify({ _id: 'c1' }));
    api.getConfig.mockResolvedValue([]);
    api.getMyOrders.mockResolvedValue([
      order('a1', 'PROCESSING', '#ACT-1'),
      order('a2', 'IN_TRANSIT', '#ACT-2'),
      order('p1', 'DELIVERED', '#PAST-1'),
    ]);
  });

  it('bubbles the tab that holds the replied-to order, per order, same logic as the vendor', async () => {
    api.getMyAwaiting.mockResolvedValue({ total: 2, tickets: [{ ticketId: 't1', orderId: 'a1' }, { ticketId: 't2', orderId: 'p1' }] });
    renderPage();

    await waitFor(() => expect(within(tabBtn('Active Orders')).queryByTestId('notification-bubble')).not.toBeNull());
    // the customer sees a plain dot, never a number
    for (const name of ['Active Orders', 'Past Orders']) {
      const dot = within(tabBtn(name)).getByTestId('notification-bubble');
      expect(dot.getAttribute('data-dot')).toBe('true');
      expect(dot.textContent).toBe('');
      expect(dot.getAttribute('aria-label')).toMatch(/^1 /);
    }

    // exact order: only #ACT-1 has a bubble on its chat icon, #ACT-2 does not
    const chat1 = screen.getAllByRole('button', { name: /Chat/ }).filter((b) => b.getAttribute('aria-label')?.includes('support replied'));
    expect(chat1).toHaveLength(1);
    expect(within(chat1[0]).getByTestId('notification-bubble')).toBeTruthy();
  });

  it('opening the tab does not clear the bubble; a past order gets an "Open chat" entry point', async () => {
    api.getMyAwaiting.mockResolvedValue({ total: 1, tickets: [{ ticketId: 't2', orderId: 'p1' }] });
    renderPage();
    await waitFor(() => expect(within(tabBtn('Past Orders')).queryByTestId('notification-bubble')).not.toBeNull());

    fireEvent.click(tabBtn('Past Orders'));
    expect(within(tabBtn('Past Orders')).getByTestId('notification-bubble')).toBeTruthy();

    fireEvent.click(await screen.findByTestId('order-support-bubble'));
    expect(await screen.findByText('chat for p1')).toBeTruthy();
  });

  it('the bubble clears when the server reports the customer has replied', async () => {
    api.getMyAwaiting.mockResolvedValue({ total: 1, tickets: [{ ticketId: 't1', orderId: 'a1' }] });
    renderPage();
    await waitFor(() => expect(within(tabBtn('Active Orders')).queryByTestId('notification-bubble')).not.toBeNull());

    api.getMyAwaiting.mockResolvedValue({ total: 0, tickets: [] });
    await act(async () => { await useSupportBadgeStore.getState().refresh(); });
    await waitFor(() => expect(within(tabBtn('Active Orders')).queryByTestId('notification-bubble')).toBeNull());
    expect(screen.queryAllByTestId('notification-bubble')).toHaveLength(0);
  });

  it('no bubbles when nothing is waiting', async () => {
    api.getMyAwaiting.mockResolvedValue({ total: 0, tickets: [] });
    renderPage();
    await screen.findByText('#ACT-1');
    expect(screen.queryAllByTestId('notification-bubble')).toHaveLength(0);
  });
});
