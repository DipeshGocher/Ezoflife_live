import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';

let capturedAutocomplete;
vi.mock('@react-google-maps/api', () => ({
  Autocomplete: ({ children, onLoad, onPlaceChanged }) => {
    // Hand the test a fake Autocomplete instance, like Google does onLoad.
    React.useEffect(() => {
      onLoad({ getPlace: () => capturedAutocomplete.place });
    }, []); // eslint-disable-line react-hooks/exhaustive-deps
    capturedAutocomplete.fire = onPlaceChanged;
    return <div>{children}</div>;
  },
}));
vi.mock('react-hot-toast', () => ({ default: { success: vi.fn(), error: vi.fn() } }));

import AddressFormModal from './AddressFormModal';

const emptyForm = { line1: '', line2: '', floor: '', landmark: '', pincode: '', city: '', state: '', location: null };

const renderModal = (props = {}) => {
  const onSave = vi.fn();
  const onPatch = vi.fn();
  const onChange = vi.fn();
  const utils = render(
    <AddressFormModal
      isOpen
      onClose={vi.fn()}
      isMapsLoaded
      addressTypes={['Home', 'Office', 'Other']}
      type="Home"
      onTypeChange={vi.fn()}
      formData={emptyForm}
      onChange={onChange}
      onPatch={onPatch}
      onSave={onSave}
      {...props}
    />,
  );
  return { ...utils, onSave, onPatch, onChange };
};

describe('AddressFormModal', () => {
  beforeEach(() => {
    capturedAutocomplete = { place: null, fire: null };
  });

  it('renders nothing when closed', () => {
    render(
      <AddressFormModal isOpen={false} onClose={vi.fn()} addressTypes={['Home']} type="Home" onTypeChange={vi.fn()}
        formData={emptyForm} onChange={vi.fn()} onPatch={vi.fn()} onSave={vi.fn()} />,
    );
    expect(screen.queryByTestId('address-modal')).toBeNull();
  });

  it('shows a "Save" button (never "Continue Updates"), in both add and edit mode', () => {
    const { unmount } = renderModal({ formData: { ...emptyForm, line1: 'A', pincode: '422013' } });
    expect(screen.getByRole('button', { name: 'Save' })).toBeTruthy();
    unmount();

    renderModal({ isEditing: true, formData: { ...emptyForm, line1: 'A', pincode: '422013' } });
    expect(screen.getByRole('button', { name: 'Save' })).toBeTruthy();
    expect(screen.queryByText(/Continue Updates/i)).toBeNull();
  });

  it('keeps the Save button OUTSIDE the scrolling area so it is always visible', () => {
    renderModal({ formData: { ...emptyForm, line1: 'A', pincode: '422013' } });
    const scroll = screen.getByTestId('address-modal-scroll');
    const save = screen.getByRole('button', { name: 'Save' });
    expect(scroll.className).toMatch(/overflow-y-auto/);
    expect(scroll.contains(save)).toBe(false);
    // the card itself must not clip/scroll the footer away
    expect(screen.getByTestId('address-modal').className).toMatch(/flex-col/);
    expect(screen.getByTestId('address-modal').className).toMatch(/max-h-\[calc\(100dvh-5rem\)\]/);
  });

  it('disables Save until line 1 and pincode are filled, then calls onSave', () => {
    const { onSave, unmount } = renderModal();
    const disabledSave = screen.getByRole('button', { name: 'Save' });
    expect(disabledSave.disabled).toBe(true);
    fireEvent.click(disabledSave);
    expect(onSave).not.toHaveBeenCalled();
    unmount();

    const second = renderModal({ formData: { ...emptyForm, line1: 'Flat 1', pincode: '422013' } });
    const save = screen.getByRole('button', { name: 'Save' });
    expect(save.disabled).toBe(false);
    fireEvent.click(save);
    expect(second.onSave).toHaveBeenCalledTimes(1);
  });

  it('marks mandatory fields with * and enables spell-check on free-text inputs', () => {
    renderModal();
    const line1Label = screen.getByText('Address Line 1').closest('p');
    expect(line1Label.textContent).toContain('*');
    expect(screen.getByText('Pincode').closest('p').textContent).toContain('*');
    expect(screen.getByText('Address Line 2').closest('p').textContent).not.toContain('*');
    expect(screen.getByPlaceholderText('Flat/House No, Building Name').getAttribute('spellcheck')).toBe('true');
    expect(screen.getByPlaceholderText('6-digit ZIP').getAttribute('spellcheck')).toBe('false');
  });

  it('only accepts digits in pincode (max 6)', () => {
    const { onChange } = renderModal();
    fireEvent.change(screen.getByPlaceholderText('6-digit ZIP'), { target: { value: '42a20-13999' } });
    expect(onChange).toHaveBeenCalledWith('pincode', '422013');
  });

  it('fills the form from a picked Google place without duplicating city/state/pincode', () => {
    const { onPatch } = renderModal();
    capturedAutocomplete.place = {
      name: 'Samraat Amozon',
      formatted_address: 'Samraat Amozon, Gangapur Rd, Anandvalli, Nashik, Maharashtra 422013, India',
      address_components: [
        { long_name: 'Nashik', types: ['locality'] },
        { long_name: 'Maharashtra', types: ['administrative_area_level_1'] },
        { long_name: 'India', types: ['country'] },
        { long_name: '422013', types: ['postal_code'] },
      ],
      geometry: { location: { lat: () => 19.99, lng: () => 73.79 } },
    };
    capturedAutocomplete.fire();
    expect(onPatch).toHaveBeenCalledTimes(1);
    expect(onPatch).toHaveBeenCalledWith({
      line1: 'Samraat Amozon',
      line2: 'Gangapur Rd, Anandvalli',
      city: 'Nashik',
      state: 'Maharashtra',
      pincode: '422013',
      location: { lat: 19.99, lng: 73.79 },
    });
  });

  it('ignores a place without geometry (user typed but did not pick a suggestion)', () => {
    const { onPatch } = renderModal();
    capturedAutocomplete.place = { name: 'half typed' };
    capturedAutocomplete.fire();
    expect(onPatch).not.toHaveBeenCalled();
  });

  it('hides the type selector when only one type exists (vendor / supplier "Facility")', () => {
    renderModal({ addressTypes: ['Facility'], type: 'Facility' });
    expect(screen.queryByRole('button', { name: 'Facility' })).toBeNull();
  });

  it('locks Home/Office when already taken', () => {
    renderModal({ isTypeDisabled: (t) => t === 'Home' });
    expect(screen.getByRole('button', { name: /Home/ }).disabled).toBe(true);
    expect(screen.getByRole('button', { name: /Office/ }).disabled).toBe(false);
  });
});
