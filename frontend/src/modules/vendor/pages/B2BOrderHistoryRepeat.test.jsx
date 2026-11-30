import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';

const { api, toast, payFee, navigateSpy } = vi.hoisted(() => ({
  api: { getVendorOrders: vi.fn(), getConfig: vi.fn() },
  toast: { success: vi.fn(), error: vi.fn() },
  payFee: vi.fn(),
  navigateSpy: vi.fn(),
}));
vi.mock('../../../lib/api', () => ({
  BASE_URL: 'http://api.test',
  b2bOrderApi: { getVendorOrders: (...a) => api.getVendorOrders(...a) },
  adminApi: { getConfig: (...a) => api.getConfig(...a) },
}));
vi.mock('react-hot-toast', () => ({ default: toast }));
vi.mock('../utils/payPlatformFee', () => ({ payPlatformFee: (...a) => payFee(...a) }));
vi.mock('../components/VendorHeader', () => ({ default: () => null }));
vi.mock('../components/B2BInvoicePrint', () => ({ default: () => null }));
vi.mock('react-router-dom', async (importOriginal) => ({ ...(await importOriginal()), useNavigate: () => navigateSpy }));

import B2BOrderHistory from './B2BOrderHistory';

const order = (over = {}) => ({
  _id: 'aaaaaaaaaaaaaaaaaaaa0001', status: 'SUBMITTED', createdAt: '2026-12-01T10:00:00Z', totalAmount: 354, platformFee: 40,
  items: [{ name: 'Laundry Soap', quantity: 3 }], supplier: { supplierDetails: { businessName: 'Clean Co' }, phone: '9990000001' }, ...over,
});

beforeEach(() => {
  vi.clearAllMocks();
  localStorage.setItem('vendorData', JSON.stringify({ _id: 'v1', displayName: 'Vendor One' }));
  api.getConfig.mockResolvedValue([]);
});

const renderPage = () => render(<MemoryRouter><B2BOrderHistory /></MemoryRouter>);

describe('Material order history: repeat orders', () => {
  it('lists the orders straight away (no artificial 5 second wait)', async () => {
    api.getVendorOrders.mockResolvedValue([order()]);
    renderPage();
    expect((await screen.findAllByText('Laundry Soap', undefined, { timeout: 1500 })).length).toBeGreaterThan(0);
  });

  it('marks orders that came from a repeat plan, and only those', async () => {
    api.getVendorOrders.mockResolvedValue([order({ recurringPlan: 'p1' }), order({ _id: 'aaaaaaaaaaaaaaaaaaaa0002' })]);
    renderPage();
    await screen.findAllByText('Laundry Soap');
    expect(screen.getAllByTestId('recurring-badge')).toHaveLength(1);
  });

  it('has a way to open Recurring Orders', async () => {
    api.getVendorOrders.mockResolvedValue([]);
    renderPage();
    fireEvent.click(await screen.findByTestId('open-recurring'));
    expect(navigateSpy).toHaveBeenCalledWith('/vendor/recurring-orders');
  });

  it('an order awaiting its fee has a Pay button that opens the payment, then refreshes the list', async () => {
    api.getVendorOrders.mockResolvedValue([order({ status: 'PENDING_PAYMENT', razorpayOrderId: 'order_1', recurringPlan: 'p1' })]);
    payFee.mockResolvedValue('paid');
    renderPage();
    const button = await screen.findByTestId('pay-fee');
    expect(button.textContent).toMatch(/Pay ₹40 fee/);
    fireEvent.click(button);
    await waitFor(() => expect(payFee).toHaveBeenCalledTimes(1));
    expect(payFee.mock.calls[0][0].razorpayOrderId).toBe('order_1');
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith(expect.stringMatching(/Platform fee paid/)));
    expect(api.getVendorOrders).toHaveBeenCalledTimes(2);
  });

  it('a dismissed payment says nothing alarming; a failed confirmation is reported', async () => {
    api.getVendorOrders.mockResolvedValue([order({ status: 'PENDING_PAYMENT', razorpayOrderId: 'order_1' })]);
    payFee.mockResolvedValueOnce('dismissed').mockResolvedValueOnce('failed');
    renderPage();
    fireEvent.click(await screen.findByTestId('pay-fee'));
    await waitFor(() => expect(payFee).toHaveBeenCalledTimes(1));
    expect(toast.error).not.toHaveBeenCalled();
    fireEvent.click(await screen.findByTestId('pay-fee'));
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith(expect.stringMatching(/could not be confirmed/)));
  });

  it('a server refusal is shown to the vendor', async () => {
    api.getVendorOrders.mockResolvedValue([order({ status: 'PENDING_PAYMENT', razorpayOrderId: 'order_1' })]);
    payFee.mockRejectedValue(new Error('This order is not waiting for a platform fee payment.'));
    renderPage();
    fireEvent.click(await screen.findByTestId('pay-fee'));
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith('This order is not waiting for a platform fee payment.'));
  });

  it('no Pay button for confirmed orders or fee-free orders', async () => {
    api.getVendorOrders.mockResolvedValue([
      order({ status: 'SUBMITTED' }),
      order({ _id: 'aaaaaaaaaaaaaaaaaaaa0003', status: 'PENDING_PAYMENT', platformFee: 0, razorpayOrderId: 'x' }),
    ]);
    renderPage();
    await screen.findAllByText('Laundry Soap');
    expect(screen.queryByTestId('pay-fee')).toBeNull();
  });
});
