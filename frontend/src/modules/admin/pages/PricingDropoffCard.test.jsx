import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';

const { api, toast } = vi.hoisted(() => ({
  api: { getConfig: vi.fn(), updateConfig: vi.fn() },
  toast: { success: vi.fn(), error: vi.fn() },
}));
vi.mock('../../../lib/shippingApi', () => ({
  shippingConfigApi: { getConfig: (...a) => api.getConfig(...a), updateConfig: (...a) => api.updateConfig(...a) },
}));
vi.mock('react-hot-toast', () => ({ default: toast }));
vi.mock('../components/common/PageHeader', () => ({
  default: ({ actions = [] }) => <div>{actions.map((a) => <button key={a.label} onClick={a.onClick} disabled={a.disabled}>{a.label}</button>)}</div>,
}));

import PricingConfig from './PricingConfig';

const renderPage = () => render(<MemoryRouter><PricingConfig /></MemoryRouter>);
const saveButton = () => screen.getByRole('button', { name: 'Save & Deploy' });
const savedKeys = () => api.updateConfig.mock.calls.map((c) => c[0]);

describe('Admin: normal delivery earliest drop-off', () => {
  beforeEach(() => {
    api.getConfig.mockReset(); api.updateConfig.mockReset(); toast.success.mockReset(); toast.error.mockReset();
    api.updateConfig.mockResolvedValue({});
  });

  it('shows the saved number of days (default 3) with a plain explanation', async () => {
    api.getConfig.mockResolvedValue([{ key: 'normal_min_dropoff_days', value: 3 }]);
    renderPage();
    const input = await screen.findByTestId('dropoff-days-input');
    expect(input.value).toBe('3');
    expect(screen.getByTestId('dropoff-card').textContent).toMatch(/Earliest Drop-off/i);
    expect(screen.getByTestId('dropoff-card').textContent).toMatch(/after the pickup date/i);
  });

  it('keeps the default of 3 when the server has never been configured', async () => {
    api.getConfig.mockResolvedValue([]);
    renderPage();
    expect((await screen.findByTestId('dropoff-days-input')).value).toBe('3');
  });

  it('saving sends the new value as a number', async () => {
    api.getConfig.mockResolvedValue([{ key: 'normal_min_dropoff_days', value: 3 }]);
    renderPage();
    fireEvent.change(await screen.findByTestId('dropoff-days-input'), { target: { value: '5' } });
    fireEvent.click(saveButton());
    await waitFor(() => expect(savedKeys()).toContain('normal_min_dropoff_days'));
    const call = api.updateConfig.mock.calls.find((c) => c[0] === 'normal_min_dropoff_days');
    expect(call[1]).toBe(5);
    expect(typeof call[1]).toBe('number');
    await waitFor(() => expect(toast.success).toHaveBeenCalled());
  });

  it('refuses 0, more than 30, decimals and an empty box: nothing is saved', async () => {
    api.getConfig.mockResolvedValue([{ key: 'normal_min_dropoff_days', value: 3 }]);
    renderPage();
    const input = await screen.findByTestId('dropoff-days-input');
    for (const bad of ['0', '31', '2.5', '', '-4']) {
      fireEvent.change(input, { target: { value: bad } });
      fireEvent.click(saveButton());
      await waitFor(() => expect(toast.error).toHaveBeenLastCalledWith(expect.stringMatching(/whole number of days between 1 and 30/i)));
    }
    expect(api.updateConfig).not.toHaveBeenCalled();
  });
});
