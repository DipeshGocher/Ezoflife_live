import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';

const { markAsRead, toast } = vi.hoisted(() => ({ markAsRead: vi.fn(), toast: Object.assign(vi.fn(), { success: vi.fn(), error: vi.fn() }) }));
vi.mock('react-hot-toast', () => ({ default: toast }));
vi.mock('../../../shared/stores/notificationStore', () => ({
  default: () => ({
    notifications: [
      { id: 'n1', type: 'promotion', title: 'EXCLUSIVE OFFER', message: 'Flat 20% off', persona: 'user', read: false, timestamp: '10:00', payload: { promoCode: 'FRESH20' } },
      { id: 'n2', type: 'announcement', title: 'Maintenance', message: 'Tonight', persona: 'user', read: false, timestamp: '10:01', payload: {} },
    ],
    markAsRead,
    clearAll: vi.fn(),
    fetchNotifications: vi.fn(),
  }),
}));

import NotificationsPage from './NotificationsPage';

describe('Customer notifications: promo code chip', () => {
  beforeEach(() => {
    markAsRead.mockReset();
    toast.success.mockReset();
    localStorage.setItem('user', JSON.stringify({ _id: 'u1' }));
    Object.assign(navigator, { clipboard: { writeText: vi.fn().mockResolvedValue() } });
  });

  it('shows the code only on the notification that carries one', () => {
    render(<MemoryRouter><NotificationsPage /></MemoryRouter>);
    const chips = screen.getAllByTestId('promo-chip');
    expect(chips).toHaveLength(1);
    expect(chips[0].textContent).toContain('FRESH20');
  });

  it('copies the code and marks the notification read, without opening anything else', async () => {
    render(<MemoryRouter><NotificationsPage /></MemoryRouter>);
    fireEvent.click(screen.getByTestId('promo-chip'));
    await waitFor(() => expect(navigator.clipboard.writeText).toHaveBeenCalledWith('FRESH20'));
    await waitFor(() => expect(toast.success).toHaveBeenCalled());
    expect(markAsRead).toHaveBeenCalledWith('n1');
    expect(markAsRead).toHaveBeenCalledTimes(1); // click on chip must not bubble to the card handler
  });
});
