import React from 'react';
import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

import VendorOrderNotice from '../../vendor/components/VendorOrderNotice';
import RejectOrderDialog from './RejectOrderDialog';
import FreeDeliveryNotice from './FreeDeliveryNotice';
import SupplierOrderDetailsModal from './SupplierOrderDetailsModal';

const SUPPLIER = { _id: 's1', displayName: 'Ujjawal', phone: '2222222222', supplierDetails: { businessName: 'Ujjawal Traders' } };
const order = (over = {}) => ({ _id: 'o1', b2bOrderId: 'B2B-100200', status: 'SUBMITTED', supplier: SUPPLIER, items: [{ name: 'Caustic Soda', quantity: 2, price: 118, gst: 18 }], totalAmount: 286, deliveryCharge: 50, vendor: { displayName: 'V' }, ...over });

describe('13a: VendorOrderNotice (a placed order cannot be changed by the vendor)', () => {
  it('says the order cannot be changed and gives the supplier name and a tap-to-call phone number', () => {
    render(<VendorOrderNotice order={order()} />);
    const note = screen.getByTestId('order-locked-notice');
    expect(note.textContent).toMatch(/can’t be changed/i);
    expect(note.textContent).toMatch(/contact the supplier, Ujjawal Traders/);
    const phone = screen.getByTestId('supplier-phone');
    expect(phone.textContent).toContain('2222222222');
    expect(phone.getAttribute('href')).toBe('tel:2222222222');
  });

  it('applies at every stage before the order is finished', () => {
    for (const status of ['SUBMITTED', 'ACCEPTED', 'PROCESSING', 'DISPATCHED']) {
      const { unmount } = render(<VendorOrderNotice order={order({ status })} />);
      expect(screen.getByTestId('order-locked-notice')).toBeTruthy();
      unmount();
    }
  });

  it('is not shown on delivered / cancelled orders', () => {
    for (const status of ['DELIVERED', 'SETTLED', 'CANCELLED']) {
      const { container, unmount } = render(<VendorOrderNotice order={order({ status })} />);
      expect(container.firstChild).toBeNull();
      unmount();
    }
  });

  it('falls back to the saved supplier snapshot, or a polite message when the supplier is not known yet', () => {
    const { unmount } = render(<VendorOrderNotice order={order({ supplier: null, supplierSnapshot: { businessName: 'Old Co', phone: '3333333333' } })} />);
    expect(screen.getByTestId('order-locked-notice').textContent).toMatch(/Old Co/);
    expect(screen.getByTestId('supplier-phone').textContent).toContain('3333333333');
    unmount();
    render(<VendorOrderNotice order={order({ supplier: null })} />);
    expect(screen.getByTestId('order-locked-notice').textContent).toMatch(/once they accept/i);
    expect(screen.queryByTestId('supplier-phone')).toBeNull();
  });

  it('a rejected order shows who rejected it and the reason, instead of the "cannot change" note', () => {
    render(<VendorOrderNotice order={order({ status: 'REJECTED', rejection: { reason: 'Out of stock until next week' } })} />);
    expect(screen.queryByTestId('order-locked-notice')).toBeNull();
    const n = screen.getByTestId('order-rejected-notice');
    expect(n.textContent).toMatch(/Rejected by supplier/);
    expect(n.textContent).toMatch(/Out of stock until next week/);
    expect(n.textContent).toMatch(/another supplier/i);
  });

  it('the compact (list) version drops the long advice but keeps the reason', () => {
    render(<VendorOrderNotice compact order={order({ status: 'REJECTED', rejection: { reason: 'No stock' } })} />);
    expect(screen.getByTestId('order-rejected-notice').textContent).toMatch(/No stock/);
    expect(screen.getByTestId('order-rejected-notice').textContent).not.toMatch(/another supplier/i);
  });
});

