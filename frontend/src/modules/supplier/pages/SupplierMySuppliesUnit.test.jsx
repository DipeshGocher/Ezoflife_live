import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { pickOption } from '../../../test-utils/pickOption';

const { api, toast } = vi.hoisted(() => ({
  api: { getAll: vi.fn(), getMyCosts: vi.fn(), create: vi.fn(), update: vi.fn(), categories: vi.fn(), zones: vi.fn() },
  toast: Object.assign(vi.fn(), { success: vi.fn(), error: vi.fn(), loading: vi.fn(() => 't') }),
}));
vi.mock('../../../lib/api', () => ({
  vendorMasterSupplyApi: { getAll: (...a) => api.getAll(...a), getMyCosts: (...a) => api.getMyCosts(...a), create: (...a) => api.create(...a), update: (...a) => api.update(...a) },
  vendorSupplyCategoryApi: { getAll: (...a) => api.categories(...a) },
  supplierServiceZoneApi: { getAll: (...a) => api.zones(...a) },
  mediaApi: { upload: vi.fn() },
}));
vi.mock('react-hot-toast', () => ({ default: toast }));

import SupplierMySupplies from './SupplierMySupplies';

const existing = [
  { _id: 's1', materialName: 'Rice', categoryId: { _id: 'c1', mainCategory: 'Food', subCategory: 'Grain' }, wholesaleRate: 100, unit: 'Kg', quantity: '500', approvalStatus: 'Approved', isActive: 'y', gst: 18, hsnCode: '1006', brand: 'B', bulkThreshold: 10, bulkDiscount: 5 },
  { _id: 's2', materialName: 'Old Soap', categoryId: { _id: 'c1', mainCategory: 'Food', subCategory: 'Grain' }, wholesaleRate: 50, quantity: '10', approvalStatus: 'Approved', isActive: 'y', gst: 18, hsnCode: '3401', brand: 'B', bulkThreshold: 0, bulkDiscount: 0 },
];

beforeEach(() => {
  vi.clearAllMocks();
  localStorage.setItem('supplierData', JSON.stringify({ phone: '9990008801' }));
  api.getAll.mockImplementation(async (filters = {}) => (filters.supplierId === 'SUP-8801' ? existing : []));
  api.getMyCosts.mockResolvedValue([]);
  api.categories.mockResolvedValue([]);
  api.zones.mockResolvedValue([]);
  api.create.mockResolvedValue({ _id: 'new1' });
  api.update.mockResolvedValue({ _id: 's1' });
});

const renderPage = () => render(<MemoryRouter><SupplierMySupplies /></MemoryRouter>);
const trigger = (text) => screen.getByText(text).closest('button');

// Opens the Create form and fills everything except the unit.
const fillCreateForm = async ({ rate = '100' } = {}) => {
  renderPage();
  await screen.findByText('Rice');
  fireEvent.click(screen.getByRole('button', { name: 'Create' }));
  pickOption(await waitFor(() => trigger('Select Product')), 'Other');
  fireEvent.change(screen.getByPlaceholderText('Write Custom Product Name'), { target: { value: 'Floor Cleaner' } });
  pickOption(trigger('Select Category'), 'Other');
  fireEvent.change(screen.getByPlaceholderText('Write Category Name'), { target: { value: 'Cleaning' } });
  fireEvent.change(screen.getByPlaceholderText('Write Sub Category Name'), { target: { value: 'Liquids' } });
  fireEvent.change(rateInput(), { target: { value: rate } });
};
const form = () => document.querySelector('form');
const rateInput = () => within(form()).getByText(/WHOLESALE RATE/).closest('div.space-y-1\\.5').querySelector('input');
const submit = () => fireEvent.submit(form());

