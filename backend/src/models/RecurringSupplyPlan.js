import mongoose from 'mongoose';

/**
 * A vendor's standing supply order ("repeat this order every week/month").
 *
 * Only what to buy is stored (material + quantity); prices, delivery charges and the platform fee are worked
 * out again each time the order is placed, so a repeat always reflects the supplier's current rates.
 */
const recurringSupplyPlanSchema = new mongoose.Schema({
    vendor: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    items: [{
        materialId: { type: mongoose.Schema.Types.ObjectId, ref: 'VendorMasterSupply', required: true },
        name: { type: String, default: '' },
        quantity: { type: Number, required: true, min: 1 }
    }],
    frequency: { type: String, enum: ['Weekly', 'Fortnightly', 'Monthly'], required: true },
    status: { type: String, enum: ['Active', 'Paused', 'Cancelled'], default: 'Active', index: true },
    // When the next order is placed automatically.
    nextRunAt: { type: Date, required: true, index: true },
    lastRunAt: { type: Date, default: null },
    lastOrderIds: [{ type: mongoose.Schema.Types.ObjectId, ref: 'B2BOrder' }],
    runCount: { type: Number, default: 0 },
    // Why the last attempt failed (e.g. an item was withdrawn); cleared by the next success.
    lastError: { type: String, default: '' },
    // Consecutive failed attempts; the plan pauses itself after a few so it never retries forever.
    failedAttempts: { type: Number, default: 0 },
    // Delivery details copied from the order that started the plan.
    shippingAddress: { type: String, default: '' },
    pincode: { type: String, default: '' },
    city: { type: String, default: '' },
    state: { type: String, default: '' },
    cancelledAt: { type: Date, default: null }
}, { timestamps: true });

recurringSupplyPlanSchema.index({ status: 1, nextRunAt: 1 });

export default mongoose.model('RecurringSupplyPlan', recurringSupplyPlanSchema);
