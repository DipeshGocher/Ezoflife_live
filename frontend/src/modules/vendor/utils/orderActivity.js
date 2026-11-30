import { useCallback, useEffect, useMemo, useState } from 'react';

/**
 * Order-activity bubbles on the vendor home page (separate from the red support bubbles).
 *
 *   Available    one bubble per order nobody has answered yet; it goes when the vendor accepts or rejects it
 *                (the order simply leaves the list), so the tab count is the number of orders waiting for a decision.
 *   In Progress  an accepted order is "new" until the vendor opens it with View order. The tab shows how many
 *                have not been opened yet (1, 2, 3...).
 *   Completed    an order that finishes is "new" until the vendor taps the Completed section.
 *
 * What the vendor has already seen is remembered on this device, per vendor.
 */
const KEY_PREFIX = 'vendor_order_activity_v1_';
const EMPTY = () => ({ progress: {}, completed: {}, completedBaselined: false });

const storageKey = (vendorId) => `${KEY_PREFIX}${vendorId}`;
const idOf = (order) => String(order?._id || order?.id || '');

export const readSeen = (vendorId) => {
  if (!vendorId) return EMPTY();
  try {
    const parsed = JSON.parse(localStorage.getItem(storageKey(vendorId)) || 'null');
    if (!parsed || typeof parsed !== 'object') return EMPTY();
    return {
      progress: parsed.progress && typeof parsed.progress === 'object' ? parsed.progress : {},
      completed: parsed.completed && typeof parsed.completed === 'object' ? parsed.completed : {},
      completedBaselined: parsed.completedBaselined === true,
    };
  } catch {
    return EMPTY();
  }
};

export const writeSeen = (vendorId, seen) => {
  if (!vendorId) return;
  try { localStorage.setItem(storageKey(vendorId), JSON.stringify(seen)); } catch { /* storage blocked: bubbles just come back */ }
};

/** Which of these orders has the vendor not looked at yet? */
export const unseenOf = (orders, seenMap) =>
  (orders || []).map(idOf).filter((id) => id && !seenMap?.[id]);

/** Record that one in-progress order was opened. Safe to call from any page. */
export const markProgressOrderSeen = (vendorId, orderId) => {
  if (!vendorId || !orderId) return;
  const seen = readSeen(vendorId);
  if (seen.progress[String(orderId)]) return;
  writeSeen(vendorId, { ...seen, progress: { ...seen.progress, [String(orderId)]: true } });
};

/**
 * @param {string} vendorId
 * @param {{ available: object[], inProgress: object[], completed: object[], ready: boolean }} lists
 *        `ready` is false until the first load has finished, so an empty list is never mistaken for "no orders".
 */
export const useOrderActivity = (vendorId, { available = [], inProgress = [], completed = [], ready = false } = {}) => {
  const [seen, setSeen] = useState(() => readSeen(vendorId));

  useEffect(() => { setSeen(readSeen(vendorId)); }, [vendorId]);

  const commit = useCallback((next) => {
    setSeen(next);
    writeSeen(vendorId, next);
  }, [vendorId]);

  // The first time on this device, orders that were already finished are not "new": only ones that finish from now on are.
  useEffect(() => {
    if (!ready || !vendorId || seen.completedBaselined) return;
    const done = {};
    completed.forEach((o) => { done[idOf(o)] = true; });
    commit({ ...seen, completedBaselined: true, completed: { ...seen.completed, ...done } });
  }, [ready, vendorId, seen, completed, commit]);

  const progressUnseen = useMemo(() => new Set(unseenOf(inProgress, seen.progress)), [inProgress, seen.progress]);
  const completedUnseen = useMemo(
    () => new Set(seen.completedBaselined ? unseenOf(completed, seen.completed) : []),
    [completed, seen.completed, seen.completedBaselined],
  );

  const markProgressSeen = useCallback((orderId) => {
    const id = String(orderId || '');
    if (!id || seen.progress[id]) return;
    commit({ ...seen, progress: { ...seen.progress, [id]: true } });
  }, [seen, commit]);

  const markCompletedSeen = useCallback(() => {
    const all = {};
    completed.forEach((o) => { all[idOf(o)] = true; });
    if (Object.keys(all).every((id) => seen.completed[id])) return;
    commit({ ...seen, completedBaselined: true, completed: { ...seen.completed, ...all } });
  }, [completed, seen, commit]);

  return {
    availableCount: available.length,
    progressUnseen,
    progressCount: progressUnseen.size,
    completedUnseen,
    completedCount: completedUnseen.size,
    markProgressSeen,
    markCompletedSeen,
  };
};
