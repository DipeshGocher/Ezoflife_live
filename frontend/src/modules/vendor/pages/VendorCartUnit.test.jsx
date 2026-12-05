import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';

const { api } = vi.hoisted(() => ({ api: { placeOrder: vi.fn(), quotePlatformFee: vi.fn(), getProfile: vi.fn() } }));
vi.mock('../../../lib/api', () => ({
  BASE_URL: 'http://api.test',
  authApi: { getProfile: (...a) => api.getProfile(...a) },
  b2bOrderApi: { placeOrder: (...a) => api.placeOrder(...a), quotePlatformFee: (...a) => api.quotePlatformFee(...a) },
}));
vi.mock('react-hot-toast', () => ({ default: Object.assign(vi.fn(), { success: vi.fn(), error: vi.fn(), loading: vi.fn(() => 't') }) }));

import VendorCartDetailsPage from './VendorCartDetailsPage';

const base = { wholesaleRate: 100, price: 118, gst: 18, supplierId: 'SUP-1', supplierFacilityName: 'Clean Co', movFreeDelivery: 0, deliveryCharges: 0 };
const vendorData = { _id: 'v1', displayName: 'Vendor One', shopDetails: { city: 'Indore', pincode: '452001', address: '1 Test Rd' } };

const renderCart = (materials) => render(
  <MemoryRouter initialEntries={[{ pathname: '/vendor/cart-details', state: { cart: Object.fromEntries(materials.map((m) => [m._id, 2])), materials, vendorData } }]}>
    <VendorCartDetailsPage />
  </MemoryRouter>,
);

beforeEach(() => {
  vi.clearAllMocks();
  api.getProfile.mockResolvedValue(vendorData);
  api.quotePlatformFee.mockResolvedValue({ totalPlatformFee: 0 });
});

describe('the supply cart says what each rate is per', () => {
  it('shows "₹100.00 / Kg" for a product priced per Kg, and "/ Litre" for one priced per Litre', async () => {
    renderCart([{ ...base, _id: 'a', name: 'Rice', unit: 'Kg' }, { ...base, _id: 'b', name: 'Phenyl', unit: 'Litre' }]);
    expect(await screen.findByText('₹100.00 / Kg')).toBeTruthy();
    expect(screen.getByText('₹100.00 / Litre')).toBeTruthy();
  });

  it('a product written before units existed still reads "/ unit"', async () => {
    renderCart([{ ...base, _id: 'c', name: 'Old Soap' }]);
    expect(await screen.findByText('₹100.00 / unit')).toBeTruthy();
  });

  it('a unit the supplier wrote themselves ("Box of 12") is shown as written', async () => {
    renderCart([{ ...base, _id: 'd', name: 'Gloves', unit: 'Box of 12' }]);
    expect(await screen.findByText('₹100.00 / Box of 12')).toBeTruthy();
  });
});
