import React, { useState } from 'react';
import { describe, it, expect } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { pickOption, openOptions } from '../../test-utils/pickOption';
import UnitPicker from './UnitPicker';

// A form that keeps the unit the way the real ones do: one plain string.
const Harness = ({ start = '' }) => {
  const [unit, setUnit] = useState(start);
  return (
    <div>
      <UnitPicker value={unit} onChange={setUnit} />
      <output data-testid="unit">{unit}</output>
      <button onClick={() => setUnit('')}>reset</button>
      <button onClick={() => setUnit('Gram')}>fill</button>
    </div>
  );
};
const trigger = () => screen.getByLabelText('Unit');
const stored = () => screen.getByTestId('unit').textContent;

describe('UnitPicker', () => {
  it('offers Kg, Gram, Litre, ml and Other, and starts with nothing chosen', () => {
    render(<Harness />);
    expect(openOptions(trigger()).map(([v]) => v)).toEqual(['Kg', 'Gram', 'Litre', 'ml', 'Other']);
    expect(stored()).toBe('');
  });

  it('choosing Litre stores "Litre"', () => {
    render(<Harness />);
    pickOption(trigger(), 'Litre');
    expect(stored()).toBe('Litre');
    expect(screen.queryByLabelText('Your own unit')).toBeNull();
  });

  it('choosing Other shows a box; what the supplier writes is stored', () => {
    render(<Harness />);
    pickOption(trigger(), 'Other');
    const box = screen.getByLabelText('Your own unit');
    expect(stored()).toBe('');
    fireEvent.change(box, { target: { value: 'Box of 12' } });
    expect(stored()).toBe('Box of 12');
  });

  it('an old product that was saved with "Piece" opens as Other with the word filled in', () => {
    render(<Harness start="Piece" />);
    expect(screen.getByLabelText('Your own unit').value).toBe('Piece');
    expect(stored()).toBe('Piece');
  });

  it('switching from Other back to Kg drops the written word', () => {
    render(<Harness />);
    pickOption(trigger(), 'Other');
    fireEvent.change(screen.getByLabelText('Your own unit'), { target: { value: 'Box' } });
    pickOption(trigger(), 'Kg');
    expect(stored()).toBe('Kg');
    expect(screen.queryByLabelText('Your own unit')).toBeNull();
  });

  it('follows the form when it is reset or filled from a template', () => {
    render(<Harness start="Kg" />);
    fireEvent.click(screen.getByText('fill'));
    expect(trigger().textContent).toContain('Gram');
    fireEvent.click(screen.getByText('reset'));
    expect(stored()).toBe('');
    expect(trigger().textContent).toContain('Select unit');
  });
});

describe('UnitPicker: writing a pack size', () => {
  it('"Other" shows an example and a hint about writing the pack size, and "Bag of 5 Kg" fits', () => {
    render(<Harness />);
    expect(screen.queryByTestId('unit-size-hint')).toBeNull();
    pickOption(trigger(), 'Other');
    const box = screen.getByLabelText('Your own unit');
    expect(box.getAttribute('placeholder')).toBe('e.g. Bag of 5 Kg, Box of 12 Pcs');
    expect(screen.getByTestId('unit-size-hint').textContent).toMatch(/Bag of 5 Kg/);
    fireEvent.change(box, { target: { value: 'Bag of 5 Kg' } });
    expect(stored()).toBe('Bag of 5 Kg');
  });
});
