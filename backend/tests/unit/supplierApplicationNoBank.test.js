import test from 'node:test';
import assert from 'node:assert/strict';
import mongoose from 'mongoose';
import SupplierApplication from '../../src/models/SupplierApplication.js';

// 13(c): the supplier registration no longer collects bank details or a cancelled cheque.
test('an application without bank details or cancelled cheque is valid', () => {
    const app = new SupplierApplication({ user: new mongoose.Types.ObjectId(), priceListDoc: 'https://x/catalog.pdf' });
    const errors = app.validateSync()?.errors || {};
    for (const field of ['bankName', 'accountNumber', 'ifscCode', 'cancelledChequeDoc']) {
        assert.equal(errors[field], undefined, `${field} must not be required`);
    }
    assert.equal(app.accountNumber, '');
});
test('the product catalog is still required', () => {
    const app = new SupplierApplication({ user: new mongoose.Types.ObjectId() });
    assert.ok(app.validateSync().errors.priceListDoc);
});