describe('13a: RejectOrderDialog (supplier must give a reason)', () => {
  it('Reject is disabled until a real reason is typed, and the reason is marked mandatory', async () => {
    const user = userEvent.setup();
    render(<RejectOrderDialog order={order()} onConfirm={vi.fn()} onClose={vi.fn()} />);
    const btn = screen.getByRole('button', { name: 'Reject order' });
    expect(btn.disabled).toBe(true);
    expect(screen.getByTestId('required-star')).toBeTruthy();
    await user.type(screen.getByRole('textbox'), 'no');
    expect(btn.disabled).toBe(true); // too short
    await user.type(screen.getByRole('textbox'), ' stock');
    expect(btn.disabled).toBe(false);
  });

  it('submits the cleaned-up reason and shows the order number', async () => {
    const user = userEvent.setup();
    const onConfirm = vi.fn().mockResolvedValue();
    render(<RejectOrderDialog order={order()} onConfirm={onConfirm} onClose={vi.fn()} />);
    expect(screen.getByText('#B2B-100200')).toBeTruthy();
    await user.type(screen.getByRole('textbox'), '  Out   of stock  ');
    await user.click(screen.getByRole('button', { name: 'Reject order' }));
    await waitFor(() => expect(onConfirm).toHaveBeenCalledWith('Out of stock'));
  });

  it('keeps the dialog open and shows the server message when rejecting fails', async () => {
    const user = userEvent.setup();
    const onClose = vi.fn();
    render(<RejectOrderDialog order={order()} onConfirm={vi.fn().mockRejectedValue(new Error('An order can only be rejected before it is dispatched.'))} onClose={onClose} />);
    await user.type(screen.getByRole('textbox'), 'Truck broke down');
    await user.click(screen.getByRole('button', { name: 'Reject order' }));
    expect((await screen.findByRole('alert')).textContent).toMatch(/before it is dispatched/);
    expect(onClose).not.toHaveBeenCalled();
    expect(screen.getByRole('button', { name: 'Reject order' }).disabled).toBe(false); // may try again
  });

  it('"Keep order" closes without rejecting', async () => {
    const user = userEvent.setup();
    const onConfirm = vi.fn(); const onClose = vi.fn();
    render(<RejectOrderDialog order={order()} onConfirm={onConfirm} onClose={onClose} />);
    await user.click(screen.getByRole('button', { name: 'Keep order' }));
    expect(onClose).toHaveBeenCalled();
    expect(onConfirm).not.toHaveBeenCalled();
  });

  it('renders nothing without an order', () => {
    const { container } = render(<RejectOrderDialog order={null} onConfirm={vi.fn()} onClose={vi.fn()} />);
    expect(container.firstChild).toBeNull();
  });
});

describe('13b: FreeDeliveryNotice explains the supplier\'s own free-delivery rule', () => {
  it('applied: names the order value and the supplier\'s minimum, and where to change it', () => {
    render(<FreeDeliveryNotice order={order({ deliveryCharge: 0, freeDelivery: { applied: true, threshold: 100, goodsSubtotal: 100 } })} />);
    const n = screen.getByTestId('free-delivery-notice');
    expect(n.dataset.applied).toBe('true');
    expect(n.textContent).toMatch(/Free delivery applied/);
    expect(n.textContent).toMatch(/₹100/);
    expect(n.textContent).toMatch(/free-delivery minimum/);
    expect(n.textContent).toMatch(/MOV for free delivery/);
  });

  it('not reached: says delivery was charged and why', () => {
    render(<FreeDeliveryNotice order={order({ deliveryCharge: 50, freeDelivery: { applied: false, threshold: 500, goodsSubtotal: 200 } })} />);
    const n = screen.getByTestId('free-delivery-notice');
    expect(n.dataset.applied).toBe('false');
    expect(n.textContent).toMatch(/Delivery charged/);
    expect(n.textContent).toMatch(/₹200/);
    expect(n.textContent).toMatch(/₹500/);
    expect(n.textContent).toMatch(/₹50/);
  });

  it('older orders without the saved rule: free delivery is still stated, charged delivery says nothing misleading', () => {
    const { unmount } = render(<FreeDeliveryNotice order={order({ deliveryCharge: 0 })} />);
    expect(screen.getByTestId('free-delivery-notice').textContent).toMatch(/Delivery is free/);
    unmount();
    const { container } = render(<FreeDeliveryNotice order={order({ deliveryCharge: 50 })} />);
    expect(container.firstChild).toBeNull();
  });

  it('a supplier with no free-delivery minimum gets no notice', () => {
    const { container } = render(<FreeDeliveryNotice order={order({ deliveryCharge: 40, freeDelivery: { applied: false, threshold: 0, goodsSubtotal: 200 } })} />);
    expect(container.firstChild).toBeNull();
  });
});

