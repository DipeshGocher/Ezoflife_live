import React from 'react';
import { describe, it, expect } from 'vitest';
import { render, screen } from '@testing-library/react';
import FreeDeliveryHint from './FreeDeliveryHint';

describe('FreeDeliveryHint', () => {
  it('with an amount, says delivery is free from that order value and what the vendor sees', () => {
    render(<FreeDeliveryHint value="1500" />);
    const hint = screen.getByTestId('free-delivery-hint');
    expect(hint.getAttribute('data-offered')).toBe('true');
    expect(hint.textContent).toContain('₹1,500');
    expect(hint.textContent).toContain('Free Delivery Unlocked!');
    expect(hint.textContent).toMatch(/delivery charge/);
  });

  it('with 0 or nothing, says free delivery is not offered', () => {
    for (const v of [0, '0', '', undefined]) {
      const { unmount } = render(<FreeDeliveryHint value={v} />);
      const hint = screen.getByTestId('free-delivery-hint');
      expect(hint.getAttribute('data-offered')).toBe('false');
      expect(hint.textContent).toMatch(/0 means you do not offer free delivery/);
      unmount();
    }
  });
});
