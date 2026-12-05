import React from 'react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { renderHook, act, waitFor } from '@testing-library/react';

const { getMyAwaiting, socket } = vi.hoisted(() => {
  const handlers = {};
  return {
    getMyAwaiting: vi.fn(),
    socket: {
      handlers,
      on: vi.fn((evt, fn) => { (handlers[evt] ||= new Set()).add(fn); }),
      off: vi.fn((evt, fn) => { handlers[evt]?.delete(fn); }),
      emitLocal: (evt, data) => (handlers[evt] || []).forEach((fn) => fn(data)),
    },
  };
});
vi.mock('../../lib/api', () => ({ ticketApi: { getMyAwaiting: (...a) => getMyAwaiting(...a) } }));
vi.mock('../../lib/socket', () => ({ default: socket }));

import useSupportBadgeStore, { useSupportBadges, orderIdSetFrom, countBubbles } from './supportBadgeStore';

const t = (ticketId, orderId) => ({ ticketId, orderId, status: 'In Progress' });

describe('pure helpers', () => {
  it('orderIdSetFrom stringifies ids and ignores tickets without an order', () => {
    const s = orderIdSetFrom([t('a', 'o1'), t('b', null), t('c', 'o2'), t('d', 'o1')]);
    expect([...s].sort()).toEqual(['o1', 'o2']);
    expect(orderIdSetFrom(undefined).size).toBe(0);
  });

  it('countBubbles counts only orders that carry a bubble, by _id or id', () => {
    const set = new Set(['o1', 'o3']);
    expect(countBubbles([{ _id: 'o1' }, { _id: 'o2' }, { id: 'o3' }], set)).toBe(2);
    expect(countBubbles([], set)).toBe(0);
    expect(countBubbles(undefined, set)).toBe(0);
    expect(countBubbles([{ _id: 'o1' }], new Set())).toBe(0);
  });
});