describe('supplier adds a product: the rate must say what it is per', () => {
  it('without a unit the product is not saved, and the supplier is told to choose one', async () => {
    await fillCreateForm();
    submit();
    await waitFor(() => expect(toast.error).toHaveBeenCalled());
    expect(toast.error.mock.calls[0][0]).toMatch(/unit/i);
    expect(api.create).not.toHaveBeenCalled();
  });

  it('the rate label follows the unit chosen: "per Kg"', async () => {
    await fillCreateForm();
    expect(within(form()).getByText(/WHOLESALE RATE \(₹ per unit\)/)).toBeTruthy();
    pickOption(within(form()).getByLabelText('Unit'), 'Kg');
    expect(within(form()).getByText(/WHOLESALE RATE \(₹ per Kg\)/)).toBeTruthy();
  });

  it('with a rate and Litre chosen, the product is sent with unit "Litre"', async () => {
    await fillCreateForm({ rate: '80' });
    pickOption(within(form()).getByLabelText('Unit'), 'Litre');
    submit();
    await waitFor(() => expect(api.create).toHaveBeenCalledTimes(1));
    expect(api.create.mock.calls[0][0]).toMatchObject({ materialName: 'Floor Cleaner', wholesaleRate: 80, unit: 'Litre' });
  });

  it('"Other": the unit the supplier writes ("Box of 12") is what is sent', async () => {
    await fillCreateForm();
    pickOption(within(form()).getByLabelText('Unit'), 'Other');
    fireEvent.change(screen.getByLabelText('Your own unit'), { target: { value: 'Box of 12' } });
    submit();
    await waitFor(() => expect(api.create).toHaveBeenCalledTimes(1));
    expect(api.create.mock.calls[0][0].unit).toBe('Box of 12');
  });

  it('"Other" left empty counts as no unit', async () => {
    await fillCreateForm();
    pickOption(within(form()).getByLabelText('Unit'), 'Other');
    submit();
    await waitFor(() => expect(toast.error).toHaveBeenCalled());
    expect(api.create).not.toHaveBeenCalled();
  });

  it('a unit but a rate of 0 is still refused', async () => {
    await fillCreateForm({ rate: '0' });
    pickOption(within(form()).getByLabelText('Unit'), 'Kg');
    submit();
    await waitFor(() => expect(toast.error).toHaveBeenCalled());
    expect(toast.error.mock.calls[0][0]).toMatch(/rate/i);
    expect(api.create).not.toHaveBeenCalled();
  });

  it('stock written as words is refused', async () => {
    await fillCreateForm();
    pickOption(within(form()).getByLabelText('Unit'), 'Kg');
    fireEvent.change(screen.getByPlaceholderText('e.g. 500'), { target: { value: 'lots' } });
    submit();
    await waitFor(() => expect(toast.error).toHaveBeenCalled());
    expect(toast.error.mock.calls[0][0]).toMatch(/stock/i);
    expect(api.create).not.toHaveBeenCalled();
  });
});

describe('the supplier\'s product list shows the unit', () => {
  it('"₹100 / Kg" for a product with a unit, "₹50 / unit" for an old one', async () => {
    renderPage();
    await screen.findByText('Rice');
    expect(screen.getAllByText(/₹100 \/ Kg/).length).toBeGreaterThan(0);
    expect(screen.getAllByText(/₹50 \/ unit/).length).toBeGreaterThan(0);
  });
});

const openEditorFor = async (name) => {
  renderPage();
  await screen.findAllByText(name);
  fireEvent.click(screen.getAllByText(name)[0]);
  fireEvent.click((await screen.findByText('edit')).closest('button'));
  await screen.findByText('Save Changes');
};

describe('supplier edits a product', () => {
  it('a product with a unit opens with that unit chosen, and a changed unit is sent on save', async () => {
    await openEditorFor('Rice');
    expect(screen.getByLabelText('Unit').textContent).toContain('Kg');
    pickOption(screen.getByLabelText('Unit'), 'Gram');
    fireEvent.click(screen.getByText('Save Changes'));
    await waitFor(() => expect(api.update).toHaveBeenCalledTimes(1));
    expect(api.update.mock.calls[0][0]).toBe('s1');
    expect(api.update.mock.calls[0][1]).toMatchObject({ unit: 'Gram', wholesaleRate: 100 });
  });

  it('an old product (no unit yet) cannot be saved until a unit is chosen', async () => {
    await openEditorFor('Old Soap');
    expect(screen.getByLabelText('Unit').textContent).toContain('Select unit');
    fireEvent.click(screen.getByText('Save Changes'));
    expect(toast.error).toHaveBeenCalled();
    expect(toast.error.mock.calls[0][0]).toMatch(/unit/i);
    expect(api.update).not.toHaveBeenCalled();

    pickOption(screen.getByLabelText('Unit'), 'Other');
    fireEvent.change(screen.getByLabelText('Your own unit'), { target: { value: 'Piece' } });
    fireEvent.click(screen.getByText('Save Changes'));
    await waitFor(() => expect(api.update).toHaveBeenCalledTimes(1));
    expect(api.update.mock.calls[0][1].unit).toBe('Piece');
  });

  it('a rate of 0 or less is refused', async () => {
    await openEditorFor('Rice');
    const input = screen.getByText(/WHOLESALE RATE/).closest('div.space-y-1\\.5').querySelector('input');
    fireEvent.change(input, { target: { value: '0' } });
    fireEvent.click(screen.getByText('Save Changes'));
    expect(toast.error.mock.calls[0][0]).toMatch(/rate/i);
    expect(api.update).not.toHaveBeenCalled();
  });
});

