import React from 'react';
import { pickOption } from '../../../test-utils/pickOption';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';

const { api, toast } = vi.hoisted(() => ({
  api: { getConfig: vi.fn(), updateConfig: vi.fn(), categories: vi.fn() },
  toast: { success: vi.fn(), error: vi.fn() },
}));
vi.mock('../../../lib/shippingApi', () => ({
  shippingConfigApi: { getConfig: (...a) => api.getConfig(...a), updateConfig: (...a) => api.updateConfig(...a) },
}));
vi.mock('../../../lib/api', () => ({ categoryApi: { getAll: (...a) => api.categories(...a) } }));
vi.mock('react-hot-toast', () => ({ default: toast }));
vi.mock('../components/common/PageHeader', () => ({
  default: ({ actions = [] }) => <div>{actions.map((a) => <button key={a.label} onClick={a.onClick} disabled={a.disabled}>{a.label}</button>)}</div>,
}));

import PricingConfig from './PricingConfig';

const IRON = { id: 'r1', serviceType: 'Iron', enabled: true, cutoffTime: '13:00', daysBeforeCutoff: 0, timeBeforeCutoff: '18:00', daysAfterCutoff: 1, timeAfterCutoff: '09:00' };
const KEY = 'express_delivery_rules';
const renderPage = () => render(<MemoryRouter><PricingConfig /></MemoryRouter>);
const save = () => fireEvent.click(screen.getByRole('button', { name: 'Save & Deploy' }));
const savedRules = () => api.updateConfig.mock.calls.find((c) => c[0] === KEY)?.[1];
const type = (el, value) => fireEvent.change(el, { target: { value } });

beforeEach(() => {
  vi.clearAllMocks();
  api.updateConfig.mockResolvedValue({});
  api.categories.mockResolvedValue([{ mainCategory: 'Laundry', subCategory: 'Iron' }, { mainCategory: 'Laundry', subCategory: 'Wash' }, { mainCategory: 'Dry Cleaning', subCategory: 'Suits' }]);
  api.getConfig.mockResolvedValue([{ key: 'normal_min_dropoff_days', value: 3 }, { key: KEY, value: [IRON] }]);
});

