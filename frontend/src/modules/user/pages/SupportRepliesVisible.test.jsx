/**
 * Client bug: support replies could not be found.
 *  - A reply to a request raised from Help & FAQ (no order) lit the Orders tab with a red dot, but the Orders page
 *    had nothing new ("bubble but no new message"), and there was nowhere to click to read it.
 *  - The "support replied" pop-up could not be tapped.
 */
import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor, within } from '@testing-library/react';
import { MemoryRouter, Routes, Route, useLocation } from 'react-router-dom';

const { api, socket, notifState } = vi.hoisted(() => ({
  api: { getMyAwaiting: vi.fn(), faqs: vi.fn() },
  socket: { on: vi.fn(), off: vi.fn(), emit: vi.fn() },
  notifState: { value: null },
}));
vi.mock('../../../lib/api', () => ({
  ticketApi: { getMyAwaiting: (...a) => api.getMyAwaiting(...a), createTicket: vi.fn() },
  faqApi: { getAll: (...a) => api.faqs(...a) },
}));
vi.mock('../../../lib/socket', () => ({ default: socket }));
vi.mock('../../../shared/stores/notificationStore', () => ({ default: () => notifState.value }));

import useSupportBadgeStore from '../../../shared/stores/supportBadgeStore';
import BottomNav from '../components/BottomNav';
import MoreMenuPage from './MoreMenuPage';
import HelpCenterPage from './HelpCenterPage';
import VendorSupport from '../../vendor/pages/Support';
import VendorMorePage from '../../vendor/pages/VendorMorePage';
import NotificationsPage from './NotificationsPage';

const ORDER_TICKET = { ticketId: 't-order', orderId: 'o1', subject: 'Order help', status: 'In Progress' };
const HELP_TICKET = { ticketId: 't-help', orderId: null, subject: 'Technical issue', status: 'In Progress' };

const Where = () => { const l = useLocation(); return <div data-testid="where">{l.pathname}</div>; };
const renderAt = (ui, path = '/x') => render(
  <MemoryRouter initialEntries={[path]}><Routes><Route path="*" element={<>{ui}<Where /></>} /></Routes></MemoryRouter>
);
const as = (role) => {
  localStorage.clear();
  localStorage.setItem('token', 'tok');
  localStorage.setItem('userRole', role);
  localStorage.setItem('user', JSON.stringify({ _id: 'u1', role: role === 'vendor' ? 'Vendor' : 'Customer' }));
};
const waiting = (...tickets) => api.getMyAwaiting.mockResolvedValue({ total: tickets.length, tickets });
const bubblesIn = (el) => within(el).queryAllByTestId('notification-bubble');

beforeEach(() => {
  api.getMyAwaiting.mockReset();
  api.faqs.mockReset();
  api.faqs.mockResolvedValue([]);
  useSupportBadgeStore.getState().reset();
});

describe('bottom navigation: no dot on My Orders for a customer (the Orders page marks its own tabs); the vendor Dashboard keeps its dot', () => {
  it('customer: a Help & FAQ reply does NOT light "My Orders", it lights "More"', async () => {
    as('customer'); waiting(HELP_TICKET);
    const { container } = renderAt(<BottomNav />, '/user/home');
    await waitFor(() => expect(bubblesIn(container.querySelector('[id="nav-more"]'))).toHaveLength(1));
    expect(bubblesIn(container.querySelector('[id="nav-my orders"]'))).toHaveLength(0);
  });

  it('customer: a reply on an order does NOT put a dot on "My Orders" (nor on "More")', async () => {
    as('customer'); waiting(ORDER_TICKET);
    const { container } = renderAt(<BottomNav />, '/user/home');
    await waitFor(() => expect(useSupportBadgeStore.getState().tickets).toHaveLength(1));
    expect(bubblesIn(container.querySelector('[id="nav-my orders"]'))).toHaveLength(0);
    expect(bubblesIn(container.querySelector('[id="nav-more"]'))).toHaveLength(0);
    expect(bubblesIn(container)).toHaveLength(0);
  });

  it('customer: with both kinds waiting, only "More" (for the Help & FAQ one) shows a dot', async () => {
    as('customer'); waiting(ORDER_TICKET, HELP_TICKET);
    const { container } = renderAt(<BottomNav />, '/user/home');
    await waitFor(() => expect(bubblesIn(container.querySelector('[id="nav-more"]'))).toHaveLength(1));
    expect(bubblesIn(container.querySelector('[id="nav-my orders"]'))).toHaveLength(0);
  });

  it('vendor: a reply on an order still lights the Dashboard', async () => {
    as('vendor'); waiting(ORDER_TICKET);
    const { container } = renderAt(<BottomNav />, '/user/more');
    await waitFor(() => expect(bubblesIn(container.querySelector('[id="nav-dashboard"]'))).toHaveLength(1));
  });

  it('vendor: a Help & FAQ reply does not light the Dashboard', async () => {
    as('vendor'); waiting(HELP_TICKET);
    const { container } = renderAt(<BottomNav />, '/user/more');
    await waitFor(() => expect(bubblesIn(container.querySelector('[id="nav-more"]'))).toHaveLength(1));
    expect(bubblesIn(container.querySelector('[id="nav-dashboard"]'))).toHaveLength(0);
  });

  it('nothing waiting means no dots anywhere', async () => {
    as('customer'); waiting();
    const { container } = renderAt(<BottomNav />, '/user/home');
    await waitFor(() => expect(api.getMyAwaiting).toHaveBeenCalled());
    expect(bubblesIn(container)).toHaveLength(0);
  });
});