describe('13b: FreeDeliveryNotice for orders decided per product', () => {
  const line = (over = {}) => ({ materialId: 'm1', name: 'Caustic Soda', quantity: 6, amount: 600, minAmount: 500, minQty: 0, mode: 'any', hasRule: true, free: true, charge: 0, ...over });

  it('lists each product with its own minimum and whether it shipped free', () => {
    render(<FreeDeliveryNotice order={order({ deliveryCharge: 40, freeDelivery: { applied: true, threshold: 0, goodsSubtotal: 700, lines: [
      line(),
      line({ materialId: 'm2', name: 'Soap', quantity: 2, amount: 100, minAmount: 0, minQty: 10, free: false, charge: 40 }),
    ] } })} />);
    const n = screen.getByTestId('free-delivery-notice');
    expect(n.dataset.perProduct).toBe('true');
    expect(n.dataset.applied).toBe('true');
    expect(n.textContent).toMatch(/Free delivery on some products/);
    const rows = screen.getAllByTestId('free-delivery-line');
    expect(rows).toHaveLength(2);
    expect(rows[0].dataset.free).toBe('true');
    expect(rows[0].textContent).toMatch(/Caustic Soda/);
    expect(rows[0].textContent).toMatch(/minimum is ₹500/);
    expect(rows[1].dataset.free).toBe('false');
    expect(rows[1].textContent).toMatch(/minimum is 10 units/);
    expect(rows[1].textContent).toMatch(/Charged ₹40/);
  });

  it('every product with an offer shipped free and nothing was charged', () => {
    render(<FreeDeliveryNotice order={order({ deliveryCharge: 0, freeDelivery: { applied: true, threshold: 0, goodsSubtotal: 600, lines: [line()] } })} />);
    expect(screen.getByTestId('free-delivery-notice').textContent).toMatch(/Free delivery applied/);
  });

  it('no product reached its minimum: delivery charged, each product says so', () => {
    render(<FreeDeliveryNotice order={order({ deliveryCharge: 40, freeDelivery: { applied: false, threshold: 0, goodsSubtotal: 100, lines: [line({ amount: 100, quantity: 1, free: false, charge: 40 })] } })} />);
    const n = screen.getByTestId('free-delivery-notice');
    expect(n.dataset.applied).toBe('false');
    expect(n.textContent).toMatch(/Delivery charged/);
    expect(n.textContent).toMatch(/Charged ₹40/);
  });

  it('shows an "either" or "both" minimum in plain words', () => {
    render(<FreeDeliveryNotice order={order({ deliveryCharge: 0, freeDelivery: { applied: true, threshold: 0, goodsSubtotal: 600, lines: [line({ minAmount: 500, minQty: 10, mode: 'all' })] } })} />);
    expect(screen.getByTestId('free-delivery-line').textContent).toMatch(/₹500 and 10 units/);
  });

  it('products without an offer are not listed', () => {
    const { container } = render(<FreeDeliveryNotice order={order({ deliveryCharge: 40, freeDelivery: { applied: false, threshold: 0, goodsSubtotal: 100, lines: [line({ hasRule: false, minAmount: 0, free: false, charge: 40 })] } })} />);
    expect(container.firstChild).toBeNull();
  });
});

describe('Supplier order details modal', () => {
  it('shows the free-delivery explanation inside the bill summary', () => {
    render(<SupplierOrderDetailsModal order={order({ deliveryCharge: 0, freeDelivery: { applied: true, threshold: 100, goodsSubtotal: 100 } })} statusLabel="New" onClose={vi.fn()} />);
    expect(screen.getByTestId('free-delivery-notice').textContent).toMatch(/Free delivery applied/);
  });

  it('offers Reject only when the page allows it, next to Accept', () => {
    const onReject = vi.fn(); const onAccept = vi.fn();
    const { unmount } = render(<SupplierOrderDetailsModal order={order()} onClose={vi.fn()} onAccept={onAccept} onReject={onReject} />);
    fireEvent.click(screen.getByTestId('reject-order'));
    expect(onReject).toHaveBeenCalledTimes(1);
    expect(screen.getByRole('button', { name: /accept order/i })).toBeTruthy();
    unmount();
    render(<SupplierOrderDetailsModal order={order({ status: 'DISPATCHED' })} onClose={vi.fn()} onReject={null} />);
    expect(screen.queryByTestId('reject-order')).toBeNull();
  });
});
