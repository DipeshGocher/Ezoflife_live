/** A vendor's red "support replied" bubble goes once they read the reply, and comes back with the next one. */
import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor, act } from '@testing-library/react';
import { MemoryRouter, Routes, Route } from 'react-router-dom';

const { api, socket, handlers } = vi.hoisted(() => {
  const handlers = {};
  return {
    handlers,
    api: { getTicketByOrder: vi.fn(), markSeen: vi.fn(), getMyAwaiting: vi.fn(), getById: vi.fn() },
    socket: { on: vi.fn((e, fn) => { handlers[e] = fn; }), off: vi.fn(), emit: vi.fn(), disconnect: vi.fn() },
  };
});
vi.mock('../../../lib/api', () => ({
  ticketApi: {
    getTicketByOrder: (...a) => api.getTicketByOrder(...a), markSeen: (...a) => api.markSeen(...a),
    getMyAwaiting: (...a) => api.getMyAwaiting(...a), createTicket: vi.fn(), sendMessage: vi.fn(),
  },
  orderApi: { getById: (...a) => api.getById(...a) },
  mediaApi: {},
}));
vi.mock('socket.io-client', () => ({ default: () => socket, io: () => socket }));
vi.mock('../../../lib/socket', () => ({ default: socket, subscribeSocketRooms: () => () => {} }));
vi.mock('../../../lib/socketAuth', () => ({ socketAuth: {} }));
vi.mock('react-hot-toast', () => ({ default: { success: vi.fn(), error: vi.fn() } }));

import VendorOrderChatPage from './VendorOrderChatPage';
import useSupportBadgeStore from '../../../shared/stores/supportBadgeStore';

const ticket = (messages = []) => ({ _id: 't1', category: 'Others', status: 'In Progress', messages });
const mount = () => render(
  <MemoryRouter initialEntries={['/vendor/order-chat/o1']}>
    <Routes><Route path="/vendor/order-chat/:orderId" element={<VendorOrderChatPage />} /></Routes>
  </MemoryRouter>
);

beforeEach(() => {
  vi.clearAllMocks();
  Object.keys(handlers).forEach(k => delete handlers[k]);
  useSupportBadgeStore.getState().reset();
  localStorage.clear();
  localStorage.setItem('vendorData', JSON.stringify({ _id: 'v1' }));
  api.getById.mockResolvedValue({ _id: 'o1', orderId: '#O1', status: 'PROCESSING' });
  api.markSeen.mockResolvedValue({ ok: true, settled: true });
  api.getMyAwaiting.mockResolvedValue({ total: 0, tickets: [] });
});

describe('vendor order chat: reading settles the red bubble', () => {
  it('opening a chat that has a ticket tells the server it was read, and refreshes the bubbles', async () => {
    api.getTicketByOrder.mockResolvedValue(ticket([{ _id: 'm1', message: 'Please confirm', senderRole: 'Admin', createdAt: new Date().toISOString() }]));
    mount();
    await waitFor(() => expect(api.markSeen).toHaveBeenCalledWith('t1'));
    await waitFor(() => expect(api.getMyAwaiting).toHaveBeenCalled());
  });

  it('a chat with no ticket yet has nothing to settle', async () => {
    api.getTicketByOrder.mockResolvedValue(null);
    mount();
    await waitFor(() => expect(api.getTicketByOrder).toHaveBeenCalled());
    expect(api.markSeen).not.toHaveBeenCalled();
  });

  it('a reply that arrives while the chat is open is read at once; the vendor\'s own message is not a reply', async () => {
    api.getTicketByOrder.mockResolvedValue(ticket());
    mount();
    await waitFor(() => expect(api.markSeen).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(handlers.new_message).toBeTruthy());
    act(() => handlers.new_message({ ticketId: 't1', message: { _id: 'm2', message: 'Mine', senderRole: 'Vendor', createdAt: new Date().toISOString() } }));
    expect(api.markSeen).toHaveBeenCalledTimes(1);
    act(() => handlers.new_message({ ticketId: 't1', message: { _id: 'm3', message: 'Support here', senderRole: 'Admin', createdAt: new Date().toISOString() } }));
    await waitFor(() => expect(api.markSeen).toHaveBeenCalledTimes(2));
  });
});
