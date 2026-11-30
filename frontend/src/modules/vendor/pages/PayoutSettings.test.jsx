import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';

const { api, toast } = vi.hoisted(() => ({
  api: { getProfile: vi.fn(), updateProfile: vi.fn(), earnings: vi.fn() },
  toast: { success: vi.fn(), error: vi.fn() },
}));
vi.mock('../../../lib/api', () => ({
  BASE_URL: 'http://api.test',
  authApi: { getProfile: (...a) => api.getProfile(...a), updateProfile: (...a) => api.updateProfile(...a) },
  vendorPaymentApi: { getEarnings: (...a) => api.earnings(...a), getPayoutSummary: (...a) => api.earnings(...a) },
}));
vi.mock('react-hot-toast', () => ({ default: toast }));
vi.mock('../components/VendorHeader', () => ({ default: () => null }));

import PayoutSettings from './PayoutSettings';

beforeEach(() => {
  vi.clearAllMocks();
  localStorage.setItem('vendorData', JSON.stringify({ _id: 'v1' }));
  api.getProfile.mockResolvedValue({ bankDetails: {} });
  api.earnings.mockResolvedValue({});
  api.updateProfile.mockResolvedValue({});
});

const openEditor = async () => {
  render(<MemoryRouter><PayoutSettings /></MemoryRouter>);
  fireEvent.click(await screen.findByRole('button', { name: /edit|update|change/i }));
};
const fill = (label, value) => fireEvent.change(screen.getByLabelText(label), { target: { value } });
const save = () => fireEvent.click(screen.getByRole('button', { name: /save/i }));

describe('Bank & payouts form', () => {
  it('marks every field as mandatory and explains them', async () => {
    await openEditor();
    expect(screen.getAllByTestId('required-star')).toHaveLength(4);
    expect(screen.getAllByTestId('info-tip').length).toBeGreaterThanOrEqual(4);
  });

  it('refuses empty fields and bad account numbers or IFSC codes, saving nothing', async () => {
    await openEditor();
    save();
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith(expect.stringMatching(/mandatory/i)));

    fill('Beneficiary', 'Asha Traders'); fill('Account number', '12AB'); fill('IFSC Code', 'HDFC0001234'); fill('Bank Name', 'HDFC Bank');
    save();
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith(expect.stringMatching(/9 to 18 digits/)));

    fill('Account number', '123456789012'); fill('IFSC Code', 'BAD123');
    save();
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith(expect.stringMatching(/IFSC code must be 11 characters/)));
    expect(api.updateProfile).not.toHaveBeenCalled();
  });

  it('saves clean values: spaces removed from the account number, IFSC upper-cased', async () => {
    await openEditor();
    fill('Beneficiary', '  Asha Traders '); fill('Account number', '1234 5678 9012'); fill('IFSC Code', 'hdfc0001234'); fill('Bank Name', 'HDFC Bank');
    save();
    await waitFor(() => expect(api.updateProfile).toHaveBeenCalledTimes(1));
    expect(api.updateProfile.mock.calls[0][1].bankDetails).toEqual({ accountHolderName: 'Asha Traders', accountNumber: '123456789012', ifscCode: 'HDFC0001234', bankName: 'HDFC Bank' });
    await waitFor(() => expect(toast.success).toHaveBeenCalled());
  });
});
