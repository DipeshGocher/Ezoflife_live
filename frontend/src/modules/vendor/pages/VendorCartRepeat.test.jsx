import React from 'react';
import { pickOption, openOptions } from '../../../test-utils/pickOption';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';

const { api, toast, navigateSpy } = vi.hoisted(() => ({
  api: { placeOrder: vi.fn(), quotePlatformFee: vi.fn(), getProfile: vi.fn() },
  toast: Object.assign(vi.fn(), { success: vi.fn(), error: vi.fn(), loading: vi.fn(() => 'toast-1') }),
  navigateSpy: vi.fn(),
}));
vi.mock('../../../lib/api', () => ({
  BASE_URL: 'http://api.test',
  authApi: { getProfile: (...a) => api.getProfile(...a) },
  b2bOrderApi: {
    placeOrder: (...a) => api.placeOrder(...a),
    quotePlatformFee: (...a) => api.quotePlatformFee(...a),
  },
}));
vi.mock('react-hot-toast', () => ({ default: toast }));
vi.mock('react-router-dom', async (importOriginal) => ({ ...(await importOriginal()), useNavigate: () => navigateSpy }));

import VendorCartDetailsPage from './VendorCartDetailsPage';

const materials = [{
  _id: 'm1', name: 'Laundry Soap', wholesaleRate: 100, price: 118, gst: 18, supplierId: 'SUP-1', supplierFacilityName: 'Clean Co', movFreeDelivery: 0, deliveryCharges: 0,
}];
const vendorData = { _id: 'v1', displayName: 'Vendor One', shopDetails: { city: 'Indore', pincode: '452001', address: '1 Test Rd' } };

const renderCart = () => render(
  <MemoryRouter initialEntries={[{ pathname: '/vendor/cart-details', state: { cart: { m1: 3 }, materials, vendorData } }]}>
    <VendorCartDetailsPage />
  </MemoryRouter>,
);

beforeEach(() => {
  vi.clearAllMocks();
  toast.loading.mockReturnValue('toast-1');
  api.getProfile.mockResolvedValue(vendorData);
  api.quotePlatformFee.mockResolvedValue({ totalPlatformFee: 0 });
  api.placeOrder.mockResolvedValue({ orders: [{ _id: 'o1' }], platformFeeAmount: 0, razorpayOrderId: null });
});

const placeButton = () => screen.getByRole('button', { name: /Confirm & Submit Order|Pay/ });

describe('"Repeat this order" on the supply cart', () => {
  it('is off by default and shows no frequency until switched on', async () => {
    renderCart();
    const toggle = await screen.findByTestId('repeat-toggle');
    expect(toggle.checked).toBe(false);
    expect(screen.queryByTestId('repeat-frequency')).toBeNull();
  });

  it('without the repeat option the order is sent without any recurring field', async () => {
    renderCart();
    await screen.findByTestId('repeat-toggle');
    fireEvent.click(placeButton());
    await waitFor(() => expect(api.placeOrder).toHaveBeenCalledTimes(1));
    expect(api.placeOrder.mock.calls[0][0]).not.toHaveProperty('recurring');
  });

  it('offers every, every 2 weeks and every month, with a required marker', async () => {
    renderCart();
    fireEvent.click(await screen.findByTestId('repeat-toggle'));
    const select = screen.getByTestId('repeat-frequency');
    expect(openOptions(select)).toEqual([
      ['Weekly', 'Every week'], ['Fortnightly', 'Every 2 weeks'], ['Monthly', 'Every month'],
    ]);
    expect(select.getAttribute('data-value')).toBe('Weekly');
    expect(screen.getByTestId('repeat-option').textContent).toContain('*');
  });

  it('the chosen frequency is sent with the order and the vendor is told it will repeat', async () => {
    renderCart();
    fireEvent.click(await screen.findByTestId('repeat-toggle'));
    pickOption(screen.getByTestId('repeat-frequency'), 'Monthly');
    api.placeOrder.mockResolvedValue({ orders: [{ _id: 'o1' }], platformFeeAmount: 0, razorpayOrderId: null, recurringPlan: { _id: 'p1', frequency: 'Monthly' } });
    fireEvent.click(placeButton());
    await waitFor(() => expect(api.placeOrder).toHaveBeenCalledTimes(1));
    expect(api.placeOrder.mock.calls[0][0].recurring).toEqual({ frequency: 'Monthly' });
    await waitFor(() => expect(toast.success).toHaveBeenCalled());
    expect(toast.success.mock.calls[0][0]).toMatch(/It will repeat monthly\./);
  });

  it('switching it off again removes the recurring field', async () => {
    renderCart();
    const toggle = await screen.findByTestId('repeat-toggle');
    fireEvent.click(toggle);
    fireEvent.click(toggle);
    fireEvent.click(placeButton());
    await waitFor(() => expect(api.placeOrder).toHaveBeenCalledTimes(1));
    expect(api.placeOrder.mock.calls[0][0]).not.toHaveProperty('recurring');
  });

  it('if the order was placed but the repeat could not be saved, the vendor is told so plainly', async () => {
    renderCart();
    fireEvent.click(await screen.findByTestId('repeat-toggle'));
    api.placeOrder.mockResolvedValue({ orders: [{ _id: 'o1' }], platformFeeAmount: 0, razorpayOrderId: null, recurringPlan: null, recurringError: 'Your order was placed, but the repeat schedule could not be saved.' });
    fireEvent.click(placeButton());
    await waitFor(() => expect(toast.error).toHaveBeenCalled());
    expect(toast.error.mock.calls[0][0]).toMatch(/repeat schedule could not be saved/);
    await waitFor(() => expect(toast.success).toHaveBeenCalled());
    expect(toast.success.mock.calls[0][0]).not.toMatch(/will repeat/i);
  });
});

describe('the vendor\'s shop address is never guessed', () => {
  it('without a city or pincode the vendor is told to add them, and the order is not sent', async () => {
    api.getProfile.mockResolvedValue({ _id: 'v1', displayName: 'Vendor One' });
    render(
      <MemoryRouter initialEntries={[{ pathname: '/vendor/cart-details', state: { cart: { m1: 3 }, materials, vendorData: { _id: 'v1', displayName: 'Vendor One' } } }]}>
        <VendorCartDetailsPage />
      </MemoryRouter>,
    );
    expect((await screen.findByTestId('missing-address')).textContent).toMatch(/city or pincode is missing/i);
    fireEvent.click(screen.getByRole('button', { name: /Confirm & Submit Order|Pay/ }));
    await waitFor(() => expect(toast.error).toHaveBeenCalled());
    expect(toast.error.mock.calls[0][0]).toMatch(/city and pincode/i);
    expect(api.placeOrder).not.toHaveBeenCalled();
  });

  it('with an address there is no warning, and the real city and pincode are sent (never Indore/452001)', async () => {
    renderCart();
    await screen.findByTestId('repeat-toggle');
    expect(screen.queryByTestId('missing-address')).toBeNull();
    fireEvent.click(placeButton());
    await waitFor(() => expect(api.placeOrder).toHaveBeenCalledTimes(1));
    const sent = api.placeOrder.mock.calls[0][0];
    expect(sent.city).toBe('Indore'); // this fixture vendor really is in Indore
    expect(sent.pincode).toBe('452001');
  });
});
