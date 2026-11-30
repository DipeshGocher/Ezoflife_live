import React from 'react';
import { describe, it, expect } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import FieldLabel, { InfoTip, RequiredLegend } from './FieldLabel';
import StickyCta from './StickyCta';

describe('FieldLabel', () => {
  it('marks a mandatory field with a red * and announces it to screen readers', () => {
    render(<FieldLabel required>Business PAN</FieldLabel>);
    expect(screen.getByTestId('required-star').textContent).toBe('*');
    expect(screen.getByTestId('required-star').className).toMatch(/text-red-500/);
    expect(screen.getByText(/\(required\)/)).toBeTruthy();
  });

  it('shows no star on an optional field', () => {
    render(<FieldLabel>Brand</FieldLabel>);
    expect(screen.queryByTestId('required-star')).toBeNull();
  });

  it('shows an info button only when a hint is given', () => {
    const { rerender } = render(<FieldLabel>Brand</FieldLabel>);
    expect(screen.queryByTestId('info-tip')).toBeNull();
    rerender(<FieldLabel hint="The maker of the product.">Brand</FieldLabel>);
    expect(screen.getByRole('button', { name: 'About Brand' })).toBeTruthy();
  });

  it('renders as the requested element and keeps the given classes', () => {
    const { container } = render(<FieldLabel as="p" required className="text-[9px] font-black">City</FieldLabel>);
    const el = container.firstChild;
    expect(el.tagName).toBe('P');
    expect(el.className).toMatch(/text-\[9px\]/);
  });

  it('keeps a full-width block label full width, and does not mangle inline-block / other classes', () => {
    const { container, rerender } = render(<FieldLabel className="block text-xs mb-2" required>A</FieldLabel>);
    expect(container.firstChild.className).toMatch(/\bflex\b/);
    expect(container.firstChild.className).not.toMatch(/(^|\s)block(\s|$)/);
    expect(container.firstChild.className).toMatch(/text-xs/);
    rerender(<FieldLabel className="inline-block text-xs">A</FieldLabel>);
    expect(container.firstChild.className).toMatch(/inline-block/);
    expect(container.firstChild.className).toMatch(/inline-flex/);
  });

  it('is a real <label> linked to its input when htmlFor is given', () => {
    render(<><FieldLabel htmlFor="x" required>Name</FieldLabel><input id="x" /></>);
    expect(screen.getByLabelText(/Name/)).toBeTruthy();
  });
});

describe('InfoTip (hover tip that also works on phones and keyboards)', () => {
  const hint = 'Minimum order value for free delivery.';

  it('is hidden until hovered', () => {
    render(<InfoTip text={hint} label="MOV" />);
    expect(screen.queryByRole('tooltip')).toBeNull();
    fireEvent.mouseEnter(screen.getByTestId('info-tip').parentElement);
    expect(screen.getByRole('tooltip').textContent).toBe(hint);
    fireEvent.mouseLeave(screen.getByTestId('info-tip').parentElement);
    expect(screen.queryByRole('tooltip')).toBeNull();
  });

  it('opens on keyboard focus and closes with Escape', () => {
    render(<InfoTip text={hint} label="MOV" />);
    fireEvent.focus(screen.getByTestId('info-tip'));
    expect(screen.getByRole('tooltip')).toBeTruthy();
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(screen.queryByRole('tooltip')).toBeNull();
  });

  it('opens and closes on tap (no hover on touch screens)', async () => {
    render(<InfoTip text={hint} label="MOV" />);
    const btn = screen.getByTestId('info-tip');
    fireEvent.click(btn);
    expect(screen.getByRole('tooltip')).toBeTruthy();
    await new Promise((r) => setTimeout(r, 450)); // a click right after opening is the same tap, not a second one
    fireEvent.click(btn);
    expect(screen.queryByRole('tooltip')).toBeNull();
  });

  it('REGRESSION: a real tap (focus then click) leaves the tip OPEN, and a second tap closes it', async () => {
    const user = userEvent.setup();
    render(<InfoTip text={hint} label="MOV" />);
    await user.click(screen.getByTestId('info-tip')); // focus + click, like a finger or a mouse
    expect(screen.getByRole('tooltip')).toBeTruthy();
    await new Promise((r) => setTimeout(r, 450));
    await user.click(screen.getByTestId('info-tip'));
    expect(screen.queryByRole('tooltip')).toBeNull();
  });

  it('closes when the person taps elsewhere', () => {
    render(<div><InfoTip text={hint} label="MOV" /><p data-testid="outside">x</p></div>);
    fireEvent.click(screen.getByTestId('info-tip'));
    fireEvent.pointerDown(screen.getByTestId('outside'));
    expect(screen.queryByRole('tooltip')).toBeNull();
  });

  it('does not steal the click from a surrounding label/form', () => {
    let submitted = false;
    render(<form onSubmit={(e) => { e.preventDefault(); submitted = true; }}><InfoTip text={hint} label="MOV" /></form>);
    fireEvent.click(screen.getByTestId('info-tip'));
    expect(submitted).toBe(false); // it is a type="button"
  });

  it('renders nothing without text', () => {
    const { container } = render(<InfoTip text="" label="x" />);
    expect(container.firstChild).toBeNull();
  });
});

describe('RequiredLegend / StickyCta', () => {
  it('RequiredLegend explains the star', () => {
    render(<RequiredLegend />);
    expect(screen.getByText(/Mandatory field/)).toBeTruthy();
  });

  it('StickyCta pins its content above the bottom navigation', () => {
    render(<StickyCta><button>Logout</button></StickyCta>);
    const bar = screen.getByTestId('sticky-cta');
    expect(bar.className).toMatch(/fixed/);
    expect(bar.className).toMatch(/bottom-16/);
    expect(bar.textContent).toBe('Logout');
  });

  it('StickyCta renders into <body>, so an animated parent cannot move it off screen', () => {
    const { container } = render(<div style={{ transform: 'translateX(20px)' }}><StickyCta><button>Next</button></StickyCta></div>);
    expect(container.querySelector('[data-testid="sticky-cta"]')).toBeNull();
    expect(document.body.querySelector(':scope > [data-testid="sticky-cta"]')).not.toBeNull();
  });

  it('StickyCta can sit at the very bottom when there is no navigation', () => {
    render(<StickyCta aboveNav={false}><button>Save</button></StickyCta>);
    expect(screen.getByTestId('sticky-cta').className).toMatch(/bottom-0/);
  });
});
