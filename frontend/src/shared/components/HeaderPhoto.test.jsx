import React from 'react';
import { describe, it, expect, vi } from 'vitest';
import { render } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';

vi.mock('../../lib/api', () => ({ BASE_URL: 'http://api.test', authApi: {}, notificationApi: {}, orderApi: {}, geofenceApi: {} }));
vi.mock('../stores/notificationStore', () => ({ default: () => ({ notifications: [], fetchNotifications: vi.fn(), markAsRead: vi.fn() }) }));

import VendorHeader from '../../modules/vendor/components/VendorHeader';

// The uploaded profile photo is stored as `image`: the header must show it (it used to look at a field that never exists).
describe('header profile photo', () => {
  it('the vendor header shows the uploaded photo', () => {
    localStorage.setItem('vendorData', JSON.stringify({ _id: 'v1', displayName: 'V', image: 'https://cdn.test/me.jpg' }));
    localStorage.setItem('user', JSON.stringify({ _id: 'v1', displayName: 'V', image: 'https://cdn.test/me.jpg' }));
    const { container } = render(<MemoryRouter><VendorHeader title="Test" /></MemoryRouter>);
    expect(container.querySelector('img[src="https://cdn.test/me.jpg"]')).toBeTruthy();
  });
});