describe('Admin: express delivery rules', () => {
  it('shows the saved rule in plain words (the client\'s Iron example)', async () => {
    renderPage();
    const rule = await screen.findByTestId('express-rule');
    expect(within(rule).getByTestId('rule-service-type').value).toBe('Iron');
    expect(within(rule).getByTestId('rule-cutoff').value).toBe('13:00');
    expect(within(rule).getByTestId('rule-days-before').getAttribute('data-value')).toBe('0');
    expect(within(rule).getByTestId('rule-time-before').value).toBe('18:00');
    expect(within(rule).getByTestId('rule-days-after').getAttribute('data-value')).toBe('1');
    expect(within(rule).getByTestId('rule-time-after').value).toBe('09:00');
    expect(within(rule).getByTestId('rule-summary').textContent).toMatch(/Pickup before 1:00 PM: drop-off the same day, from 6:00 PM\. Otherwise: the next day, from 9:00 AM\./);
  });

  it('with no rules it says express follows the standard promise', async () => {
    api.getConfig.mockResolvedValue([{ key: 'normal_min_dropoff_days', value: 3 }]);
    renderPage();
    expect((await screen.findByTestId('express-rules-empty')).textContent).toMatch(/standard promise/i);
    expect(screen.queryByTestId('express-rule')).toBeNull();
  });

  it('the admin can change the day and the time, and the summary follows', async () => {
    renderPage();
    const rule = await screen.findByTestId('express-rule');
    type(within(rule).getByTestId('rule-cutoff'), '11:30');
    pickOption(within(rule).getByTestId('rule-days-before'), '1');
    type(within(rule).getByTestId('rule-time-before'), '12:00');
    pickOption(within(rule).getByTestId('rule-days-after'), '2');
    type(within(rule).getByTestId('rule-time-after'), '20:00');
    expect(within(rule).getByTestId('rule-summary').textContent).toMatch(/Pickup before 11:30 AM: drop-off the next day, from 12:00 PM\. Otherwise: 2 days later, from 8:00 PM\./);
    save();
    await waitFor(() => expect(savedRules()).toBeTruthy());
    expect(savedRules()).toEqual([{ ...IRON, cutoffTime: '11:30', daysBeforeCutoff: 1, timeBeforeCutoff: '12:00', daysAfterCutoff: 2, timeAfterCutoff: '20:00' }]);
    await waitFor(() => expect(toast.success).toHaveBeenCalled());
  });

  it('adds a new rule with sensible defaults, needs a service type, then saves it', async () => {
    api.getConfig.mockResolvedValue([{ key: 'normal_min_dropoff_days', value: 3 }]);
    renderPage();
    fireEvent.click(await screen.findByTestId('add-express-rule'));
    const rule = screen.getByTestId('express-rule');
    expect(within(rule).getByTestId('rule-cutoff').value).toBe('13:00');
    expect(within(rule).getByTestId('rule-enabled').checked).toBe(true);

    save();
    await waitFor(() => expect(toast.error).toHaveBeenCalled());
    expect(toast.error.mock.calls[0][0]).toMatch(/choose the service type/i);
    expect(savedRules()).toBeUndefined();

    type(within(rule).getByTestId('rule-service-type'), 'Wash');
    save();
    await waitFor(() => expect(savedRules()).toBeTruthy());
    expect(savedRules()).toHaveLength(1);
    expect(savedRules()[0]).toMatchObject({ serviceType: 'Wash', enabled: true, cutoffTime: '13:00' });
  });

  it('suggests the service categories to choose from', async () => {
    renderPage();
    await screen.findByTestId('express-rule');
    await waitFor(() => expect([...document.querySelectorAll('#express-service-types option')].map((o) => o.value)).toContain('Dry Cleaning'));
    const options = [...document.querySelectorAll('#express-service-types option')].map((o) => o.value);
    expect(options).toEqual(expect.arrayContaining(['*', 'Laundry', 'Iron', 'Wash', 'Suits']));
  });

  it('removing a rule removes it from what is saved', async () => {
    renderPage();
    fireEvent.click(await screen.findByTestId('remove-express-rule'));
    expect(screen.queryByTestId('express-rule')).toBeNull();
    save();
    await waitFor(() => expect(savedRules()).toEqual([]));
  });

  it('switching a rule off says there is no express delivery for that service and hides the times', async () => {
    renderPage();
    const rule = await screen.findByTestId('express-rule');
    fireEvent.click(within(rule).getByTestId('rule-enabled'));
    expect(within(rule).queryByTestId('rule-cutoff')).toBeNull();
    expect(within(rule).getByTestId('rule-summary').textContent).toMatch(/Express delivery is not available for this service/);
    save();
    await waitFor(() => expect(savedRules()).toBeTruthy());
    expect(savedRules()[0].enabled).toBe(false);
  });

  it('refuses a rule that gives a later pickup an earlier drop-off, and saves nothing', async () => {
    renderPage();
    const rule = await screen.findByTestId('express-rule');
    pickOption(within(rule).getByTestId('rule-days-before'), '2');
    pickOption(within(rule).getByTestId('rule-days-after'), '1');
    expect(within(rule).getByTestId('rule-summary').textContent).toMatch(/cannot get an earlier drop-off/);
    save();
    await waitFor(() => expect(toast.error).toHaveBeenCalled());
    expect(toast.error.mock.calls[0][0]).toMatch(/earlier drop-off/);
    expect(api.updateConfig).not.toHaveBeenCalled();
  });

  it('refuses two rules for the same service type', async () => {
    renderPage();
    fireEvent.click(await screen.findByTestId('add-express-rule'));
    const rules = screen.getAllByTestId('express-rule');
    type(within(rules[1]).getByTestId('rule-service-type'), ' iron ');
    save();
    await waitFor(() => expect(toast.error).toHaveBeenCalled());
    expect(toast.error.mock.calls[0][0]).toMatch(/more than one rule for "iron"/i);
    expect(api.updateConfig).not.toHaveBeenCalled();
  });

  it('a stored rule that is no longer valid is ignored instead of crashing the page', async () => {
    api.getConfig.mockResolvedValue([{ key: KEY, value: [{ nonsense: true }, IRON, 'x'] }]);
    renderPage();
    const rules = await screen.findAllByTestId('express-rule');
    expect(rules).toHaveLength(1);
  });
});
