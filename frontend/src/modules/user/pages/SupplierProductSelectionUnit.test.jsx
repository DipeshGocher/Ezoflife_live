import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { pickOption } from '../../../test-utils/pickOption';

const { toast, navigateSpy } = vi.hoisted(() => ({
  toast: Object.assign(vi.fn(), { success: vi.fn(), error: vi.fn(), loading: vi.fn(() => 't') }),
  navigateSpy: vi.fn(),
}));
vi.mock('../../../lib/api', () => ({ BASE_URL: 'http://api.test' }));
vi.mock('react-hot-toast', () => ({ default: toast }));
vi.mock('react-router-dom', async (importOriginal) => ({ ...(await importOriginal()), useNavigate: () => navigateSpy }));

import SupplierProductSelectionPage from './SupplierProductSelectionPage';

const category = { mainCategory: 'Cleaning', subCategory: 'Liquids' };
const templates = [
  { _id: 't1', materialName: 'Floor Cleaner', categoryId: category, wholesaleRate: 80, unit: 'Litre', quantity: '-', gst: 18 },
  { _id: 't2', materialName: 'Old Template', categoryId: category, wholesaleRate: 50, quantity: '-', gst: 18 },
];
let fetchSpy;

beforeEach(() => {
  vi.clearAllMocks();
  localStorage.setItem('user', JSON.stringify({ _id: 'u1' }));
  fetchSpy = vi.fn(async (url) => {
    if (String(url).includes('/supplier/my-status/')) return { ok: true, json: async () => ({ _id: 'app1', onboardingStage: 'Product_Selection_Phase' }) };
    if (String(url).includes('/vendor-master-supplies')) return { ok: true, json: async () => templates };
    if (String(url).includes('/supplier/select-products')) return { ok: true, json: async () => ({}) };
    return { ok: false, json: async () => ({}) };
  });
  vi.stubGlobal('fetch', fetchSpy);
});

const renderPage = async () => {
  render(<MemoryRouter><SupplierProductSelectionPage /></MemoryRouter>);
  await screen.findByText('Floor Cleaner');
};
const tick = (name) => fireEvent.click(screen.getByText(name));
const submitCalls = () => fetchSpy.mock.calls.filter(([url]) => String(url).includes('/supplier/select-products'));

describe('supplier registration: choosing products to supply', () => {
  it('a catalogue product that already has a unit shows its rate per that unit', async () => {
    await renderPage();
    expect(screen.getByText('₹80 / Litre')).toBeTruthy();
    expect(screen.getByText('₹50 / unit')).toBeTruthy();
  });

  it('a product with a unit goes through, and the unit is sent with it', async () => {
    await renderPage();
    tick('Floor Cleaner');
    fireEvent.click(screen.getByRole('button', { name: /Submit Catalog/ }));
    await waitFor(() => expect(submitCalls()).toHaveLength(1));
    const sent = JSON.parse(submitCalls()[0][1].body);
    expect(sent.selectedProducts[0]).toMatchObject({ productName: 'Floor Cleaner', unit: 'Litre', wholesaleRate: 80 });
  });

  it('a product with no unit blocks the submit and opens the rate box to choose one', async () => {
    await renderPage();
    tick('Old Template');
    fireEvent.click(screen.getByRole('button', { name: /Submit Catalog/ }));
    expect(toast.error).toHaveBeenCalled();
    expect(toast.error.mock.calls[0][0]).toMatch(/Old Template/);
    expect(toast.error.mock.calls[0][0]).toMatch(/unit/i);
    expect(submitCalls()).toHaveLength(0);
    expect(await screen.findByText('Save Custom Rates')).toBeTruthy();
  });

  it('once the supplier picks a unit in that box, the catalogue can be submitted', async () => {
    await renderPage();
    tick('Old Template');
    fireEvent.click(screen.getByRole('button', { name: /Submit Catalog/ }));
    await screen.findByText('Save Custom Rates');
    pickOption(screen.getByLabelText('Unit'), 'Kg');
    fireEvent.click(screen.getByText('Save Custom Rates'));
    await waitFor(() => expect(screen.queryByText('Save Custom Rates')).toBeNull());
    fireEvent.click(screen.getByRole('button', { name: /Submit Catalog/ }));
    await waitFor(() => expect(submitCalls()).toHaveLength(1));
    expect(JSON.parse(submitCalls()[0][1].body).selectedProducts[0]).toMatchObject({ productName: 'Old Template', unit: 'Kg' });
  });
});
