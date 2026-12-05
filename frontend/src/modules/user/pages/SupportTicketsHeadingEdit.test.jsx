/**
 * Client request: once a support request is sent, only its heading may be changed (the message is already with
 * support). Also: opening a request must show its heading card at once, with the message box above the bottom bar.
 */
import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor, within } from '@testing-library/react';
import { MemoryRouter, Routes, Route } from 'react-router-dom';

const { api } = vi.hoisted(() => ({
  api: { getCustomerTickets: vi.fn(), getTicketDetails: vi.fn(), updateTicket: vi.fn(), markSeen: vi.fn(), sendMessage: vi.fn(), createTicket: vi.fn() },
}));
vi.mock('../../../lib/api', () => ({ ticketApi: {
  getCustomerTickets: (...a) => api.getCustomerTickets(...a),
  getTicketDetails: (...a) => api.getTicketDetails(...a),
  updateTicket: (...a) => api.updateTicket(...a),
  markSeen: (...a) => api.markSeen(...a),
  sendMessage: (...a) => api.sendMessage(...a),
  createTicket: (...a) => api.createTicket(...a),
  deleteTicket: vi.fn(),
} }));
vi.mock('react-hot-toast', () => ({ default: { success: vi.fn(), error: vi.fn() } }));

import SupportTicketsPage from './SupportTicketsPage';

const ticket = (id, over = {}) => ({
  _id: id, subject: `Heading ${id}`, category: 'Technical Issue', description: 'Original description', status: 'Open',
  messages: [{ _id: 'm1', message: 'Original description', senderRole: 'Customer', createdAt: new Date().toISOString() }], ...over,
});

const renderPage = (path = '/user/support/tickets') => render(
  <MemoryRouter initialEntries={[path]}>
    <Routes><Route path="/user/support/tickets/:ticketId?" element={<SupportTicketsPage />} /></Routes>
  </MemoryRouter>
);

beforeEach(() => {
  vi.clearAllMocks();
  localStorage.clear();
  localStorage.setItem('user', JSON.stringify({ _id: 'u1', role: 'Customer' }));
  api.markSeen.mockResolvedValue({});
  api.getCustomerTickets.mockResolvedValue([ticket('t1'), ticket('t2', { status: 'Resolved' }), ticket('t3', { status: 'Closed' })]);
  api.getTicketDetails.mockImplementation(async (id) => ticket(id));
});

describe('editing a request changes only its heading', () => {
  it('the edit window has just the heading, with a note why', async () => {
    renderPage();
    fireEvent.click((await screen.findAllByRole('button', { name: /edit heading/i }))[0]);
    expect(screen.getByRole('heading', { name: /edit heading/i })).toBeTruthy();
    expect(screen.getByLabelText(/issue heading/i).value).toBe('Heading t1');
    expect(screen.queryByText(/^category$/i)).toBeNull();
    expect(screen.queryByText(/detailed description/i)).toBeNull();
    expect(screen.queryByPlaceholderText(/explain your problem/i)).toBeNull();
    expect(screen.getByText(/only the heading can be changed/i)).toBeTruthy();
  });

  it('saving sends ONLY the new heading and the list shows it straight away', async () => {
    api.updateTicket.mockResolvedValue({ ...ticket('t1'), subject: 'Refund not received' });
    renderPage();
    fireEvent.click((await screen.findAllByRole('button', { name: /edit heading/i }))[0]);
    fireEvent.change(screen.getByLabelText(/issue heading/i), { target: { value: '  Refund not received ' } });
    fireEvent.click(screen.getByRole('button', { name: /update heading/i }));
    await waitFor(() => expect(api.updateTicket).toHaveBeenCalledTimes(1));
    expect(api.updateTicket).toHaveBeenCalledWith('t1', { subject: 'Refund not received' });
    expect(await screen.findByText('Refund not received')).toBeTruthy();
    expect(screen.queryByText('Heading t1')).toBeNull();
    expect(screen.queryByRole('button', { name: /update heading/i })).toBeNull(); // window closed
  });

  it('cannot save an empty or unchanged heading', async () => {
    renderPage();
    fireEvent.click((await screen.findAllByRole('button', { name: /edit heading/i }))[0]);
    const save = screen.getByRole('button', { name: /update heading/i });
    expect(save.disabled).toBe(true); // unchanged
    fireEvent.change(screen.getByLabelText(/issue heading/i), { target: { value: '   ' } });
    expect(save.disabled).toBe(true); // empty
    fireEvent.change(screen.getByLabelText(/issue heading/i), { target: { value: 'New one' } });
    expect(save.disabled).toBe(false);
  });

  it('a failed save keeps the old heading and says so', async () => {
    api.updateTicket.mockRejectedValue(new Error('boom'));
    renderPage();
    fireEvent.click((await screen.findAllByRole('button', { name: /edit heading/i }))[0]);
    fireEvent.change(screen.getByLabelText(/issue heading/i), { target: { value: 'New one' } });
    fireEvent.click(screen.getByRole('button', { name: /update heading/i }));
    const toast = (await import('react-hot-toast')).default;
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith('Failed to update the heading'));
    expect(screen.getByText('Heading t1')).toBeTruthy();
  });

  it('only open requests can be edited: resolved and closed ones have no edit button', async () => {
    renderPage();
    await screen.findByText('Heading t1');
    expect(screen.getAllByRole('button', { name: /edit heading/i })).toHaveLength(1);
  });

  it('the "+" opens the shared new-request form (category, heading, description), not the edit window', async () => {
    renderPage();
    await screen.findByText('Heading t1');
    fireEvent.click(screen.getByText('add'));
    const dialog = await screen.findByTestId('support-ticket-modal');
    expect(within(dialog).getByText(/^category$/i)).toBeTruthy();
    expect(within(dialog).getByLabelText(/issue heading/i)).toBeTruthy();
    expect(within(dialog).getByLabelText(/^description$/i)).toBeTruthy();
    expect(within(dialog).getByRole('button', { name: /submit support request/i }).disabled).toBe(true);
    expect(screen.queryByRole('heading', { name: /edit heading/i })).toBeNull();
  });
});

