import React from 'react';
import { pickOption } from '../../../test-utils/pickOption';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';

const { broadcast, toast } = vi.hoisted(() => ({ broadcast: vi.fn(), toast: { success: vi.fn(), error: vi.fn() } }));
vi.mock('react-hot-toast', () => ({ default: toast }));
vi.mock('../../../lib/api', () => ({
  notificationApi: {
    getNotifications: vi.fn().mockResolvedValue([]),
    broadcast: (...a) => broadcast(...a),
  },
}));
vi.mock('../components/common/PageHeader', () => ({ default: ({ title }) => <h1>{title}</h1> }));

import NotificationsPage from './NotificationsPage';

const renderPage = (type = 'offers') =>
  render(
    <MemoryRouter initialEntries={[`/admin/notifications?type=${type}`]}>
      <NotificationsPage />
    </MemoryRouter>,
  );

describe('Admin broadcast page', () => {
  beforeEach(() => {
    broadcast.mockReset();
    toast.success.mockReset();
    toast.error.mockReset();
    localStorage.setItem('adminData', JSON.stringify({ _id: 'admin1' }));
  });

  it('no longer pre-fills a promo code that does not exist', () => {
    renderPage();
    expect(screen.getByPlaceholderText('Enter notification content...').value).not.toMatch(/FRESH20/);
  });

  it('REGRESSION: pressing Broadcast really calls the API with audience, kind and promo code', async () => {
    broadcast.mockResolvedValue({ sent: 42, promoCode: 'FRESH20' });
    renderPage('offers');

    fireEvent.change(screen.getByPlaceholderText('e.g. FRESH20'), { target: { value: 'fresh20 ' } });
    fireEvent.click(screen.getByRole('button', { name: /Broadcast Notification/i }));

    await waitFor(() => expect(broadcast).toHaveBeenCalledTimes(1));
    expect(broadcast).toHaveBeenCalledWith({
      title: 'EXCLUSIVE OFFER FOR YOU',
      message: expect.stringMatching(/promo code/i),
      audience: 'customers',
      kind: 'offers',
      promoCode: 'FRESH20', // upper-cased, whitespace stripped
    });
    await waitFor(() => expect(toast.success).toHaveBeenCalled());
    expect(toast.success.mock.calls[0][0]).toMatch(/42 users/);
  });

  it('shows the server error (e.g. code does not exist) instead of a fake success', async () => {
    broadcast.mockRejectedValue(new Error('Promo code GHOST50 does not exist. Create it under Promotions first, then broadcast it.'));
    renderPage('offers');
    fireEvent.change(screen.getByPlaceholderText('e.g. FRESH20'), { target: { value: 'GHOST50' } });
    fireEvent.click(screen.getByRole('button', { name: /Broadcast Notification/i }));

    await waitFor(() => expect(toast.error).toHaveBeenCalled());
    expect(toast.error.mock.calls[0][0]).toMatch(/does not exist/);
    expect(toast.success).not.toHaveBeenCalled();
  });

  it('sends the chosen audience, and no promo code for a maintenance alert', async () => {
    broadcast.mockResolvedValue({ sent: 3 });
    renderPage('maintenance');
    expect(screen.queryByPlaceholderText('e.g. FRESH20')).toBeNull();

    pickOption(screen.getByRole('combobox'), 'vendors');
    fireEvent.click(screen.getByRole('button', { name: /Broadcast Notification/i }));

    await waitFor(() => expect(broadcast).toHaveBeenCalled());
    expect(broadcast.mock.calls[0][0]).toMatchObject({ audience: 'vendors', kind: 'maintenance', promoCode: '' });
  });
});
