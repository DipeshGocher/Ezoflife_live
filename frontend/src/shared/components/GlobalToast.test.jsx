/** One support reply = one pop-up (the tappable one), not two. */
import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, act } from '@testing-library/react';

vi.mock('@/lib/safeStorage', () => ({ safeStorage: { getItem: vi.fn(() => null), setItem: vi.fn() } }));
vi.mock('../../lib/api', () => ({ notificationApi: {} }));

import GlobalToast from './GlobalToast';
import useNotificationStore from '../stores/notificationStore';

const add = (type, title, message = 'body') => act(() => useNotificationStore.getState().addNotification(type, title, message, 'customer'));

beforeEach(() => {
  vi.spyOn(console, 'log').mockImplementation(() => {});
  localStorage.clear();
  useNotificationStore.setState({ notifications: [], unreadCount: 0 });
});

describe('GlobalToast', () => {
  it('does NOT announce a support reply (its own tappable pop-up does that); the reply stays in the bell', () => {
    render(<GlobalToast />);
    add('support_reply', 'Support replied to your request', 'hey');
    expect(screen.queryByText('Support replied to your request')).toBeNull();
    expect(useNotificationStore.getState().notifications).toHaveLength(1);
    expect(useNotificationStore.getState().unreadCount).toBe(1);
  });

  it('still announces other notifications, such as an order update', () => {
    render(<GlobalToast />);
    add('order_update', 'Order picked up', 'On the way');
    expect(screen.getByText('Order picked up')).toBeTruthy();
  });

  it('a support reply followed by an order update: only the order update is announced', () => {
    render(<GlobalToast />);
    add('support_reply', 'Support replied', 'hey');
    add('order_update', 'Order delivered', 'Done');
    expect(screen.queryByText('Support replied')).toBeNull();
    expect(screen.getByText('Order delivered')).toBeTruthy();
  });
});
