import React from 'react';
import { describe, it, expect } from 'vitest';
import { render, screen } from '@testing-library/react';
import FreeDeliveryHint from './FreeDeliveryHint';

describe('FreeDeliveryHint', () => {
  it('with an amount, says THIS product ships free from that amount and that other products do not count', () => {
    render(<FreeDeliveryHint amount="1500" />);
    const hint = screen.getByTestId('free-delivery-hint');
    expect(hint.getAttribute('data-offered')).toBe('true');
    expect(hint.textContent).toContain('₹1500');
    expect(hint.textContent).toMatch(/This product ships free/);
    expect(hint.textContent).toMatch(/Other products in the same order do not count/);
    expect(hint.textContent).toMatch(/delivery charge on this product/);
  });

  it('the older "value" name still means the amount', () => {
    render(<FreeDeliveryHint value="1500" />);
    expect(screen.getByTestId('free-delivery-hint').textContent).toContain('₹1500');
  });

  it('with a quantity only, names the units', () => {
    render(<FreeDeliveryHint amount="0" qty="10" />);
    const hint = screen.getByTestId('free-delivery-hint');
    expect(hint.getAttribute('data-offered')).toBe('true');
    expect(hint.textContent).toContain('10 units');
    expect(hint.textContent).not.toContain('₹');
  });

  it('with both, says "or" by default and "and" when both are needed', () => {
    const { unmount } = render(<FreeDeliveryHint amount="500" qty="10" />);
    expect(screen.getByTestId('free-delivery-hint').textContent).toContain('₹500 or 10 units');
    unmount();
    render(<FreeDeliveryHint amount="500" qty="10" mode="all" />);
    expect(screen.getByTestId('free-delivery-hint').textContent).toContain('₹500 and 10 units');
  });

  it('with 0 or nothing, says free delivery is not offered on this product', () => {
    for (const v of [0, '0', '', undefined]) {
      const { unmount } = render(<FreeDeliveryHint amount={v} qty={v} />);
      const hint = screen.getByTestId('free-delivery-hint');
      expect(hint.getAttribute('data-offered')).toBe('false');
      expect(hint.textContent).toMatch(/Leave both at 0/);
      unmount();
    }
  });
});
