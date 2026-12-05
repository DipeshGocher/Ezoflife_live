/**
 * Client request: when a customer / vendor renames their request, the admin panel shows the new heading at once.
 */
import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor, act } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';

const { api, socket } = vi.hoisted(() => ({
  api: { getAllTickets: vi.fn(), getTicketDetails: vi.fn(), sendMessage: vi.fn(), updateTicketStatus: vi.fn() },
  socket: { on: vi.fn(), off: vi.fn(), emit: vi.fn(), disconnect: vi.fn() },
}));
vi.mock('../../../lib/api', () => ({
  BASE_URL: 'http://api.test',
  ticketApi: {
    getAllTickets: (...a) => api.getAllTickets(...a),
    getTicketDetails: (...a) => api.getTicketDetails(...a),
    sendMessage: (...a) => api.sendMessage(...a),
    updateTicketStatus: (...a) => api.updateTicketStatus(...a),
  },
  adminApi: { getSupportStaff: vi.fn().mockResolvedValue([]) },
}));
vi.mock('socket.io-client', () => ({ default: () => socket }));
vi.mock('../../../lib/socketAuth', () => ({ socketAuth: {} }));
vi.mock('../components/common/PageHeader', () => ({ default: ({ title }) => <h1>{title}</h1> }));
vi.mock('../components/TicketAssignment', () => ({ default: () => null }));
vi.mock('../components/common/MultiSelectFilter', () => ({ default: () => null }));
vi.mock('../components/common/FilterLabel', () => ({ FilterLabel: () => null }));
vi.mock('react-hot-toast', () => ({ default: { success: vi.fn(), error: vi.fn() } }));

import HelpDesk from './HelpDesk';

const ticket = (id, over = {}) => ({
  _id: id, subject: `Subject ${id}`, category: 'General', status: 'Open', awaiting: 'Admin', userType: 'Customer',
  customer: { _id: 'c1', displayName: 'Asha', role: 'Customer' }, messages: [], updatedAt: new Date().toISOString(), ...over,
});
const handler = (event) => socket.on.mock.calls.filter(([e]) => e === event).map(([, fn]) => fn).pop();

beforeEach(() => {
  vi.clearAllMocks();
  api.getAllTickets.mockResolvedValue([ticket('t1'), ticket('t2')]);
  api.getTicketDetails.mockImplementation(async (id) => ticket(id, { messages: [{ _id: 'm', message: 'hi', senderRole: 'Customer', createdAt: new Date().toISOString() }] }));
});
const renderDesk = () => render(<MemoryRouter><HelpDesk /></MemoryRouter>);

describe('admin help desk: renamed heading appears live', () => {
  it('joins the admins pool on connect, so the event can reach it (also after a reconnect)', async () => {
    renderDesk();
    await screen.findAllByText('Subject t2');
    act(() => handler('connect')());
    expect(socket.emit).toHaveBeenCalledWith('join_room', 'admins_pool');
  });

  it('the ticket list shows the new heading without a reload', async () => {
    renderDesk();
    expect((await screen.findAllByText('Subject t2')).length).toBeGreaterThan(0);
    act(() => handler('ticket_updated')({ ticketId: 't2', subject: 'Refund not received' }));
    expect((await screen.findAllByText('Refund not received')).length).toBeGreaterThan(0);
    expect(screen.queryByText('Subject t2')).toBeNull();
    expect(screen.getAllByText('Subject t1').length).toBeGreaterThan(0); // others untouched
  });

  it('the open conversation shows the heading and updates it too', async () => {
    renderDesk();
    const subject = await screen.findByTestId('admin-ticket-subject');
    expect(subject.textContent).toBe('Subject t1');
    act(() => handler('ticket_updated')({ ticketId: 't1', subject: 'Payment stuck' }));
    await waitFor(() => expect(screen.getByTestId('admin-ticket-subject').textContent).toBe('Payment stuck'));
  });

  it('news about a ticket that is not open does not change the open conversation', async () => {
    renderDesk();
    await screen.findByTestId('admin-ticket-subject');
    act(() => handler('ticket_updated')({ ticketId: 't2', subject: 'Other' }));
    expect(screen.getByTestId('admin-ticket-subject').textContent).toBe('Subject t1');
  });

  it('a malformed event is ignored', async () => {
    renderDesk();
    await screen.findByTestId('admin-ticket-subject');
    act(() => { handler('ticket_updated')(); handler('ticket_updated')({ ticketId: 't1' }); handler('ticket_updated')({ subject: 'x' }); });
    expect(screen.getByTestId('admin-ticket-subject').textContent).toBe('Subject t1');
  });
});