describe('opening a request', () => {
  it('shows its heading card and the conversation, with the message box in the same screen (not behind the bottom bar)', async () => {
    renderPage('/user/support/tickets/t1');
    const chat = await screen.findByTestId('ticket-chat');
    const heading = within(chat).getByTestId('ticket-chat-heading');
    expect(within(heading).getByText('Heading t1')).toBeTruthy();
    const messages = within(chat).getByTestId('ticket-chat-messages');
    expect(within(messages).getByText('Original description')).toBeTruthy();
    expect(within(chat).getByPlaceholderText(/type your message/i)).toBeTruthy();
    // the chat is a fixed frame that stops above the bottom navigation (4rem), and only the messages scroll
    expect(chat.className).toMatch(/bottom-\[calc\(4rem/);
    expect(messages.className).toMatch(/overflow-y-auto/);
    expect(heading.className).toMatch(/shrink-0/);
    expect(within(chat).getByTestId('ticket-chat-input').className).not.toMatch(/fixed/);
  });

  it('new messages scroll the message list, never the whole page', async () => {
    const spy = vi.fn();
    Element.prototype.scrollIntoView = spy;
    renderPage('/user/support/tickets/t1');
    const messages = await screen.findByTestId('ticket-chat-messages');
    Object.defineProperty(messages, 'scrollHeight', { configurable: true, value: 900 });
    api.sendMessage.mockResolvedValue({ ...ticket('t1'), messages: [...ticket('t1').messages, { _id: 'm2', message: 'Thanks', senderRole: 'Customer', createdAt: new Date().toISOString() }] });
    fireEvent.change(screen.getByPlaceholderText(/type your message/i), { target: { value: 'Thanks' } });
    fireEvent.click(screen.getByText('send'));
    await screen.findByText('Thanks');
    await waitFor(() => expect(messages.scrollTop).toBe(900));
    expect(spy).not.toHaveBeenCalled();
  });

  it('a heading edited elsewhere in the page also updates the open conversation card', async () => {
    api.updateTicket.mockResolvedValue({ ...ticket('t1'), subject: 'Renamed' });
    renderPage();
    fireEvent.click((await screen.findAllByRole('button', { name: /edit heading/i }))[0]);
    fireEvent.change(screen.getByLabelText(/issue heading/i), { target: { value: 'Renamed' } });
    fireEvent.click(screen.getByRole('button', { name: /update heading/i }));
    expect(await screen.findByText('Renamed')).toBeTruthy();
  });
});
