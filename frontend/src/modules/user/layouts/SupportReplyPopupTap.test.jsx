/**
 * Client bug: "if vendor / customer is online they get a message but cannot click on it to see the response".
 * A live support reply must (1) show a pop-up that opens the reply when tapped, (2) sit in the bell as a tappable
 * notification at once, and (3) open the reply when the phone / desktop notification is tapped.
 */
import React from 'react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, act, waitFor } from '@testing-library/react';
import { MemoryRouter, Routes, Route, useLocation } from 'react-router-dom';
import toast, { Toaster } from 'react-hot-toast';

const { socket, handlers } = vi.hoisted(() => {
  const handlers = {};
  return { handlers, socket: { on: vi.fn((e, fn) => { handlers[e] = fn; }), off: vi.fn(), emit: vi.fn() } };
});
vi.mock('../../../lib/api', () => ({
  authApi: { getProfile: vi.fn().mockResolvedValue({}) }, orderApi: {},
  notificationApi: { getNotifications: vi.fn().mockResolvedValue([]), markAsRead: vi.fn().mockResolvedValue({}) },
}));
vi.mock('../../../lib/socket', () => ({ default: socket, subscribeSocketRooms: () => () => {} }));
vi.mock('../components/UserHeader', () => ({ default: () => null }));
vi.mock('../components/BottomNav', () => ({ default: () => null }));
vi.mock('../../vendor/components/VendorHeader', () => ({ default: () => null }));
vi.mock('../../vendor/components/VendorBottomNav', () => ({ default: () => null }));

import UserLayout from './UserLayout';
import VendorLayout from '../../vendor/layouts/VendorLayout';
import VendorNotifications from '../../vendor/pages/VendorNotifications';
import NotificationsPage from '../pages/NotificationsPage';
import useNotificationStore from '../../../shared/stores/notificationStore';

const Where = () => <div data-testid="where">{useLocation().pathname}</div>;
const where = () => screen.getByTestId('where').textContent;

const ORDER_REPLY = { title: 'Support replied', body: 'We checked your order', kind: 'support', ticketId: 't-order', orderId: 'o1' };
const FAQ_REPLY = { title: 'Support replied', body: 'About your question', kind: 'support', ticketId: 't-faq', orderId: null };

const mountUser = (role) => {
  localStorage.clear();
  localStorage.setItem('token', 'tok'); localStorage.setItem('userRole', role);
  localStorage.setItem('user', JSON.stringify({ _id: 'u1', role: role === 'vendor' ? 'Vendor' : 'Customer', isProfileComplete: true }));
  return render(
    <MemoryRouter initialEntries={['/user/home']}>
      <Toaster />
      <Routes>
        <Route path="/user/*" element={<><UserLayout /><Where /></>} />
        <Route path="/vendor/*" element={<Where />} />
      </Routes>
    </MemoryRouter>
  );
};
const mountVendor = () => {
  localStorage.clear();
  localStorage.setItem('vendorData', JSON.stringify({ _id: 'v1', role: 'Vendor' }));
  return render(
    <MemoryRouter initialEntries={['/vendor/dashboard']}>
      <Toaster />
      <Routes>
        <Route path="/vendor/*" element={<><VendorLayout /><Where /></>} />
        <Route path="/user/*" element={<Where />} />
      </Routes>
    </MemoryRouter>
  );
};

beforeEach(() => {
  toast.remove();
  window.focus = vi.fn();
  Object.keys(handlers).forEach(k => delete handlers[k]);
  useNotificationStore.setState({ notifications: [], unreadCount: 0 });
});
afterEach(() => { vi.unstubAllGlobals(); });

