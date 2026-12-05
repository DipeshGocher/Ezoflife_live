/**
 * One form for raising a support request, used by the Help & FAQ "Support" button (customer, supplier, vendor)
 * and by the "+" on My Assistance Requests.
 */
import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor, within } from '@testing-library/react';
import { MemoryRouter, Routes, Route } from 'react-router-dom';

const { api, toastMock } = vi.hoisted(() => ({
  api: { createTicket: vi.fn(), getCustomerTickets: vi.fn(), getTicketDetails: vi.fn(), markSeen: vi.fn(), getMyAwaiting: vi.fn(), faqs: vi.fn() },
  toastMock: { success: vi.fn(), error: vi.fn() },
}));
vi.mock('../../lib/api', () => ({
  ticketApi: {
    createTicket: (...a) => api.createTicket(...a), getCustomerTickets: (...a) => api.getCustomerTickets(...a),
    getTicketDetails: (...a) => api.getTicketDetails(...a), markSeen: (...a) => api.markSeen(...a),
    getMyAwaiting: (...a) => api.getMyAwaiting(...a),
  },
  faqApi: { getAll: (...a) => api.faqs(...a) },
}));
vi.mock('react-hot-toast', () => ({ default: toastMock }));

import SupportTicketModal from './SupportTicketModal';
import { SUPPORT_CATEGORIES } from '../utils/supportCategories';
import HelpCenterPage from '../../modules/user/pages/HelpCenterPage';
import VendorSupport from '../../modules/vendor/pages/Support';
import SupportTicketsPage from '../../modules/user/pages/SupportTicketsPage';

const fill = (heading, description) => {
  fireEvent.change(screen.getByLabelText(/issue heading/i), { target: { value: heading } });
  fireEvent.change(screen.getByLabelText(/^description$/i), { target: { value: description } });
};
const submit = () => fireEvent.click(screen.getByRole('button', { name: /submit support request/i }));

beforeEach(() => {
  vi.clearAllMocks();
  localStorage.clear();
  api.createTicket.mockResolvedValue({ _id: 'new1', subject: 'Refund', category: 'Billing & Payments', status: 'Open', messages: [] });
  api.getCustomerTickets.mockResolvedValue([]);
  api.getMyAwaiting.mockResolvedValue({ total: 0, tickets: [] });
  api.faqs.mockResolvedValue([]);
});

describe('the shared form itself', () => {
  const mount = (props = {}) => render(<SupportTicketModal open onClose={vi.fn()} userId="u1" role="Customer" senderName="Asha" senderPhone="5555555555" {...props} />);

  it('has the right labels, in the right order: Category, Issue Heading, Description (no confusing "Subject")', () => {
    mount();
    const labels = Array.from(document.querySelectorAll('label')).map(l => l.textContent.trim());
    expect(labels).toEqual(['Category', 'Issue Heading', 'Description']);
    expect(screen.queryByText(/^subject$/i)).toBeNull();
    expect(screen.queryByText(/issue title/i)).toBeNull();
  });

  it('shows who it is sent as', () => {
    mount();
    expect(screen.getByText('Sending as Customer')).toBeTruthy();
    expect(screen.getByText(/Asha • 5555555555/)).toBeTruthy();
  });

  it('the category is a fixed list the server accepts, never free text', () => {
    mount();
    const select = screen.getByRole('combobox', { name: /category/i });
    fireEvent.click(select);
    const options = screen.getAllByRole('option').map(o => o.textContent.trim());
    expect(options).toEqual(SUPPORT_CATEGORIES);
  });

  it('vendors also get Order Dispute', () => {
    mount({ role: 'Vendor' });
    fireEvent.click(screen.getByRole('combobox', { name: /category/i }));
    expect(screen.getAllByRole('option').map(o => o.textContent.trim())).toContain('Order Dispute');
    expect(screen.getByText('Sending as Vendor')).toBeTruthy();
  });

  it('cannot be sent without a heading and a description (spaces do not count)', () => {
    mount();
    const send = screen.getByRole('button', { name: /submit support request/i });
    expect(send.disabled).toBe(true);
    fill('   ', 'Something');
    expect(send.disabled).toBe(true);
    fill('Refund', '   ');
    expect(send.disabled).toBe(true);
    fill('Refund', 'Not received');
    expect(send.disabled).toBe(false);
  });

  it('sends the chosen category, the trimmed heading and description, and who sent it, then closes', async () => {
    const onClose = vi.fn(); const onCreated = vi.fn();
    mount({ onClose, onCreated });
    fireEvent.click(screen.getByRole('combobox', { name: /category/i }));
    fireEvent.click(screen.getByRole('option', { name: 'Billing & Payments' }));
    fill('  Refund  ', ' Not received ');
    submit();
    await waitFor(() => expect(api.createTicket).toHaveBeenCalledTimes(1));
    expect(api.createTicket).toHaveBeenCalledWith({
      customer: 'u1', subject: 'Refund', category: 'Billing & Payments', description: 'Not received',
      userMetadata: { name: 'Asha', phone: '5555555555', role: 'Customer' },
    });
    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(onCreated).toHaveBeenCalledWith(expect.objectContaining({ _id: 'new1' }));
    expect(toastMock.success).toHaveBeenCalled();
  });

  it('a failure keeps the form open with what was typed, and says so', async () => {
    api.createTicket.mockRejectedValue(new Error('boom'));
    const onClose = vi.fn();
    mount({ onClose });
    fill('Refund', 'Not received');
    submit();
    await waitFor(() => expect(toastMock.error).toHaveBeenCalledWith('Failed to submit request'));
    expect(onClose).not.toHaveBeenCalled();
    expect(screen.getByLabelText(/issue heading/i).value).toBe('Refund');
  });

  it('opens empty each time, and can start from something pre-filled (an order problem keeps its category and order)', async () => {
    const { rerender } = render(<SupportTicketModal open onClose={vi.fn()} userId="u1" initial={{ subject: 'Wrong item', category: 'Wrong Items', description: 'Got shirt', orderId: 'o9' }} />);
    expect(screen.getByLabelText(/issue heading/i).value).toBe('Wrong item');
    expect(screen.getByRole('combobox', { name: /category/i }).textContent).toMatch(/Wrong Items/);
    submit();
    await waitFor(() => expect(api.createTicket).toHaveBeenCalled());
    expect(api.createTicket.mock.calls[0][0]).toMatchObject({ category: 'Wrong Items', orderId: 'o9' });

    rerender(<SupportTicketModal open={false} onClose={vi.fn()} userId="u1" />);
    rerender(<SupportTicketModal open onClose={vi.fn()} userId="u1" />);
    expect(screen.getByLabelText(/issue heading/i).value).toBe('');
  });
});

