import React, { useState } from 'react';
import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent, within } from '@testing-library/react';
import ThemedSelect from './ThemedSelect';

const Harness = ({ initial = '', onChange = () => {}, options = ['Male', 'Female'], ...rest }) => {
  const [value, setValue] = useState(initial);
  return (
    <ThemedSelect
      testId="gender-select"
      ariaLabel="Gender"
      value={value}
      onChange={(v) => { setValue(v); onChange(v); }}
      options={options}
      placeholder="Select gender"
      className="w-full border px-4 py-3"
      {...rest}
    />
  );
};

const trigger = () => screen.getByTestId('gender-select');
const list = () => screen.queryByRole('listbox');
const optionLabels = () => within(screen.getByRole('listbox')).getAllByRole('option').map((o) => o.textContent.trim());

describe('ThemedSelect', () => {
  it('shows the placeholder when nothing is chosen, and the chosen value otherwise', () => {
    const { unmount } = render(<Harness />);
    expect(trigger().textContent).toBe('Select gender');
    unmount();
    render(<Harness initial="Female" />);
    expect(trigger().textContent).toBe('Female');
  });

  it('opens a list with the placeholder row first, then the options', () => {
    render(<Harness />);
    expect(list()).toBeNull();
    fireEvent.click(trigger());
    expect(optionLabels()).toEqual(['Select gender', 'Male', 'Female']);
    expect(trigger().getAttribute('aria-expanded')).toBe('true');
  });

  it('is a real themed list, not the browser select (no <select> or <option> elements)', () => {
    const { container } = render(<Harness />);
    fireEvent.click(trigger());
    expect(container.querySelector('select')).toBeNull();
    expect(document.querySelector('option')).toBeNull();
  });

  it('choosing a row calls onChange with its value, closes the list and shows it', () => {
    const onChange = vi.fn();
    render(<Harness onChange={onChange} />);
    fireEvent.click(trigger());
    fireEvent.click(screen.getByRole('option', { name: 'Female' }));
    expect(onChange).toHaveBeenCalledWith('Female');
    expect(list()).toBeNull();
    expect(trigger().textContent).toBe('Female');
  });

  it('with nothing chosen the placeholder row is not painted like a chosen value', () => {
    render(<Harness />);
    fireEvent.click(trigger());
    const placeholderRow = screen.getByRole('option', { name: 'Select gender' });
    expect(placeholderRow.className).not.toMatch(/bg-slate-950/);
    fireEvent.click(screen.getByRole('option', { name: 'Male' }));
    fireEvent.click(trigger());
    expect(screen.getByRole('option', { name: 'Male' }).className).toMatch(/bg-slate-950/);
  });

  it('the chosen row is marked selected, and the placeholder row clears the choice again', () => {
    const onChange = vi.fn();
    render(<Harness initial="Male" onChange={onChange} />);
    fireEvent.click(trigger());
    expect(screen.getByRole('option', { name: 'Male' }).getAttribute('aria-selected')).toBe('true');
    expect(screen.getByRole('option', { name: 'Female' }).getAttribute('aria-selected')).toBe('false');
    fireEvent.click(screen.getByRole('option', { name: 'Select gender' }));
    expect(onChange).toHaveBeenCalledWith('');
    expect(trigger().textContent).toBe('Select gender');
  });

  it('works with the keyboard: arrows move, Enter chooses, Escape closes without changing', () => {
    const onChange = vi.fn();
    render(<Harness onChange={onChange} />);
    fireEvent.keyDown(trigger(), { key: 'ArrowDown' });
    expect(list()).not.toBeNull();
    fireEvent.keyDown(trigger(), { key: 'ArrowDown' });
    fireEvent.keyDown(trigger(), { key: 'ArrowDown' });
    fireEvent.keyDown(trigger(), { key: 'Enter' });
    expect(onChange).toHaveBeenCalledWith('Female');

    fireEvent.keyDown(trigger(), { key: 'ArrowDown' });
    fireEvent.keyDown(trigger(), { key: 'ArrowUp' });
    fireEvent.keyDown(trigger(), { key: 'Escape' });
    expect(list()).toBeNull();
    expect(onChange).toHaveBeenCalledTimes(1);
    expect(trigger().textContent).toBe('Female');
  });

  it('Home and End jump to the ends, and typing a letter jumps to a matching row', () => {
    const onChange = vi.fn();
    render(<Harness onChange={onChange} />);
    fireEvent.keyDown(trigger(), { key: 'Enter' });
    fireEvent.keyDown(trigger(), { key: 'End' });
    fireEvent.keyDown(trigger(), { key: 'Enter' });
    expect(onChange).toHaveBeenLastCalledWith('Female');
    fireEvent.keyDown(trigger(), { key: 'Enter' });
    fireEvent.keyDown(trigger(), { key: 'm' });
    fireEvent.keyDown(trigger(), { key: 'Enter' });
    expect(onChange).toHaveBeenLastCalledWith('Male');
  });

  it('tapping outside closes it', () => {
    render(<div><span data-testid="elsewhere">x</span><Harness /></div>);
    fireEvent.click(trigger());
    expect(list()).not.toBeNull();
    fireEvent.pointerDown(screen.getByTestId('elsewhere'));
    expect(list()).toBeNull();
  });

  it('tapping the field again closes it', () => {
    render(<Harness />);
    fireEvent.click(trigger());
    fireEvent.click(trigger());
    expect(list()).toBeNull();
  });

  it('a disabled field never opens', () => {
    render(<Harness disabled />);
    fireEvent.click(trigger());
    fireEvent.keyDown(trigger(), { key: 'Enter' });
    expect(list()).toBeNull();
    expect(trigger().disabled).toBe(true);
  });

  it('accepts { value, label } options too', () => {
    render(<Harness options={[{ value: 'm', label: 'Man' }, { value: 'w', label: 'Woman' }]} initial="w" />);
    expect(trigger().textContent).toBe('Woman');
    fireEvent.click(trigger());
    expect(optionLabels()).toEqual(['Select gender', 'Man', 'Woman']);
  });

  it('is announced properly to screen readers', () => {
    render(<Harness />);
    expect(trigger().getAttribute('role')).toBe('combobox');
    expect(trigger().getAttribute('aria-haspopup')).toBe('listbox');
    expect(trigger().getAttribute('aria-label')).toBe('Gender');
    fireEvent.click(trigger());
    expect(trigger().getAttribute('aria-controls')).toBe(screen.getByRole('listbox').id);
  });
});
