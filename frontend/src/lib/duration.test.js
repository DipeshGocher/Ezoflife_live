import { describe, it, expect } from 'vitest';
import { formatDuration, minutesBetween } from './duration';

describe('formatDuration', () => {
  it('under an hour: minutes only', () => {
    expect(formatDuration(0)).toBe('0m');
    expect(formatDuration(1)).toBe('1m');
    expect(formatDuration(59)).toBe('59m');
  });

  it('under a day: hours and minutes', () => {
    expect(formatDuration(60)).toBe('1h 0m');
    expect(formatDuration(185)).toBe('3h 5m');
    expect(formatDuration(24 * 60 - 1)).toBe('23h 59m');
  });

  it('a day or more: days and hours, never hundreds of hours', () => {
    expect(formatDuration(24 * 60)).toBe('1d');
    expect(formatDuration(25 * 60 + 40)).toBe('1d 1h');
    expect(formatDuration(616 * 60 + 18)).toBe('25d 16h'); // the vendor dashboard case: 616h 18m
    expect(formatDuration(26 * 24 * 60)).toBe('26d');
    expect(formatDuration(400 * 24 * 60 + 5 * 60)).toBe('400d 5h');
  });

  it('is safe with nonsense', () => {
    for (const bad of [-5, NaN, undefined, null, 'abc']) expect(formatDuration(bad)).toBe('0m');
    expect(formatDuration('90')).toBe('1h 30m');
    expect(formatDuration(59.9)).toBe('59m');
  });
});

describe('minutesBetween', () => {
  it('counts whole minutes between two moments', () => {
    expect(minutesBetween('2026-11-04T19:05:00Z', '2026-11-04T19:35:30Z')).toBe(30);
    expect(minutesBetween(new Date('2026-11-04T19:05:00Z'), new Date('2026-11-30T11:23:00Z'))).toBe(25 * 1440 + 16 * 60 + 18);
  });

  it('never goes negative, and survives bad dates', () => {
    expect(minutesBetween('2026-11-30T00:00:00Z', '2026-11-01T00:00:00Z')).toBe(0);
    expect(minutesBetween('not a date', new Date())).toBe(0);
    expect(minutesBetween(undefined, new Date())).toBe(0);
  });
});