describe('every entry point opens that same form', () => {
  const as = (key, data) => localStorage.setItem(key, JSON.stringify(data));

  it('customer Help & FAQ "Support" button', async () => {
    localStorage.setItem('token', 't'); as('user', { _id: 'u1', role: 'Customer', name: 'Asha', phone: '5555555555' });
    render(<MemoryRouter><HelpCenterPage /></MemoryRouter>);
    fireEvent.click(await screen.findByRole('button', { name: /contact us/i }));
    const dialog = await screen.findByTestId('support-ticket-modal');
    expect(within(dialog).getByLabelText(/issue heading/i)).toBeTruthy();
    fill('Refund', 'Not received'); submit();
    await waitFor(() => expect(api.createTicket).toHaveBeenCalledWith(expect.objectContaining({ category: 'Technical Issue', subject: 'Refund', userMetadata: { name: 'Asha', phone: '5555555555', role: 'Customer' } })));
  });

  it('vendor Help & FAQ', async () => {
    localStorage.setItem('token', 't'); as('vendorData', { _id: 'v1', role: 'Vendor', displayName: 'Vee', phone: '4444444444' });
    render(<MemoryRouter><VendorSupport /></MemoryRouter>);
    fireEvent.click(await screen.findByRole('button', { name: /contact partner support/i }));
    const dialog = await screen.findByTestId('support-ticket-modal');
    expect(within(dialog).getByText('Sending as Vendor')).toBeTruthy();
    fill('Payout', 'Late'); submit();
    await waitFor(() => expect(api.createTicket).toHaveBeenCalledWith(expect.objectContaining({ customer: 'v1', userMetadata: expect.objectContaining({ role: 'Vendor' }) })));
  });

  it('the "+" on My Assistance Requests, and the new request then appears in the list', async () => {
    as('user', { _id: 'u1', role: 'Customer', name: 'Asha', phone: '5555555555' });
    render(<MemoryRouter initialEntries={['/user/support/tickets']}><Routes><Route path="/user/support/tickets/:ticketId?" element={<SupportTicketsPage />} /></Routes></MemoryRouter>);
    await waitFor(() => expect(api.getCustomerTickets).toHaveBeenCalled());
    fireEvent.click(screen.getByText('add'));
    await screen.findByTestId('support-ticket-modal');
    fill('Refund', 'Not received'); submit();
    expect(await screen.findByText('Refund')).toBeTruthy();
    await waitFor(() => expect(screen.queryByTestId('support-ticket-modal')).toBeNull());
  });
});
