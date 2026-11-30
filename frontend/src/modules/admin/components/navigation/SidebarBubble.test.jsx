import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor, act } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';

const { api } = vi.hoisted(() => ({ api: { getSidebarCounts: vi.fn() } }));
vi.mock('../../../../lib/api', async () => {
  const real = await vi.importActual('../../../../lib/api');
  return { ...real, adminApi: { ...real.adminApi, getSidebarCounts: (...a) => api.getSidebarCounts(...a) } };
});

import Sidebar from './Sidebar';
import { ADMIN_COUNTS_CHANGED_EVENT, ticketApi } from '../../../../lib/api';

const renderSidebar = () => render(
  <MemoryRouter initialEntries={['/admin/dashboard']}>
    <Sidebar isCollapsed={false} setIsCollapsed={() => {}} isMobileOpen={false} setIsMobileOpen={() => {}} />
  </MemoryRouter>,
);

beforeEach(() => {
  vi.clearAllMocks();
  localStorage.setItem('adminData', JSON.stringify({ email: 'admin@ezoflife.com' }));
});

describe('admin sidebar bubble', () => {
  it('asks for its counts when it opens, and again the moment an admin action is announced', async () => {
    api.getSidebarCounts.mockResolvedValue({ supportTickets: 3 });
    renderSidebar();
    await waitFor(() => expect(api.getSidebarCounts).toHaveBeenCalledTimes(1));

    api.getSidebarCounts.mockResolvedValue({ supportTickets: 2 });
    act(() => { window.dispatchEvent(new Event(ADMIN_COUNTS_CHANGED_EVENT)); });
    await waitFor(() => expect(api.getSidebarCounts).toHaveBeenCalledTimes(2));
  });

  it('stops listening when it is closed', async () => {
    api.getSidebarCounts.mockResolvedValue({});
    const { unmount } = renderSidebar();
    await waitFor(() => expect(api.getSidebarCounts).toHaveBeenCalledTimes(1));
    unmount();
    window.dispatchEvent(new Event(ADMIN_COUNTS_CHANGED_EVENT));
    await new Promise((r) => setTimeout(r, 20));
    expect(api.getSidebarCounts).toHaveBeenCalledTimes(1);
  });
});

describe('admin actions announce themselves', () => {
  const fakeFetch = (body = {}) => vi.fn().mockResolvedValue({ ok: true, status: 200, headers: new Headers({ 'content-type': 'application/json' }), json: async () => body, text: async () => JSON.stringify(body) });

  it('a reply and a status change both announce it, so the sidebar refreshes straight away', async () => {
    const seen = vi.fn();
    window.addEventListener(ADMIN_COUNTS_CHANGED_EVENT, seen);
    window.fetch = fakeFetch({ ok: true });
    await ticketApi.sendMessage('t1', { message: 'on it' });
    expect(seen).toHaveBeenCalledTimes(1);
    await ticketApi.updateTicketStatus('t1', 'Resolved');
    expect(seen).toHaveBeenCalledTimes(2);
    window.removeEventListener(ADMIN_COUNTS_CHANGED_EVENT, seen);
  });

  it('a failed request announces nothing', async () => {
    const seen = vi.fn();
    window.addEventListener(ADMIN_COUNTS_CHANGED_EVENT, seen);
    window.fetch = vi.fn().mockResolvedValue({ ok: false, status: 400, headers: new Headers({ 'content-type': 'application/json' }), json: async () => ({ message: 'nope' }), text: async () => '{"message":"nope"}' });
    await expect(ticketApi.updateTicketStatus('t1', 'Bogus')).rejects.toBeTruthy();
    expect(seen).not.toHaveBeenCalled();
    window.removeEventListener(ADMIN_COUNTS_CHANGED_EVENT, seen);
  });
});
