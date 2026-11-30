import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Routes, Route } from 'react-router-dom';
import AdminSupplierRequestDetailPage from './AdminSupplierRequestDetailPage';

// 13(c): suppliers no longer give bank details, so the verification page must not show them.
describe('Supplier verification page', () => {
  beforeEach(() => {
    localStorage.setItem('adminToken', 't');
    global.fetch = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({
        _id: 's1', registeredBusinessName: 'Kirana Co', status: 'Pending', onboardingStage: 'Initial_Approval_Pending',
        gstDoc: 'https://x/gst.pdf', priceListDoc: 'https://x/list.pdf', cancelledChequeDoc: 'https://x/cheque.png',
        accountNumber: '1234567890', ifscCode: 'SBIN0001234', bankName: 'Megha',
      }),
    });
  });

  it('shows the documents but no bank, IFSC or cheque details', async () => {
    render(<MemoryRouter initialEntries={['/admin/supplier-requests/s1']}><Routes><Route path="/admin/supplier-requests/:id" element={<AdminSupplierRequestDetailPage />} /></Routes></MemoryRouter>);
    await waitFor(() => expect(screen.getByText('GST Form')).toBeTruthy());
    expect(screen.getByText('Price List (PDF)')).toBeTruthy();
    for (const text of [/settlement account/i, /ifsc/i, /bank name/i, /cancelled cheque/i, /1234567890/]) expect(screen.queryByText(text)).toBeNull();
  });
});
