import React from 'react';
import { describe, it, expect } from 'vitest';
import { render, screen } from '@testing-library/react';
import NotificationBubble from './NotificationBubble';

describe('NotificationBubble', () => {
  it('renders nothing for 0 / undefined / negative / NaN', () => {
    for (const count of [0, undefined, -1, NaN, null]) {
      const { container, unmount } = render(<NotificationBubble count={count} />);
      expect(container.firstChild).toBeNull();
      unmount();
    }
  });

  it('shows the number with an accessible label', () => {
    render(<NotificationBubble count={3} />);
    const bubble = screen.getByTestId('notification-bubble');
    expect(bubble.textContent).toBe('3');
    expect(bubble.getAttribute('aria-label')).toBe('3 new support replies');
  });

  it('uses the singular label for exactly one', () => {
    render(<NotificationBubble count={1} />);
    expect(screen.getByTestId('notification-bubble').getAttribute('aria-label')).toBe('1 new support reply');
  });

  it('caps large numbers at 99+', () => {
    render(<NotificationBubble count={250} />);
    expect(screen.getByTestId('notification-bubble').textContent).toBe('99+');
  });

  it('is absolutely positioned by default and in-flow when inline', () => {
    const { rerender } = render(<NotificationBubble count={1} />);
    expect(screen.getByTestId('notification-bubble').className).toMatch(/absolute/);
    rerender(<NotificationBubble count={1} inline />);
    expect(screen.getByTestId('notification-bubble').className).not.toMatch(/absolute/);
  });
});

describe('NotificationBubble: dot mode and tones', () => {
  it('dot shows a plain dot, with no number, but the count is still announced', () => {
    render(<NotificationBubble dot count={3} label="order" labelPlural="orders" />);
    const bubble = screen.getByTestId('notification-bubble');
    expect(bubble.textContent).toBe('');
    expect(bubble.getAttribute('data-dot')).toBe('true');
    expect(bubble.getAttribute('aria-label')).toBe('3 orders');
    expect(bubble.className).toMatch(/w-3 h-3/);
  });

  it('a dot with nothing to show renders nothing', () => {
    const { container } = render(<NotificationBubble dot count={0} />);
    expect(container.innerHTML).toBe('');
  });

  it('without dot the number is shown as before', () => {
    render(<NotificationBubble count={7} />);
    expect(screen.getByTestId('notification-bubble').textContent).toBe('7');
    expect(screen.getByTestId('notification-bubble').getAttribute('data-dot')).toBeNull();
  });

  it('support is red and activity is black; the corner can be switched', () => {
    const { rerender } = render(<NotificationBubble count={1} />);
    expect(screen.getByTestId('notification-bubble').className).toMatch(/bg-rose-500/);
    expect(screen.getByTestId('notification-bubble').getAttribute('data-tone')).toBe('support');
    rerender(<NotificationBubble count={1} tone="activity" corner="left" />);
    const b = screen.getByTestId('notification-bubble');
    expect(b.className).toMatch(/bg-slate-950/);
    expect(b.className).toMatch(/-left-1.5/);
    expect(b.getAttribute('data-tone')).toBe('activity');
  });
});
