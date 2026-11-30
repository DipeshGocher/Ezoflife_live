import mongoose from 'mongoose';
import RecurringSupplyPlan from '../models/RecurringSupplyPlan.js';
import B2BOrder from '../models/B2BOrder.js';
import { FREQUENCIES, nextRunDate, validateRecurringInput } from '../utils/recurringSupplyPlan.js';
import { sendError } from '../utils/errorResponse.js';

const vendorOnly = (req, res) => {
    const user = req.user || req.admin;
    if (user?.role !== 'Vendor') {
        res.status(403).json({ message: 'Repeat supply orders belong to vendors.' });
        return null;
    }
    return user;
};

/** The first run strictly after `now`, counting forward from `from` in steps of the plan's frequency. */
const nextAfterNow = (from, frequency, now) => {
    let next = nextRunDate(from, frequency);
    while (next <= now) next = nextRunDate(next, frequency);
    return next;
};

const present = (plan, orders = []) => ({
    _id: plan._id,
    items: plan.items.map((i) => ({ materialId: i.materialId, name: i.name, quantity: i.quantity })),
    frequency: plan.frequency,
    status: plan.status,
    nextRunAt: plan.nextRunAt,
    lastRunAt: plan.lastRunAt,
    runCount: plan.runCount,
    lastError: plan.lastError || '',
    shippingAddress: plan.shippingAddress,
    createdAt: plan.createdAt,
    lastOrders: orders.map((o) => ({ _id: o._id, b2bOrderId: o.b2bOrderId, status: o.status, platformFee: o.platformFee, platformFeeStatus: o.platformFeeStatus }))
});

/** GET /api/recurring-supply: the vendor's repeat orders, newest first. Cancelled ones are left out. */
export const listMyPlans = async (req, res) => {
    try {
        const user = vendorOnly(req, res);
        if (!user) return;
        const plans = await RecurringSupplyPlan.find({ vendor: user.id, status: { $ne: 'Cancelled' } }).sort({ createdAt: -1 }).lean();
        const orderIds = plans.flatMap((p) => p.lastOrderIds || []);
        const orders = orderIds.length ? await B2BOrder.find({ _id: { $in: orderIds } }).select('b2bOrderId status platformFee platformFeeStatus').lean() : [];
        const byId = new Map(orders.map((o) => [String(o._id), o]));
        res.json({
            frequencies: FREQUENCIES,
            plans: plans.map((p) => present(p, (p.lastOrderIds || []).map((id) => byId.get(String(id))).filter(Boolean)))
        });
    } catch (err) {
        sendError(res, err, 'Could not load your repeat orders');
    }
};

/**
 * PATCH /api/recurring-supply/:id   { status?: 'Active' | 'Paused', frequency? }
 * Pause, resume, or change how often the order repeats. Cancelling is DELETE.
 */
export const updatePlan = async (req, res) => {
    try {
        const user = vendorOnly(req, res);
        if (!user) return;
        if (!mongoose.isValidObjectId(req.params.id)) return res.status(400).json({ message: 'Invalid repeat order id' });
        const plan = await RecurringSupplyPlan.findOne({ _id: req.params.id, vendor: user.id });
        if (!plan || plan.status === 'Cancelled') return res.status(404).json({ message: 'Repeat order not found' });

        const now = new Date();
        const { status, frequency } = req.body || {};
        if (status === undefined && frequency === undefined) return res.status(400).json({ message: 'Nothing to change.' });

        if (status !== undefined) {
            if (!['Active', 'Paused'].includes(status)) return res.status(400).json({ message: 'Status must be Active or Paused. Use delete to cancel.' });
            if (status === 'Active' && plan.status !== 'Active') {
                // Resuming never places a catch-up order: the next one is the next regular date.
                if (plan.nextRunAt <= now) plan.nextRunAt = nextAfterNow(plan.nextRunAt, plan.frequency, now);
                plan.failedAttempts = 0;
                plan.lastError = '';
            }
            plan.status = status;
        }

        if (frequency !== undefined) {
            const checked = validateRecurringInput({ frequency });
            if (!checked.ok) return res.status(400).json({ message: checked.message });
            if (checked.frequency !== plan.frequency) {
                plan.frequency = checked.frequency;
                plan.nextRunAt = nextAfterNow(plan.lastRunAt || plan.createdAt, checked.frequency, now);
            }
        }

        await plan.save();
        res.json({ message: 'Repeat order updated.', plan: present(plan) });
    } catch (err) {
        sendError(res, err, 'Could not update the repeat order');
    }
};

/** DELETE /api/recurring-supply/:id: stop repeating. Orders already placed are untouched. */
export const cancelPlan = async (req, res) => {
    try {
        const user = vendorOnly(req, res);
        if (!user) return;
        if (!mongoose.isValidObjectId(req.params.id)) return res.status(400).json({ message: 'Invalid repeat order id' });
        const plan = await RecurringSupplyPlan.findOneAndUpdate(
            { _id: req.params.id, vendor: user.id, status: { $ne: 'Cancelled' } },
            { $set: { status: 'Cancelled', cancelledAt: new Date() } },
            { new: true }
        );
        if (!plan) return res.status(404).json({ message: 'Repeat order not found' });
        res.json({ message: 'Repeat order cancelled. Orders already placed are not affected.' });
    } catch (err) {
        sendError(res, err, 'Could not cancel the repeat order');
    }
};