describe('useSupportBadges', () => {
  beforeEach(() => {
    getMyAwaiting.mockReset();
    socket.on.mockClear();
    socket.off.mockClear();
    Object.keys(socket.handlers).forEach((k) => delete socket.handlers[k]);
    useSupportBadgeStore.getState().reset();
  });
  afterEach(() => vi.useRealTimers());

  it('loads the bubbles on mount', async () => {
    getMyAwaiting.mockResolvedValue({ total: 2, tickets: [t('a', 'o1'), t('b', 'o2')] });
    const { result } = renderHook(() => useSupportBadges());
    await waitFor(() => expect(result.current.total).toBe(2));
    expect(result.current.orderIds.has('o1')).toBe(true);
    expect(result.current.orderIds.has('o9')).toBe(false);
  });

  it('a bubble clears once the server stops reporting it (after the user replies)', async () => {
    getMyAwaiting.mockResolvedValueOnce({ total: 1, tickets: [t('a', 'o1')] });
    const { result } = renderHook(() => useSupportBadges());
    await waitFor(() => expect(result.current.orderIds.has('o1')).toBe(true));

    getMyAwaiting.mockResolvedValueOnce({ total: 0, tickets: [] });
    await act(async () => { await useSupportBadgeStore.getState().refresh(); });
    expect(result.current.orderIds.has('o1')).toBe(false);
    expect(result.current.total).toBe(0);
  });

  it('merely re-fetching does not clear a bubble the server still reports', async () => {
    getMyAwaiting.mockResolvedValue({ total: 1, tickets: [t('a', 'o1')] });
    const { result } = renderHook(() => useSupportBadges());
    await waitFor(() => expect(result.current.total).toBe(1));
    for (let i = 0; i < 3; i++) await act(async () => { await useSupportBadgeStore.getState().refresh(); });
    expect(result.current.orderIds.has('o1')).toBe(true);
  });

  it('refreshes instantly when the server pushes support_update / push_notification', async () => {
    getMyAwaiting.mockResolvedValue({ total: 0, tickets: [] });
    const { result } = renderHook(() => useSupportBadges());
    await waitFor(() => expect(getMyAwaiting).toHaveBeenCalledTimes(1));

    getMyAwaiting.mockResolvedValue({ total: 1, tickets: [t('a', 'o7')] });
    await act(async () => { socket.emitLocal('support_update', { orderId: 'o7' }); });
    await waitFor(() => expect(result.current.orderIds.has('o7')).toBe(true));

    getMyAwaiting.mockResolvedValue({ total: 2, tickets: [t('a', 'o7'), t('b', 'o8')] });
    await act(async () => { socket.emitLocal('push_notification', { title: 'x' }); });
    await waitFor(() => expect(result.current.total).toBe(2));
  });

  it('polls every 20s', async () => {
    vi.useFakeTimers();
    getMyAwaiting.mockResolvedValue({ total: 0, tickets: [] });
    renderHook(() => useSupportBadges());
    await act(async () => { await Promise.resolve(); });
    const first = getMyAwaiting.mock.calls.length;
    await act(async () => { vi.advanceTimersByTime(20000); await Promise.resolve(); });
    expect(getMyAwaiting.mock.calls.length).toBe(first + 1);
  });

  it('keeps the last known bubbles when the network fails (no flicker)', async () => {
    getMyAwaiting.mockResolvedValueOnce({ total: 1, tickets: [t('a', 'o1')] });
    const { result } = renderHook(() => useSupportBadges());
    await waitFor(() => expect(result.current.total).toBe(1));

    getMyAwaiting.mockRejectedValueOnce(new Error('offline'));
    await act(async () => { await useSupportBadgeStore.getState().refresh(); });
    expect(result.current.total).toBe(1);
  });

  it('does nothing (no requests, no listeners, no bubbles) when disabled, e.g. logged out', async () => {
    getMyAwaiting.mockResolvedValue({ total: 5, tickets: [t('a', 'o1')] });
    const { result } = renderHook(() => useSupportBadges(false));
    await act(async () => { await Promise.resolve(); });
    expect(getMyAwaiting).not.toHaveBeenCalled();
    expect(socket.on).not.toHaveBeenCalled();
    expect(result.current.total).toBe(0);
  });

  it('removes its socket listeners on unmount', async () => {
    getMyAwaiting.mockResolvedValue({ total: 0, tickets: [] });
    const { unmount } = renderHook(() => useSupportBadges());
    await act(async () => { await Promise.resolve(); });
    expect(socket.handlers.support_update?.size).toBe(1);
    unmount();
    expect(socket.handlers.support_update?.size || 0).toBe(0);
    expect(socket.handlers.push_notification?.size || 0).toBe(0);
  });
});

describe('splitSupportTickets: order replies and Help & FAQ replies are counted apart', () => {
  it('separates tickets tied to an order from those that are not', async () => {
    const { splitSupportTickets } = await import('./supportBadgeStore');
    const { orderTickets, generalTickets } = splitSupportTickets([t('a', 'o1'), t('b', null), t('c', undefined), t('d', 'o2')]);
    expect(orderTickets.map((x) => x.ticketId)).toEqual(['a', 'd']);
    expect(generalTickets.map((x) => x.ticketId)).toEqual(['b', 'c']);
    expect(splitSupportTickets(undefined)).toEqual({ orderTickets: [], generalTickets: [] });
  });

  it('the hook reports orderTotal and generalTotal separately (total is both)', async () => {
    getMyAwaiting.mockResolvedValue({ tickets: [t('a', 'o1'), t('b', null), t('c', null)] });
    useSupportBadgeStore.getState().reset();
    const { result } = renderHook(() => useSupportBadges(true));
    await waitFor(() => expect(result.current.total).toBe(3));
    expect(result.current.orderTotal).toBe(1);
    expect(result.current.generalTotal).toBe(2);
  });

  it('when disabled everything is zero', () => {
    const { result } = renderHook(() => useSupportBadges(false));
    expect(result.current).toMatchObject({ total: 0, orderTotal: 0, generalTotal: 0 });
  });
});
