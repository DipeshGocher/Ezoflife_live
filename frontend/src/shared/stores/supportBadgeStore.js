import { useEffect, useMemo } from 'react';
import { create } from 'zustand';
import { ticketApi } from '../../lib/api';
import socket from '../../lib/socket';

/**
 * Notification bubbles for support replies (vendor and customer apps).
 *
 * The server decides which tickets are "waiting on you" (support replied or
 * changed the status and you have not acted). A bubble is therefore tied to an
 * order, and it only disappears after an action: replying, or the ticket being
 * resolved. Opening a tab or the chat does not clear it.
 */
const useSupportBadgeStore = create((set) => ({
    tickets: [],          // [{ ticketId, orderId, subject, status }]
    loaded: false,
    refresh: async () => {
        try {
            const res = await ticketApi.getMyAwaiting();
            set({ tickets: Array.isArray(res?.tickets) ? res.tickets : [], loaded: true });
        } catch {
            // Keep the last known bubbles on a network blip rather than flashing them off.
        }
    },
    reset: () => set({ tickets: [], loaded: false }),
}));

/** Orders (by id string) that currently have a support reply waiting on this user. */
export const orderIdSetFrom = (tickets) =>
    new Set((tickets || []).map((t) => t.orderId).filter(Boolean).map(String));

/**
 * Split the waiting tickets: those tied to an order (shown on that order) and those raised from Help & FAQ
 * (no order; shown on Help & FAQ / My Support Requests). The Orders tab must only count the first kind, or it
 * lights up for a reply that is not on any order.
 */
export const splitSupportTickets = (tickets) => {
    const list = Array.isArray(tickets) ? tickets : [];
    return { orderTickets: list.filter((t) => t.orderId), generalTickets: list.filter((t) => !t.orderId) };
};

/** How many of the given orders carry a bubble. */
export const countBubbles = (orders, orderIdSet) =>
    (orders || []).filter((o) => orderIdSet.has(String(o?._id || o?.id))).length;

const POLL_MS = 20000;

/**
 * Keeps the bubbles fresh: on mount, every 20s, when the tab regains focus,
 * and instantly when the server pushes a support update.
 */
export const useSupportBadges = (enabled = true) => {
    const tickets = useSupportBadgeStore((s) => s.tickets);
    const refresh = useSupportBadgeStore((s) => s.refresh);

    useEffect(() => {
        if (!enabled) return undefined;
        refresh();
        const interval = setInterval(refresh, POLL_MS);
        const onFocus = () => { if (document.visibilityState !== 'hidden') refresh(); };
        window.addEventListener('focus', onFocus);
        document.addEventListener('visibilitychange', onFocus);
        socket.on('support_update', refresh);
        socket.on('push_notification', refresh);
        return () => {
            clearInterval(interval);
            window.removeEventListener('focus', onFocus);
            document.removeEventListener('visibilitychange', onFocus);
            socket.off('support_update', refresh);
            socket.off('push_notification', refresh);
        };
    }, [refresh, enabled]);

    const orderIds = useMemo(() => orderIdSetFrom(tickets), [tickets]);
    const { orderTickets, generalTickets } = useMemo(() => splitSupportTickets(tickets), [tickets]);
    return enabled
        ? { tickets, total: tickets.length, orderTotal: orderTickets.length, generalTotal: generalTickets.length, orderIds, refresh }
        : { tickets: [], total: 0, orderTotal: 0, generalTotal: 0, orderIds: new Set(), refresh };
};

export default useSupportBadgeStore;
