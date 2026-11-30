import RecurringSupplyPlan from '../models/RecurringSupplyPlan.js';
import B2BOrder from '../models/B2BOrder.js';

export const FREQUENCIES = ['Weekly', 'Fortnightly', 'Monthly'];
export const MAX_ACTIVE_PLANS_PER_VENDOR = 20;

const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * The date one cycle after `from`. Monthly keeps the day of the month where it can, and falls back to the
 * month's last day when it can't (31 Jan -> 28/29 Feb), so a plan never skips a month.
 */
export const nextRunDate = (from, frequency) => {
    const start = new Date(from);
    if (frequency === 'Weekly') return new Date(start.getTime() + 7 * DAY_MS);
    if (frequency === 'Fortnightly') return new Date(start.getTime() + 14 * DAY_MS);
    if (frequency === 'Monthly') {
        const next = new Date(start);
        const day = start.getDate();
        next.setDate(1);
        next.setMonth(next.getMonth() + 1);
        const lastDay = new Date(next.getFullYear(), next.getMonth() + 1, 0).getDate();
        next.setDate(Math.min(day, lastDay));
        return next;
    }
    throw new Error(`Unknown frequency: ${frequency}`);
};

export const validateRecurringInput = (input) => {
    const frequency = String(input?.frequency ?? '').trim();
    const match = FREQUENCIES.find((f) => f.toLowerCase() === frequency.toLowerCase());
    if (!match) return { ok: false, message: `Repeat must be one of: ${FREQUENCIES.join(', ')}.` };
    return { ok: true, frequency: match };
};

/**
 * Save a repeat plan for the orders that were just placed. The first order stays a normal order that the vendor
 * already paid for; the plan places the following ones.
 */
export const createPlanFromOrders = async ({ vendorId, frequency, orders, location = {}, now = new Date() }) => {
    const merged = new Map();
    for (const order of orders) {
        for (const item of order.items || []) {
            if (!item.materialId) continue;
            const key = String(item.materialId);
            const existing = merged.get(key);
            if (existing) existing.quantity += Number(item.quantity) || 0;
            else merged.set(key, { materialId: item.materialId, name: item.name, quantity: Number(item.quantity) || 0 });
        }
    }
    const items = [...merged.values()].filter((i) => i.quantity > 0);
    if (!items.length) throw new Error('There is nothing to repeat in this order.');

    const active = await RecurringSupplyPlan.countDocuments({ vendor: vendorId, status: { $ne: 'Cancelled' } });
    if (active >= MAX_ACTIVE_PLANS_PER_VENDOR) {
        throw new Error(`You can keep up to ${MAX_ACTIVE_PLANS_PER_VENDOR} repeat orders. Cancel one first.`);
    }

    const plan = await RecurringSupplyPlan.create({
        vendor: vendorId,
        items,
        frequency,
        nextRunAt: nextRunDate(now, frequency),
        shippingAddress: location.shippingAddress || '',
        pincode: location.pincode || '',
        city: location.city || '',
        state: location.state || ''
    });
    await B2BOrder.updateMany({ _id: { $in: orders.map((o) => o._id) } }, { $set: { recurringPlan: plan._id } });
    return plan;
};
