import RecurringSupplyPlan from '../models/RecurringSupplyPlan.js';
import VendorMasterSupply from '../models/VendorMasterSupply.js';
import Notification from '../models/Notification.js';
import { placeOrdersForVendor } from '../controllers/b2bOrderController.js';
import { nextRunDate } from '../utils/recurringSupplyPlan.js';

export const RETRY_AFTER_MS = 60 * 60 * 1000; // a failed attempt is retried an hour later
export const MAX_FAILED_ATTEMPTS = 3; // then the plan pauses and the vendor is told

const notifyVendor = async (vendorId, { title, message, payload = {} }) => {
    try {
        await Notification.create({ recipient: vendorId, role: 'vendor', title, message, type: 'b2b_order_update', payload });
        try {
            const { getEventPublisher } = await import('../socket.js');
            getEventPublisher().to(`user_${vendorId}`).emit('new_notification', { role: 'vendor', recipient: String(vendorId), notification: { type: 'b2b_order_update', title, message } });
        } catch { /* live push is best effort */ }
    } catch (err) {
        console.error('Recurring order notification failed:', err.message);
    }
};

/** The next run strictly after `now`, keeping the plan's own rhythm (and not replaying cycles missed while the server was down). */
const advance = (scheduled, frequency, now) => {
    let next = nextRunDate(scheduled, frequency);
    while (next <= now) next = nextRunDate(next, frequency);
    return next;
};

/** Split a plan's items into those that can still be ordered and the names of those that can't. */
const orderableItems = async (plan) => {
    const supplies = await VendorMasterSupply.find({ _id: { $in: plan.items.map((i) => i.materialId) } }).select('materialName isActive approvalStatus supplierId').lean();
    const byId = new Map(supplies.map((s) => [String(s._id), s]));
    const items = [];
    const skipped = [];
    for (const item of plan.items) {
        const supply = byId.get(String(item.materialId));
        const orderable = supply && String(supply.isActive).toLowerCase() === 'y' && supply.approvalStatus === 'Approved' && supply.supplierId && supply.supplierId !== '-';
        if (orderable) items.push({ materialId: String(item.materialId), name: supply.materialName, quantity: item.quantity });
        else skipped.push(item.name || supply?.materialName || 'An item');
    }
    return { items, skipped };
};

const recordFailure = async (plan, reason, now) => {
    const failedAttempts = (plan.failedAttempts || 0) + 1;
    const pause = failedAttempts >= MAX_FAILED_ATTEMPTS;
    await RecurringSupplyPlan.updateOne({ _id: plan._id }, {
        $set: {
            lastError: reason,
            failedAttempts,
            nextRunAt: new Date(now.getTime() + RETRY_AFTER_MS),
            ...(pause ? { status: 'Paused' } : {})
        }
    });
    // Tell the vendor on the first failure and when the plan pauses, not on every hourly retry.
    if (failedAttempts === 1 || pause) {
        await notifyVendor(plan.vendor, {
            title: pause ? 'Repeat order paused' : 'Repeat order could not be placed',
            message: pause
                ? `Your ${plan.frequency.toLowerCase()} repeat order was paused after ${failedAttempts} failed attempts: ${reason} You can resume it from Recurring Orders.`
                : `Your ${plan.frequency.toLowerCase()} repeat order could not be placed: ${reason} We will try again shortly.`,
            payload: { planId: String(plan._id), kind: 'recurring_failed' }
        });
    }
};

/**
 * Place the next order of one plan. The plan is claimed first (its next run is moved an hour ahead), so two
 * servers can never place the same cycle twice.
 */
const runPlan = async (planId, now) => {
    const claimed = await RecurringSupplyPlan.findOneAndUpdate(
        { _id: planId, status: 'Active', nextRunAt: { $lte: now } },
        { $set: { nextRunAt: new Date(now.getTime() + RETRY_AFTER_MS) } },
        { new: false }
    );
    if (!claimed) return null; // paused, cancelled or already taken
    const scheduledFor = claimed.nextRunAt;

    try {
        const { items, skipped } = await orderableItems(claimed);
        if (!items.length) {
            await recordFailure(claimed, 'None of the items in this order are available from the supplier right now.', now);
            return { planId, ok: false };
        }

        const result = await placeOrdersForVendor({
            vendorId: claimed.vendor,
            items,
            body: { pincode: claimed.pincode, city: claimed.city, state: claimed.state },
            shippingAddress: claimed.shippingAddress,
            recurringPlanId: claimed._id
        });
        if (!result.ok) {
            await recordFailure(claimed, result.message, now);
            return { planId, ok: false };
        }

        const feeDue = result.totalPlatformFee > 0;
        await RecurringSupplyPlan.updateOne({ _id: claimed._id }, {
            $set: {
                nextRunAt: advance(scheduledFor, claimed.frequency, now),
                lastRunAt: now,
                lastOrderIds: result.orders.map((o) => o._id),
                lastError: '',
                failedAttempts: 0
            },
            $inc: { runCount: 1 }
        });

        const ids = result.orders.map((o) => o.b2bOrderId).filter(Boolean).join(', ');
        const skippedNote = skipped.length ? ` Not available this time and left out: ${skipped.join(', ')}.` : '';
        await notifyVendor(claimed.vendor, {
            title: feeDue ? 'Repeat order ready: pay the platform fee' : 'Repeat order placed',
            message: feeDue
                ? `Your ${claimed.frequency.toLowerCase()} repeat order (${ids}) is ready. Pay the ₹${result.totalPlatformFee} platform fee to confirm it with the supplier.${skippedNote}`
                : `Your ${claimed.frequency.toLowerCase()} repeat order (${ids}) has been placed with the supplier.${skippedNote}`,
            payload: { planId: String(claimed._id), kind: 'recurring_placed', orderIds: result.orders.map((o) => String(o._id)), platformFee: result.totalPlatformFee }
        });
        return { planId, ok: true, orders: result.orders, feeDue };
    } catch (err) {
        console.error('❌ [RECURRING] Plan run failed:', err);
        await recordFailure(claimed, 'Something went wrong while placing the order.', now);
        return { planId, ok: false };
    }
};

/** Place every repeat order that is due. Called hourly by the job; tests call it directly with a chosen `now`. */
export const runRecurringSupplyPass = async ({ now = new Date(), limit = 200 } = {}) => {
    const due = await RecurringSupplyPlan.find({ status: 'Active', nextRunAt: { $lte: now } }).sort({ nextRunAt: 1 }).limit(limit).select('_id').lean();
    const summary = { due: due.length, placed: 0, failed: 0 };
    for (const { _id } of due) {
        const outcome = await runPlan(_id, now);
        if (!outcome) continue;
        if (outcome.ok) summary.placed += 1; else summary.failed += 1;
    }
    return summary;
};
