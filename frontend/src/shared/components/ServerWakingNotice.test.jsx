import React from 'react';
import { describe, it, expect } from 'vitest';
import { render, screen, act } from '@testing-library/react';
import ServerWakingNotice from './ServerWakingNotice';
import { AUTH_SLOW_EVENT, AUTH_DONE_EVENT } from '../../lib/api';

describe('ServerWakingNotice', () => {
  it('is hidden normally, appears when a login is slow, and goes away when it finishes', () => {
    render(<ServerWakingNotice />);
    expect(screen.queryByTestId('server-waking')).toBeNull();
    act(() => { window.dispatchEvent(new Event(AUTH_SLOW_EVENT)); });
    expect(screen.getByTestId('server-waking').textContent).toMatch(/Waking up the server/i);
    expect(screen.getByRole('status')).toBeTruthy();
    act(() => { window.dispatchEvent(new Event(AUTH_DONE_EVENT)); });
    expect(screen.queryByTestId('server-waking')).toBeNull();
  });
});
