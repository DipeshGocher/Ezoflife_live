import React from 'react';
import { pickOption } from '../../../test-utils/pickOption';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';

const { api, toast, dialog, payFee, navigateSpy } = vi.hoisted(() => ({
  api: { list: vi.fn(), update: vi.fn(), cancel: vi.fn() },
  toast: { success: vi.fn(), error: vi.fn() },
  dialog: { confirm: vi.fn() },
  payFee: vi.fn(),
  navigateSpy: vi.fn(),
}));
vi.mock('../../../lib/api', () => ({
  BASE_URL: 'http://api.test',
  recurringSupplyApi: { list: (...a) => api.list(...a), update: (...a) => api.update(...a), cancel: (...a) => api.cancel(...a) },
}));
vi.mock('react-hot-toast', () => ({ default: toast }));
vi.mock('../../../shared/stores/appDialogStore', () => ({ appDialog: { confirm: (...a) => dialog.confirm(...a) } }));
vi.mock('../utils/payPlatformFee', () => ({ payPlatformFee: (...a) => payFee(...a) }));
vi.mock('react-router-dom', async (importOriginal) => ({ ...(await importOriginal()), useNavigate: () => navigateSpy }));

import VendorRecurringOrders from './VendorRecurringOrders';

const FREQS = ['Weekly', 'Fortnightly', 'Monthly'];
const plan = (over = {}) => ({
  _id: 'p1', frequency: 'Weekly', status: 'Active', nextRunAt: '2026-12-10T10:00:00.000Z', lastRunAt: null, runCount: 0, lastError: '',
  items: [{ materialId: 'm1', name: 'Laundry Soap', quantity: 3 }, { materialId: 'm2', name: 'Bleach', quantity: 2 }], lastOrders: [], ...over,
});
const renderPage = () => render(<MemoryRouter><VendorRecurringOrders /></MemoryRouter>);

beforeEach(() => {
  vi.clearAllMocks();
  api.list.mockResolvedValue({ frequencies: FREQS, plans: [plan()] });
  api.update.mockResolvedValue({});
  api.cancel.mockResolvedValue({});
  dialog.confirm.mockResolvedValue(true);
});

describe('Recurring Orders page', () => {
  it('shows each repeat order with its items, how often and the next date', async () => {
    renderPage();
    const card = await screen.findByTestId('recurring-plan');
    expect(within(card).getByTestId('plan-frequency').textContent).toBe('Every week');
    expect(within(card).getByTestId('plan-status').textContent).toBe('Active');
    expect(within(card).getByText('Laundry Soap')).toBeTruthy();
    expect(within(card).getByText('Qty: 3')).toBeTruthy();
    expect(within(card).getByText('Bleach')).toBeTruthy();
    expect(within(card).getByTestId('plan-next').textContent).toMatch(/Next order:.*2026/);
  });

  it('has a friendly empty state that sends the vendor to order supplies', async () => {
    api.list.mockResolvedValue({ frequencies: FREQS, plans: [] });
    renderPage();
    const empty = await screen.findByTestId('recurring-empty');
    expect(empty.textContent).toMatch(/Repeat this order/);
    fireEvent.click(within(empty).getByRole('button', { name: /Order supplies/i }));
    expect(navigateSpy).toHaveBeenCalledWith('/vendor/material-request');
  });

  it('pausing calls the server and the page reloads', async () => {
    renderPage();
    fireEvent.click(await screen.findByTestId('plan-pause'));
    await waitFor(() => expect(api.update).toHaveBeenCalledWith('p1', { status: 'Paused' }));
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith('Repeat order paused'));
    expect(api.list).toHaveBeenCalledTimes(2);
  });

  it('a paused plan says no orders will be placed and offers Resume', async () => {
    api.list.mockResolvedValue({ frequencies: FREQS, plans: [plan({ status: 'Paused' })] });
    renderPage();
    expect((await screen.findByTestId('plan-next')).textContent).toMatch(/Paused\. No orders will be placed/);
    expect(screen.queryByTestId('plan-pause')).toBeNull();
    fireEvent.click(screen.getByTestId('plan-resume'));
    await waitFor(() => expect(api.update).toHaveBeenCalledWith('p1', { status: 'Active' }));
  });

  it('changing how often sends the new frequency', async () => {
    renderPage();
    pickOption(await screen.findByTestId('plan-frequency-select'), 'Monthly');
    await waitFor(() => expect(api.update).toHaveBeenCalledWith('p1', { frequency: 'Monthly' }));
  });

  it('cancelling asks first, and only cancels when confirmed', async () => {
    dialog.confirm.mockResolvedValueOnce(false);
    renderPage();
    fireEvent.click(await screen.findByTestId('plan-cancel'));
    await waitFor(() => expect(dialog.confirm).toHaveBeenCalled());
    expect(dialog.confirm.mock.calls[0][0]).toMatch(/Laundry Soap, Bleach/);
    expect(api.cancel).not.toHaveBeenCalled();

    fireEvent.click(screen.getByTestId('plan-cancel'));
    await waitFor(() => expect(api.cancel).toHaveBeenCalledWith('p1'));
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith('Repeat order cancelled'));
  });

  it('shows why the last attempt failed', async () => {
    api.list.mockResolvedValue({ frequencies: FREQS, plans: [plan({ lastError: 'None of the items in this order are available from the supplier right now.' })] });
    renderPage();
    expect((await screen.findByTestId('plan-error')).textContent).toMatch(/last attempt failed: None of the items/);
  });

  it('a repeat order waiting for its fee shows a Pay button that opens the payment', async () => {
    api.list.mockResolvedValue({ frequencies: FREQS, plans: [plan({ lastOrders: [{ _id: 'o9', b2bOrderId: 'B2B-123456', status: 'PENDING_PAYMENT', platformFee: 40 }] })] });
    payFee.mockResolvedValue('paid');
    renderPage();
    const button = await screen.findByTestId('pay-fee');
    expect(button.textContent).toMatch(/Pay ₹40\.00 fee to confirm B2B-123456/);
    fireEvent.click(button);
    await waitFor(() => expect(payFee).toHaveBeenCalledTimes(1));
    expect(payFee.mock.calls[0][0]._id).toBe('o9');
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith(expect.stringMatching(/Platform fee paid/)));
  });

  it('no Pay button once the fee is paid', async () => {
    api.list.mockResolvedValue({ frequencies: FREQS, plans: [plan({ lastOrders: [{ _id: 'o9', b2bOrderId: 'B2B-1', status: 'SUBMITTED', platformFee: 40 }] })] });
    renderPage();
    await screen.findByTestId('recurring-plan');
    expect(screen.queryByTestId('pay-fee')).toBeNull();
  });

  it('server errors are shown instead of failing silently', async () => {
    api.update.mockRejectedValue(new Error('Repeat order not found'));
    renderPage();
    fireEvent.click(await screen.findByTestId('plan-pause'));
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith('Repeat order not found'));
  });
});
