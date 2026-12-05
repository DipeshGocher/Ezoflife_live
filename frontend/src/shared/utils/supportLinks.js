import { createElement } from 'react';

/**
 * Where a support reply lives, so a pop-up, a notification or a bubble can take the person straight to it.
 *  - A ticket raised about an order is answered in that order's chat.
 *  - A ticket raised from Help & FAQ has no order; it is answered in "My Support Requests".
 * `role` is 'vendor' or anything else (customer / supplier).
 */
export const supportPath = ({ ticketId, orderId } = {}, role = 'customer') => {
  if (orderId) return String(role).toLowerCase() === 'vendor' ? `/vendor/order-chat/${orderId}` : `/user/chat/${orderId}`;
  return ticketId ? `/user/support/tickets/${ticketId}` : '/user/support/tickets';
};

/** True when a socket / notification payload is about a support ticket. */
export const isSupportEvent = (data) => !!data && (data.kind === 'support' || !!data.ticketId);

/**
 * A pop-up the person can tap to open the reply. Falls back to a plain pop-up when the payload has no ticket.
 * `toast` is react-hot-toast; `navigate` is react-router's.
 */
export const showSupportToast = (toast, navigate, data, role) => {
  const text = `${data?.title || 'Support'}${data?.body ? `: ${data.body}` : ''}`;
  if (!isSupportEvent(data)) return toast.success(text, { icon: '🔔', duration: 5000 });
  const target = supportPath(data, role);
  return toast((t) => createElement('button', {
    type: 'button',
    'data-testid': 'support-toast',
    onClick: () => { toast.dismiss(t.id); navigate(target); },
    style: { all: 'unset', cursor: 'pointer', display: 'block' },
  }, createElement('span', { style: { display: 'block' } }, text),
  createElement('span', { style: { display: 'block', fontSize: 11, fontWeight: 800, opacity: 0.6, marginTop: 2 } }, 'Tap to view the reply')),
  { icon: '🔔', duration: 8000 });
};
