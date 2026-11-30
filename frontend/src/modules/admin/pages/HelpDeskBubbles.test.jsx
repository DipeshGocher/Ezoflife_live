import React from 'react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, waitFor, within } from '@testing-library/react';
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
const detailed = (t) => ({ ...t, messages: [{ _id: 'm1', message: 'hello', senderRole: 'Customer', createdAt: new Date().toISOString() }] });

const renderDesk = () => render(<MemoryRouter><HelpDesk /></MemoryRouter>);
const tabBubble = (label) => within(screen.getByRole('button', { name: new RegExp(label, 'i') })).queryByTestId('notification-bubble');

beforeEach(() => {
  vi.clearAllMocks();
  api.getTicketDetails.mockImplementation(async (id) => detailed(ticket(id)));
});
afterEach(() => { vi.useRealTimers(); });

describe('Admin help desk: the bubble counts down', () => {
  it('marks tickets waiting for a reply, and puts the count on the tab of who raised them', async () => {
    api.getAllTickets.mockResolvedValue([
      ticket('t1'),
      ticket('t2', { status: 'In Progress' }),
      ticket('t3', { awaiting: 'Requester' }),
      ticket('t4', { status: 'Resolved', awaiting: 'None' }),
      ticket('t5', { userType: 'Vendor', customer: { _id: 'v1', displayName: 'Vendor V', role: 'Vendor' } }),
    ]);
    renderDesk();
    await waitFor(() => expect(screen.getAllByTestId('needs-reply').length).toBe(2));
    expect(tabBubble('Customer Issues').textContent).toBe('2');
    expect(tabBubble('Vendor Issues').textContent).toBe('1');
    expect(tabBubble('Supplier Issues')).toBeNull();
  });

  it('tickets answered earlier, resolved ones, and dispute categories are not counted', async () => {
    api.getAllTickets.mockResolvedValue([
      ticket('a1', { awaiting: 'Requester' }),
      ticket('a2', { status: 'Closed', awaiting: 'None' }),
      ticket('a3', { category: 'Damaged Items' }),
    ]);
    renderDesk();
    await waitFor(() => expect(api.getAllTickets).toHaveBeenCalled());
    expect(screen.queryAllByTestId('needs-reply')).toHaveLength(0);
    expect(tabBubble('Customer Issues')).toBeNull();
  });

  it('older tickets that have no marker yet still count until acted on', async () => {
    api.getAllTickets.mockResolvedValue([ticket('old', { awaiting: undefined })]);
    renderDesk();
    await waitFor(() => expect(screen.getAllByTestId('needs-reply').length).toBe(1));
  });

  it('after the admin replies, the ticket loses its bubble and the tab count goes down', async () => {
    api.getAllTickets.mockResolvedValueOnce([ticket('t1'), ticket('t2')]).mockResolvedValue([ticket('t1', { awaiting: 'Requester', status: 'In Progress' }), ticket('t2')]);
    api.getTicketDetails.mockImplementation(async (id) => detailed(ticket(id)));
    api.sendMessage.mockResolvedValue({});
    renderDesk();
    await waitFor(() => expect(tabBubble('Customer Issues')?.textContent).toBe('2'));

    fireEvent.change(await screen.findByPlaceholderText(/type|reply|message/i), { target: { value: 'We are on it' } });
    fireEvent.click(screen.getByRole('button', { name: /send/i }));
    await waitFor(() => expect(api.sendMessage).toHaveBeenCalled());
    await waitFor(() => expect(tabBubble('Customer Issues')?.textContent).toBe('1'));
    expect(screen.getAllByTestId('needs-reply')).toHaveLength(1);
  });

  it('after the admin resolves a ticket, the last bubble disappears completely', async () => {
    api.getAllTickets.mockResolvedValueOnce([ticket('t1')]).mockResolvedValue([ticket('t1', { status: 'Resolved', awaiting: 'None' })]);
    api.updateTicketStatus.mockResolvedValue({});
    renderDesk();
    await waitFor(() => expect(tabBubble('Customer Issues')?.textContent).toBe('1'));
    fireEvent.click(await screen.findByRole('button', { name: /resolve/i }));
    await waitFor(() => expect(tabBubble('Customer Issues')).toBeNull());
    expect(screen.queryAllByTestId('needs-reply')).toHaveLength(0);
  });

  it('the list refreshes by itself, so a new customer reply raises the bubble without a reload', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    api.getAllTickets.mockResolvedValueOnce([ticket('t1', { awaiting: 'Requester' })]).mockResolvedValue([ticket('t1', { awaiting: 'Admin' })]);
    renderDesk();
    await waitFor(() => expect(api.getAllTickets).toHaveBeenCalledTimes(1));
    expect(screen.queryAllByTestId('needs-reply')).toHaveLength(0);
    await vi.advanceTimersByTimeAsync(16000);
    await waitFor(() => expect(screen.getAllByTestId('needs-reply')).toHaveLength(1));
    expect(tabBubble('Customer Issues').textContent).toBe('1');
  });
});
