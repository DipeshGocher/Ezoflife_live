import { describe, it, expect } from 'vitest';
import { UNIT_CHOICES, splitUnit, resolveUnit, unitProblem, unitLabel, rateText, withUnit, stockProblem } from './supplyUnit';

describe('the units a supplier can choose', () => {
  it('are Kg, Gram, Litre and ml (plus "Other" to write their own)', () => {
    expect(UNIT_CHOICES).toEqual(['Kg', 'Gram', 'Litre', 'ml']);
  });

  it('a saved unit goes back into the picker: standard ones as they are, anything else as "Other"', () => {
    expect(splitUnit('Litre')).toEqual({ choice: 'Litre', custom: '' });
    expect(splitUnit('Box of 12')).toEqual({ choice: 'Other', custom: 'Box of 12' });
    expect(splitUnit('')).toEqual({ choice: '', custom: '' });
    expect(splitUnit(undefined)).toEqual({ choice: '', custom: '' });
  });

  it('what the picker holds becomes one plain unit text', () => {
    expect(resolveUnit('Kg', 'ignored')).toBe('Kg');
    expect(resolveUnit('Other', '  Box   of 12 ')).toBe('Box of 12');
    expect(resolveUnit('Other', '')).toBe('');
    expect(resolveUnit('', 'x')).toBe('');
  });
});

describe('checking a unit', () => {
  it('a blank unit is a problem; a word is fine', () => {
    expect(unitProblem('')).toMatch(/unit/i);
    expect(unitProblem('   ')).toMatch(/unit/i);
    expect(unitProblem(undefined)).toMatch(/unit/i);
    expect(unitProblem('Kg')).toBeNull();
    expect(unitProblem('Piece')).toBeNull();
    expect(unitProblem('किलो')).toBeNull();
  });

  it('numbers, symbols and very long text are problems', () => {
    for (const bad of ['100', '12.5', '<b>', '$$', 'x'.repeat(21)]) expect(unitProblem(bad), bad).not.toBeNull();
    expect(unitProblem('x'.repeat(20))).toBeNull();
  });
});

describe('showing a rate', () => {
  it('reads "₹100 / Kg", and "₹100 / unit" for old products that have no unit', () => {
    expect(rateText(100, 'Kg')).toBe('₹100 / Kg');
    expect(rateText('45.5', 'Litre')).toBe('₹45.5 / Litre');
    expect(rateText(100, '')).toBe('₹100 / unit');
    expect(rateText(100, undefined)).toBe('₹100 / unit');
    expect(rateText(undefined, 'Kg')).toBe('₹0 / Kg');
  });

  it('unitLabel falls back to "unit"', () => {
    expect(unitLabel(' Gram ')).toBe('Gram');
    expect(unitLabel(null)).toBe('unit');
  });

  it('stock gets the unit unless it already has words', () => {
    expect(withUnit('500', 'Kg')).toBe('500 Kg');
    expect(withUnit('10 Litres', 'Litre')).toBe('10 Litres');
    expect(withUnit('-', 'Kg')).toBe('-');
    expect(withUnit('', 'Kg')).toBe('-');
  });
});

describe('checking the stock', () => {
  it('a number (or empty / "-") is fine; words are not', () => {
    for (const ok of ['500', '12.5', '', '-', undefined, '10 Litres']) expect(stockProblem(ok), String(ok)).toBeNull();
    for (const bad of ['lots', 'abc 5', '-5', '5kg!']) expect(stockProblem(bad), bad).toMatch(/number/i);
  });
});
