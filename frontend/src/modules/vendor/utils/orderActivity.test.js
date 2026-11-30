import { describe, it, expect, beforeEach } from 'vitest';
import { renderHook, act } from '@testing-library/react';
import { readSeen, writeSeen, unseenOf, markProgressOrderSeen, useOrderActivity } from './orderActivity';

const o = (id) => ({ _id: id });
beforeEach(() => localStorage.clear());

describe('seen state on this device', () => {
  it('starts empty, per vendor', () => {
    expect(readSeen('v1')).toEqual({ progress: {}, completed: {}, completedBaselined: false });
    expect(readSeen('')).toEqual({ progress: {}, completed: {}, completedBaselined: false });
  });

  it('is remembered, and kept apart for each vendor', () => {
    writeSeen('v1', { progress: { a: true }, completed: {}, completedBaselined: true });
    expect(readSeen('v1').progress).toEqual({ a: true });
    expect(readSeen('v2').progress).toEqual({});
  });

  it('survives corrupted storage', () => {
    localStorage.setItem('vendor_order_activity_v1_v1', '{not json');
    expect(readSeen('v1').progress).toEqual({});
    localStorage.setItem('vendor_order_activity_v1_v1', JSON.stringify({ progress: 'x', completed: null }));
    expect(readSeen('v1')).toEqual({ progress: {}, completed: {}, completedBaselined: false });
  });

  it('unseenOf lists only orders not seen yet, by id', () => {
    expect(unseenOf([o('a'), o('b'), { id: 'c' }], { a: true })).toEqual(['b', 'c']);
    expect(unseenOf(undefined, {})).toEqual([]);
    expect(unseenOf([{}], {})).toEqual([]);
  });

  it('markProgressOrderSeen works without the dashboard (e.g. opening an order from a link)', () => {
    markProgressOrderSeen('v1', 'o9');
    expect(readSeen('v1').progress).toEqual({ o9: true });
    markProgressOrderSeen('', 'o1');
    markProgressOrderSeen('v1', '');
    expect(readSeen('v1').progress).toEqual({ o9: true });
  });
});

const hook = (lists, vendorId = 'v1') => renderHook((props) => useOrderActivity(vendorId, props), { initialProps: lists });

describe('useOrderActivity', () => {
  it('Available: the count is the number of orders waiting for a decision, and falls as they are accepted or rejected', () => {
    const { result, rerender } = hook({ available: [o('a'), o('b'), o('c')], ready: true });
    expect(result.current.availableCount).toBe(3);
    rerender({ available: [o('b'), o('c')], ready: true });
    expect(result.current.availableCount).toBe(2);
    rerender({ available: [], ready: true });
    expect(result.current.availableCount).toBe(0);
  });

  it('In Progress: every order not opened yet counts, and opening one takes it off (1, 2, 3 ...)', () => {
    const inProgress = [o('a'), o('b'), o('c')];
    const { result } = hook({ inProgress, ready: true });
    expect(result.current.progressCount).toBe(3);
    expect([...result.current.progressUnseen].sort()).toEqual(['a', 'b', 'c']);
    act(() => result.current.markProgressSeen('b'));
    expect(result.current.progressCount).toBe(2);
    expect(result.current.progressUnseen.has('b')).toBe(false);
    act(() => result.current.markProgressSeen('a'));
    act(() => result.current.markProgressSeen('c'));
    expect(result.current.progressCount).toBe(0);
  });

  it('In Progress: a newly accepted order raises the count again, and it is remembered after a reload', () => {
    const first = hook({ inProgress: [o('a')], ready: true });
    act(() => first.result.current.markProgressSeen('a'));
    first.unmount();
    const { result, rerender } = hook({ inProgress: [o('a')], ready: true });
    expect(result.current.progressCount).toBe(0);
    rerender({ inProgress: [o('a'), o('new')], ready: true });
    expect(result.current.progressCount).toBe(1);
    expect([...result.current.progressUnseen]).toEqual(['new']);
  });

  it('Completed: orders that were already finished are not "new" the first time', () => {
    const { result } = hook({ completed: [o('x'), o('y')], ready: true });
    expect(result.current.completedCount).toBe(0);
  });

  it('Completed: nothing is decided while the first load is still going (an empty list is not "no orders")', () => {
    const { result, rerender } = hook({ completed: [], ready: false });
    expect(result.current.completedCount).toBe(0);
    expect(readSeen('v1').completedBaselined).toBe(false);
    rerender({ completed: [o('x'), o('y')], ready: true });
    expect(result.current.completedCount).toBe(0);
    expect(readSeen('v1').completedBaselined).toBe(true);
  });

  it('Completed: an order that finishes afterwards is new until the Completed section is tapped', () => {
    const { result, rerender } = hook({ completed: [o('x')], ready: true });
    rerender({ completed: [o('x'), o('fresh')], ready: true });
    expect(result.current.completedCount).toBe(1);
    rerender({ completed: [o('x'), o('fresh'), o('fresh2')], ready: true });
    expect(result.current.completedCount).toBe(2);
    act(() => result.current.markCompletedSeen());
    expect(result.current.completedCount).toBe(0);
  });

  it('Completed: once seen it stays seen after a reload, until another one finishes', () => {
    const first = hook({ completed: [o('x')], ready: true });
    first.rerender({ completed: [o('x'), o('fresh')], ready: true });
    act(() => first.result.current.markCompletedSeen());
    first.unmount();
    const { result, rerender } = hook({ completed: [o('x'), o('fresh')], ready: true });
    expect(result.current.completedCount).toBe(0);
    rerender({ completed: [o('x'), o('fresh'), o('again')], ready: true });
    expect(result.current.completedCount).toBe(1);
  });

  it('one vendor seeing an order does not clear it for another vendor on the same device', () => {
    const a = hook({ inProgress: [o('a')], ready: true }, 'v1');
    act(() => a.result.current.markProgressSeen('a'));
    const b = hook({ inProgress: [o('a')], ready: true }, 'v2');
    expect(b.result.current.progressCount).toBe(1);
  });
});