describe('customer online: the pop-up opens the reply', () => {
  it('a reply about an order opens that order chat', async () => {
    mountUser('customer');
    act(() => handlers.push_notification(ORDER_REPLY));
    fireEvent.click(await screen.findByTestId('support-toast'));
    await waitFor(() => expect(where()).toBe('/user/chat/o1'));
  });

  it('a Help & FAQ reply opens that ticket in My Support Requests', async () => {
    mountUser('customer');
    act(() => handlers.push_notification(FAQ_REPLY));
    fireEvent.click(await screen.findByTestId('support-toast'));
    await waitFor(() => expect(where()).toBe('/user/support/tickets/t-faq'));
  });

  it('other pop-ups (not support) stay plain text', async () => {
    mountUser('customer');
    act(() => handlers.push_notification({ title: 'Order', body: 'Picked up' }));
    await screen.findByText(/Picked up/);
    expect(screen.queryByTestId('support-toast')).toBeNull();
  });

  it('the reply is in the bell at once as a tappable support notification (no reload needed)', async () => {
    mountUser('customer');
    act(() => handlers.push_notification(FAQ_REPLY));
    const n = useNotificationStore.getState().notifications[0];
    expect(n.type).toBe('support_reply');
    expect(n.payload).toEqual({ ticketId: 't-faq', orderId: null });
  });

  it('tapping that live bell entry opens the reply', async () => {
    mountUser('customer');
    act(() => handlers.push_notification(ORDER_REPLY));
    const { unmount } = render(<MemoryRouter initialEntries={['/user/notifications']}><Routes><Route path="*" element={<><NotificationsPage /><Where /></>} /></Routes></MemoryRouter>);
    fireEvent.click(await screen.findByTestId('support-notification'));
    await waitFor(() => expect(screen.getAllByTestId('where').pop().textContent).toBe('/user/chat/o1'));
    unmount();
  });
});

describe('customer online: the system notification is tappable too', () => {
  it('tapping it opens the reply', () => {
    let made;
    class FakeNotification { constructor(title, opts) { made = this; this.title = title; this.opts = opts; this.close = vi.fn(); } }
    FakeNotification.permission = 'granted';
    FakeNotification.requestPermission = vi.fn();
    vi.stubGlobal('Notification', FakeNotification);
    mountUser('customer');
    act(() => handlers.push_notification(FAQ_REPLY));
    expect(typeof made.onclick).toBe('function');
    act(() => made.onclick());
    expect(where()).toBe('/user/support/tickets/t-faq');
  });
});

describe('vendor online: same, and the vendor notifications page is tappable', () => {
  it('the pop-up opens the vendor order chat for an order reply', async () => {
    mountVendor();
    act(() => handlers.push_notification(ORDER_REPLY));
    fireEvent.click(await screen.findByTestId('support-toast'));
    await waitFor(() => expect(where()).toBe('/vendor/order-chat/o1'));
  });

  it('the pop-up opens My Support Requests for a Help & FAQ reply', async () => {
    mountVendor();
    act(() => handlers.push_notification(FAQ_REPLY));
    fireEvent.click(await screen.findByTestId('support-toast'));
    await waitFor(() => expect(where()).toBe('/user/support/tickets/t-faq'));
  });

  it('the vendor notifications page opens the reply when a support notification is tapped', async () => {
    mountVendor();
    act(() => handlers.push_notification(FAQ_REPLY));
    expect(useNotificationStore.getState().notifications[0]).toMatchObject({ type: 'support_reply', persona: 'vendor' });
    // the page reloads the saved list from the server, which holds the same reply
    useNotificationStore.setState({ notifications: [], unreadCount: 0 });
    const { notificationApi } = await import('../../../lib/api');
    notificationApi.getNotifications.mockResolvedValueOnce([{ _id: 'n1', type: 'support_reply', title: FAQ_REPLY.title, message: FAQ_REPLY.body, role: 'vendor', isRead: false, createdAt: new Date().toISOString(), payload: { ticketId: 't-faq', orderId: null } }]);
    render(<MemoryRouter initialEntries={['/vendor/notifications']}><Routes><Route path="*" element={<><VendorNotifications /><Where /></>} /></Routes></MemoryRouter>);
    fireEvent.click(await screen.findByTestId('support-notification'));
    await waitFor(() => expect(screen.getAllByTestId('where').pop().textContent).toBe('/user/support/tickets/t-faq'));
  });
});
