import { describe, it, expect } from 'vitest';
import { isPlusCode, parsePlace, buildFullAddress, addressToFormData, hasLocation } from './addressUtils';

const loc = (lat, lng) => ({ lat: () => lat, lng: () => lng });

const nashikPlace = {
  name: 'Samraat Amozon',
  formatted_address: 'Samraat Amozon, Gangapur Rd, Serene Meadows, Anandvalli, Nashik, Maharashtra 422013, India',
  address_components: [
    { long_name: 'Anandvalli', types: ['sublocality_level_1'] },
    { long_name: 'Nashik', types: ['locality'] },
    { long_name: 'Maharashtra', types: ['administrative_area_level_1'] },
    { long_name: 'India', types: ['country'] },
    { long_name: '422013', types: ['postal_code'] },
  ],
  geometry: { location: loc(19.9975, 73.7898) },
};

describe('isPlusCode', () => {
  it('detects Google Plus Codes', () => {
    expect(isPlusCode('2P8P+H9J')).toBe(true);
    expect(isPlusCode('2P8P+H9J, Serene Meadows')).toBe(true);
    expect(isPlusCode('Samraat Amozon')).toBe(false);
    expect(isPlusCode('')).toBe(false);
  });
});

describe('parsePlace', () => {
  it('returns null when the place has no geometry', () => {
    expect(parsePlace(null)).toBeNull();
    expect(parsePlace({ name: 'typed text only' })).toBeNull();
  });

  it('does not copy city/state/pincode/country into line 2', () => {
    const p = parsePlace(nashikPlace);
    expect(p.line1).toBe('Samraat Amozon');
    expect(p.line2).toBe('Gangapur Rd, Serene Meadows, Anandvalli');
    expect(p.city).toBe('Nashik');
    expect(p.state).toBe('Maharashtra');
    expect(p.pincode).toBe('422013');
    expect(p.location).toEqual({ lat: 19.9975, lng: 73.7898 });
  });

  it('never uses a Plus Code as line 1', () => {
    const p = parsePlace({
      ...nashikPlace,
      name: '2P8P+H9J',
      formatted_address: '2P8P+H9J, Serene Meadows, Anandvalli, Nashik, Maharashtra 422013, India',
      address_components: [
        { long_name: '12', types: ['street_number'] },
        { long_name: 'Gangapur Road', types: ['route'] },
        ...nashikPlace.address_components,
      ],
    });
    expect(p.line1).toBe('12 Gangapur Road');
    expect(p.line2).not.toMatch(/\+/);
    expect(p.line2).toBe('Serene Meadows, Anandvalli');
  });
});

describe('buildFullAddress', () => {
  it('builds each part exactly once for a picked place', () => {
    const p = parsePlace(nashikPlace);
    const full = buildFullAddress(p);
    expect(full).toBe('Samraat Amozon, Gangapur Rd, Serene Meadows, Anandvalli, Nashik, Maharashtra - 422013');
    expect(full.match(/Nashik/g)).toHaveLength(1);
    expect(full.match(/Maharashtra/g)).toHaveLength(1);
    expect(full.match(/422013/g)).toHaveLength(1);
  });

  it('adds floor and landmark', () => {
    const full = buildFullAddress({ line1: 'Flat 4', line2: 'MG Road', floor: '4th', landmark: 'City Mall', city: 'Pune', state: 'Maharashtra', pincode: '411001' });
    expect(full).toBe('Flat 4, MG Road, Floor 4th (Near City Mall), Pune, Maharashtra - 411001');
  });

  it('is idempotent when an already-built address is re-saved from the edit form', () => {
    const first = buildFullAddress(parsePlace(nashikPlace));
    const editForm = addressToFormData({ address: first, city: 'Nashik', state: 'Maharashtra', pincode: '422013' });
    const second = buildFullAddress(editForm);
    expect(second).toBe(first);
    expect(buildFullAddress(addressToFormData({ address: second, city: 'Nashik', pincode: '422013' }))).toBe(first);
  });

  it('handles missing optional fields without stray commas or dashes', () => {
    expect(buildFullAddress({ line1: 'Shop 1', city: '', state: '', pincode: '' })).toBe('Shop 1');
    expect(buildFullAddress({ line1: 'Shop 1', pincode: '422013' })).toBe('Shop 1 - 422013');
    expect(buildFullAddress({})).toBe('');
  });
});

describe('addressToFormData / hasLocation', () => {
  it('keeps saved coordinates and treats 0,0 as unknown', () => {
    expect(addressToFormData({ address: 'x', location: { lat: 0, lng: 0 } }).location).toBeNull();
    expect(addressToFormData({ address: 'x', location: { lat: 19.9, lng: 73.7 } }).location).toEqual({ lat: 19.9, lng: 73.7 });
    expect(hasLocation({ lat: 0, lng: 0 })).toBe(false);
    expect(hasLocation(null)).toBe(false);
    expect(hasLocation({ lat: 19.9, lng: 73.7 })).toBe(true);
  });
});
