/** Client request: the Support Tickets menu shows a number on each tab (Customer / Vendor / Supplier issues). */
import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor, fireEvent, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';

const { api } = vi.hoisted(() => ({ api: { getSidebarCounts: vi.fn() } }));
vi.mock('../../../../lib/api', async () => {
  const real = await vi.importActual('../../../../lib/api');
  return { ...real, adminApi: { ...real.adminApi, getSidebarCounts: (...a) => api.getSidebarCounts(...a) } };
});

import Sidebar from './Sidebar';

const renderSidebar = () => render(
  <MemoryRouter initialEntries={['/admin/dashboard']}>
    <Sidebar isCollapsed={false} setIsCollapsed={() => {}} isMobileOpen={false} setIsMobileOpen={() => {}} />
  </MemoryRouter>,
);
const subItem = (name) => screen.getByText(name).closest('button');

beforeEach(() => {
  vi.clearAllMocks();
  localStorage.setItem('adminData', JSON.stringify({ email: 'admin@ezoflife.com' }));
});

describe('admin sidebar: Support Tickets tabs carry their own numbers', () => {
  const open = async () => {
    renderSidebar();
    await waitFor(() => expect(api.getSidebarCounts).toHaveBeenCalled());
    fireEvent.click(await screen.findByText('Support Tickets'));
    await screen.findByText('Customer Issues');
  };

  it('shows 1 on Customer Issues and 1 on Vendor Issues, nothing on the tabs with no waiting request', async () => {
    api.getSidebarCounts.mockResolvedValue({ supportTickets: 2, supportCustomerTickets: 1, supportVendorTickets: 1, supportSupplierTickets: 0, disputes: 0 });
    await open();
    await waitFor(() => expect(within(subItem('Customer Issues')).getByText('1')).toBeTruthy());
    expect(within(subItem('Vendor Issues')).getByText('1')).toBeTruthy();
    expect(within(subItem('Supplier Issue')).queryByText(/\d/)).toBeNull();
    expect(within(subItem('Missing Item Dispute')).queryByText(/\d/)).toBeNull();
  });

  it('shows each number on its own tab, and the dispute tab keeps its own count', async () => {
    api.getSidebarCounts.mockResolvedValue({ supportTickets: 9, supportCustomerTickets: 5, supportVendorTickets: 3, supportSupplierTickets: 1, disputes: 4 });
    await open();
    await waitFor(() => expect(within(subItem('Customer Issues')).getByText('5')).toBeTruthy());
    expect(within(subItem('Vendor Issues')).getByText('3')).toBeTruthy();
    expect(within(subItem('Supplier Issue')).getByText('1')).toBeTruthy();
    expect(within(subItem('Missing Item Dispute')).getByText('4')).toBeTruthy();
  });
});
