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

describe('the cart shows free delivery for each product, not for the whole order', () => {
  const ZONE = 40;
  const rule = { zoneDeliveryCharge: ZONE };
  const qtyFor = (materials, qtys) => render(
    <MemoryRouter initialEntries={[{ pathname: '/vendor/cart-details', state: { cart: qtys, materials, vendorData } }]}>
      <VendorCartDetailsPage />
    </MemoryRouter>,
  );

  it('each product with an offer says whether it ships free, and what it still needs', async () => {
    qtyFor([
      { ...base, ...rule, _id: 'a', name: 'Caustic Soda', unit: 'Kg', movFreeDelivery: 500 },          // 5 x ₹100 = ₹500 -> free
      { ...base, ...rule, _id: 'b', name: 'Floor Cleaner', unit: 'Litre', freeDeliveryMinQty: 10 },    // 4 of 10 -> not free
    ], { a: 5, b: 4 });
    const statuses = await screen.findAllByTestId('item-delivery-status');
    expect(statuses).toHaveLength(2);
    const free = statuses.find((s) => s.dataset.free === 'true');
    const paid = statuses.find((s) => s.dataset.free === 'false');
    expect(free.textContent).toMatch(/Free delivery \(₹500 reached\)/);
    expect(paid.textContent).toMatch(/Delivery ₹40\.00/);
    expect(paid.textContent).toMatch(/Add 6 units more of this product for free delivery/);
  });

  it('a big order of one product does not make another product free', async () => {
    qtyFor([
      { ...base, ...rule, _id: 'a', name: 'Caustic Soda', unit: 'Kg', movFreeDelivery: 500 },
      { ...base, ...rule, _id: 'b', name: 'Plain Soap', unit: 'Kg' },
    ], { a: 1, b: 50 }); // ₹5,100 in total, but "Caustic Soda" itself is only ₹100 of its ₹500
    const status = await screen.findByTestId('item-delivery-status');
    expect(status.dataset.free).toBe('false');
    expect(status.textContent).toMatch(/Add ₹400 more of this product/);
    expect(screen.getByTestId('supplier-delivery-strip').dataset.free).toBe('false');
  });

  it('when every product earns it, the supplier strip says free', async () => {
    qtyFor([{ ...base, ...rule, _id: 'a', name: 'Caustic Soda', unit: 'Kg', movFreeDelivery: 100 }], { a: 2 });
    const strip = await screen.findByTestId('supplier-delivery-strip');
    expect(strip.dataset.free).toBe('true');
    expect(strip.textContent).toMatch(/Free delivery on every product/);
  });

  it('a product with no offer shows no per-product status', async () => {
    qtyFor([{ ...base, ...rule, _id: 'a', name: 'Plain Soap', unit: 'Kg' }], { a: 2 });
    await screen.findByText('Plain Soap');
    expect(screen.queryByTestId('item-delivery-status')).toBeNull();
  });
});