describe('the free-delivery box explains itself', () => {
  it('the add form shows the hint, and it follows the amount typed', async () => {
    await fillCreateForm();
    const hint = () => within(form()).getByTestId('free-delivery-hint');
    expect(hint().getAttribute('data-offered')).toBe('false');
    const box = within(form()).getByText(/MOV FOR FREE DELIVERY/).closest('div.space-y-1\\.5').querySelector('input');
    fireEvent.change(box, { target: { value: '2000' } });
    expect(hint().textContent).toContain('₹2000');
    expect(hint().getAttribute('data-offered')).toBe('true');
  });

  it('the edit form shows it too, filled from the product', async () => {
    await openEditorFor('Rice');
    expect(screen.getByTestId('free-delivery-hint')).toBeTruthy();
  });
});

describe('the free-delivery rule is set per product: amount, quantity, and either/both', () => {
  // the add form is a <form>; the edit form is a plain modal, so fall back to the whole page
  const root = () => within(form() || document.body);
  const amountBox = () => root().getByText(/MOV FOR FREE DELIVERY/).closest('div.space-y-1\\.5').querySelector('input');
  const qtyBox = () => root().getByTestId('free-delivery-min-qty');
  const modeBox = () => root().getByTestId('free-delivery-mode');

  it('the add form has a minimum-quantity box, and the either/both choice is locked until both are set', async () => {
    await fillCreateForm();
    expect(qtyBox()).toBeTruthy();
    expect(modeBox().disabled).toBe(true);
    fireEvent.change(amountBox(), { target: { value: '500' } });
    expect(modeBox().disabled).toBe(true);
    fireEvent.change(qtyBox(), { target: { value: '10' } });
    expect(modeBox().disabled).toBe(false);
  });

  it('the hint follows both boxes and the choice', async () => {
    await fillCreateForm();
    fireEvent.change(amountBox(), { target: { value: '500' } });
    fireEvent.change(qtyBox(), { target: { value: '10' } });
    const hint = () => root().getByTestId('free-delivery-hint');
    expect(hint().textContent).toContain('₹500 or 10 units');
    fireEvent.change(modeBox(), { target: { value: 'all' } });
    expect(hint().textContent).toContain('₹500 and 10 units');
  });

  it('a new product is sent with its amount, quantity and mode', async () => {
    await fillCreateForm({ rate: '80' });
    pickOption(within(form()).getByLabelText('Unit'), 'Kg');
    fireEvent.change(amountBox(), { target: { value: '500' } });
    fireEvent.change(qtyBox(), { target: { value: '10' } });
    fireEvent.change(modeBox(), { target: { value: 'all' } });
    submit();
    await waitFor(() => expect(api.create).toHaveBeenCalledTimes(1));
    expect(api.create.mock.calls[0][0]).toMatchObject({ movFreeDelivery: 500, freeDeliveryMinQty: 10, freeDeliveryMode: 'all' });
  });

  it('a product with nothing set is sent with 0 and the default "any"', async () => {
    await fillCreateForm({ rate: '80' });
    pickOption(within(form()).getByLabelText('Unit'), 'Kg');
    submit();
    await waitFor(() => expect(api.create).toHaveBeenCalledTimes(1));
    expect(api.create.mock.calls[0][0]).toMatchObject({ movFreeDelivery: 0, freeDeliveryMinQty: 0, freeDeliveryMode: 'any' });
  });

  it('the edit form is filled from the product, and saving sends the changed rule', async () => {
    api.getAll.mockImplementation(async (filters = {}) => (filters.supplierId === 'SUP-8801'
      ? [{ ...existing[0], movFreeDelivery: 300, freeDeliveryMinQty: 5, freeDeliveryMode: 'all' }, existing[1]] : []));
    await openEditorFor('Rice');
    expect(amountBox().value).toBe('300');
    expect(qtyBox().value).toBe('5');
    expect(modeBox().value).toBe('all');
    expect(modeBox().disabled).toBe(false);
    fireEvent.change(qtyBox(), { target: { value: '8' } });
    fireEvent.click(screen.getByText('Save Changes'));
    await waitFor(() => expect(api.update).toHaveBeenCalledTimes(1));
    expect(api.update.mock.calls[0][1]).toMatchObject({ movFreeDelivery: 300, freeDeliveryMinQty: 8, freeDeliveryMode: 'all' });
  });
});