describe('More menu: the Help & FAQ row announces a reply, and opens Help & FAQ', () => {
  it('customer', async () => {
    as('customer'); waiting(HELP_TICKET);
    renderAt(<MoreMenuPage />, '/user/more');
    const row = (await screen.findByText('Help & FAQ', { selector: 'span' })).closest('button');
    await waitFor(() => expect(bubblesIn(row)).toHaveLength(1));
    fireEvent.click(row);
    expect(screen.getByTestId('where').textContent).toBe('/user/support');
  });

  it('vendor', async () => {
    as('vendor'); waiting(HELP_TICKET);
    renderAt(<VendorMorePage />, '/vendor/more');
    const row = (await screen.findByText('Help & FAQ', { selector: 'span' })).closest('button');
    await waitFor(() => expect(bubblesIn(row)).toHaveLength(1));
    fireEvent.click(row);
    expect(screen.getByTestId('where').textContent).toBe('/vendor/support');
  });

  it('no dot when nothing is waiting', async () => {
    as('customer'); waiting();
    renderAt(<MoreMenuPage />, '/user/more');
    const row = (await screen.findByText('Help & FAQ', { selector: 'span' })).closest('button');
    await waitFor(() => expect(api.getMyAwaiting).toHaveBeenCalled());
    expect(bubblesIn(row)).toHaveLength(0);
  });
});

describe('Help & FAQ pages have a "My Support Requests" place to read the reply', () => {
  for (const [name, Page] of [['customer', HelpCenterPage], ['vendor', VendorSupport]]) {
    it(`${name}: button shows how many replies wait and opens the ticket list`, async () => {
      as(name); waiting(HELP_TICKET, ORDER_TICKET);
      renderAt(<Page />, '/support');
      const btn = await screen.findByTestId('my-support-requests');
      await waitFor(() => expect(bubblesIn(btn)).toHaveLength(1));
      expect(bubblesIn(btn)[0].textContent).toBe('2');
      fireEvent.click(btn);
      expect(screen.getByTestId('where').textContent).toBe('/user/support/tickets');
    });

    it(`${name}: the button is there even when nothing is waiting (no dot)`, async () => {
      as(name); waiting();
      renderAt(<Page />, '/support');
      const btn = await screen.findByTestId('my-support-requests');
      await waitFor(() => expect(api.getMyAwaiting).toHaveBeenCalled());
      expect(bubblesIn(btn)).toHaveLength(0);
    });
  }
});

describe('Notifications page: a support reply can be tapped to read it', () => {
  const notif = (over) => ({ id: 'n1', type: 'support_reply', title: 'Support replied to your request', message: 'We fixed it', read: false, timestamp: '10:00', persona: 'user', payload: { ticketId: 't-help', orderId: null }, ...over });
  const setup = (notifications) => {
    as('customer');
    notifState.value = { notifications, markAsRead: vi.fn(), clearAll: vi.fn(), fetchNotifications: vi.fn(), unreadCount: notifications.length };
  };

  it('a Help & FAQ reply opens that ticket', () => {
    setup([notif()]);
    renderAt(<NotificationsPage />, '/user/notifications');
    fireEvent.click(screen.getByTestId('support-notification'));
    expect(screen.getByTestId('where').textContent).toBe('/user/support/tickets/t-help');
    expect(notifState.value.markAsRead).toHaveBeenCalledWith('n1');
  });

  it('a reply about an order opens that order\'s chat', () => {
    setup([notif({ payload: { ticketId: 't-order', orderId: 'o1' } })]);
    renderAt(<NotificationsPage />, '/user/notifications');
    fireEvent.click(screen.getByTestId('support-notification'));
    expect(screen.getByTestId('where').textContent).toBe('/user/chat/o1');
  });

  it('other notifications are only marked as read; they do not navigate', () => {
    setup([notif({ id: 'n2', type: 'order_update', title: 'Order picked up', payload: {} })]);
    renderAt(<NotificationsPage />, '/user/notifications');
    fireEvent.click(screen.getByText('Order picked up'));
    expect(screen.getByTestId('where').textContent).toBe('/user/notifications');
    expect(notifState.value.markAsRead).toHaveBeenCalledWith('n2');
  });
});
