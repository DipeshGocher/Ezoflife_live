import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';

const { api, navigateSpy } = vi.hoisted(() => ({ api: { requestOtp: vi.fn() }, navigateSpy: vi.fn() }));
vi.mock('../../../lib/api', () => ({ BASE_URL: 'http://api.test', authApi: { requestOtp: (...a) => api.requestOtp(...a) } }));
vi.mock('react-router-dom', async (importOriginal) => ({ ...(await importOriginal()), useNavigate: () => navigateSpy }));

import VendorAuth from './VendorAuth';

beforeEach(() => { vi.clearAllMocks(); });

const type = (value) => {
  const input = document.querySelector('input[type="tel"]');
  fireEvent.change(input, { target: { value } });
};

describe('vendor login button', () => {
  it('shows it is working and sends the request only once, however many times it is tapped', async () => {
    let finish;
    api.requestOtp.mockImplementation(() => new Promise((resolve) => { finish = () => resolve({ message: 'OTP sent successfully' }); }));
    render(<MemoryRouter><VendorAuth /></MemoryRouter>);
    type('9990001234');
    const button = screen.getByRole('button', { name: /request otp/i });
    fireEvent.click(button);
    fireEvent.click(button);
    fireEvent.click(button);
    await waitFor(() => expect(screen.getByRole('button', { name: /sending/i })).toBeTruthy());
    expect(screen.getByRole('button', { name: /sending/i }).disabled).toBe(true);
    expect(api.requestOtp).toHaveBeenCalledTimes(1);
    finish();
    await waitFor(() => expect(navigateSpy).toHaveBeenCalledWith('/vendor/otp', expect.anything()));
  });

  it('after a failure the button works again, so the vendor can retry without reloading', async () => {
    api.requestOtp.mockRejectedValueOnce(new Error('network')).mockResolvedValueOnce({ message: 'OTP sent successfully' });
    render(<MemoryRouter><VendorAuth /></MemoryRouter>);
    type('9990001234');
    fireEvent.click(screen.getByRole('button', { name: /request otp/i }));
    await waitFor(() => expect(screen.getByText(/Server error/i)).toBeTruthy());
    const again = screen.getByRole('button', { name: /request otp/i });
    expect(again.disabled).toBe(false);
    fireEvent.click(again);
    await waitFor(() => expect(navigateSpy).toHaveBeenCalled());
    expect(api.requestOtp).toHaveBeenCalledTimes(2);
  });
});
