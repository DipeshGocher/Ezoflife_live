import React from 'react';
import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { supportPath, isSupportEvent, showSupportToast } from './supportLinks';

describe('supportPath: where a support reply opens', () => {
  it('a ticket about an order opens that order\'s chat (customer and vendor have different chats)', () => {
    expect(supportPath({ ticketId: 't1', orderId: 'o9' }, 'customer')).toBe('/user/chat/o9');
    expect(supportPath({ ticketId: 't1', orderId: 'o9' }, 'vendor')).toBe('/vendor/order-chat/o9');
    expect(supportPath({ ticketId: 't1', orderId: 'o9' }, 'Vendor')).toBe('/vendor/order-chat/o9');
  });
  it('a Help & FAQ ticket (no order) opens that ticket in My Support Requests, for everyone', () => {
    expect(supportPath({ ticketId: 't7', orderId: null }, 'customer')).toBe('/user/support/tickets/t7');
    expect(supportPath({ ticketId: 't7' }, 'vendor')).toBe('/user/support/tickets/t7');
  });
  it('with nothing to go on it opens the list', () => {
    expect(supportPath({}, 'customer')).toBe('/user/support/tickets');
    expect(supportPath(undefined)).toBe('/user/support/tickets');
  });
});

describe('isSupportEvent', () => {
  it('recognises support payloads only', () => {
    expect(isSupportEvent({ kind: 'support' })).toBe(true);
    expect(isSupportEvent({ ticketId: 't' })).toBe(true);
    expect(isSupportEvent({ title: 'Order accepted', body: 'x' })).toBe(false);
    expect(isSupportEvent(null)).toBe(false);
  });
});

describe('showSupportToast', () => {
  const fakeToast = () => { const t = vi.fn(); t.success = vi.fn(); t.dismiss = vi.fn(); return t; };

  it('a support reply becomes a pop-up that can be tapped to open the reply', () => {
    const toast = fakeToast(); const navigate = vi.fn();
    showSupportToast(toast, navigate, { title: 'Support replied to your request', body: 'We fixed it', ticketId: 't7', orderId: null, kind: 'support' }, 'customer');
    expect(toast).toHaveBeenCalledTimes(1);
    expect(toast.success).not.toHaveBeenCalled();
    const render1 = toast.mock.calls[0][0];
    render(render1({ id: 'toast-1' }));
    expect(screen.getByText(/Support replied to your request: We fixed it/)).toBeTruthy();
    expect(screen.getByText(/Tap to view the reply/)).toBeTruthy();
    fireEvent.click(screen.getByTestId('support-toast'));
    expect(navigate).toHaveBeenCalledWith('/user/support/tickets/t7');
    expect(toast.dismiss).toHaveBeenCalledWith('toast-1');
  });

  it('a vendor\'s order ticket opens the vendor order chat', () => {
    const toast = fakeToast(); const navigate = vi.fn();
    showSupportToast(toast, navigate, { title: 'Support replied', body: 'ok', ticketId: 't1', orderId: 'o5', kind: 'support' }, 'vendor');
    render(toast.mock.calls[0][0]({ id: 'x' }));
    fireEvent.click(screen.getByTestId('support-toast'));
    expect(navigate).toHaveBeenCalledWith('/vendor/order-chat/o5');
  });

  it('anything that is not about a ticket stays a plain pop-up', () => {
    const toast = fakeToast(); const navigate = vi.fn();
    showSupportToast(toast, navigate, { title: 'Order update', body: 'Picked up' }, 'customer');
    expect(toast.success).toHaveBeenCalledWith('Order update: Picked up', expect.any(Object));
    expect(toast).not.toHaveBeenCalled();
    expect(navigate).not.toHaveBeenCalled();
  });
});
