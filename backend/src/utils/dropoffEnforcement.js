import mongoose from 'mongoose';
import MasterService from '../models/MasterService.js';
import Service from '../models/Service.js';
import SystemConfig from '../models/SystemConfig.js';
import {
    EXPRESS_RULES_CONFIG_KEY, isIsoDate, isDropoffAllowed, planDropoff, rulesFromConfig,
    formatClock12, normalizeNormalDays
} from '../../../shared/dropoffRules.mjs';

/** What the drop-off rules need to know about each service in an order: its name and where it is filed. */
const loadServices = async (items) => {
    const ids = [...new Set((items || []).map((i) => String(i?.serviceId || '')).filter((id) => mongoose.isValidObjectId(id)))];
    if (!ids.length) return [];
    const [masters, customs] = await Promise.all([
        MasterService.find({ _id: { $in: ids } }).select('itemName categoryId completionTime').populate('categoryId', 'mainCategory subCategory').lean(),
        Service.find({ _id: { $in: ids } }).select('name category subCategory serviceType completionTime').lean()
    ]);
    return [
        ...masters.map((s) => ({ name: s.itemName, category: s.categoryId?.mainCategory, subCategory: s.categoryId?.subCategory, completionTime: s.completionTime })),
        ...customs.map((s) => ({ name: s.name, category: typeof s.category === 'string' ? s.category : s.category?.mainCategory, subCategory: typeof s.subCategory === 'string' ? s.subCategory : s.subCategory?.name, serviceType: s.serviceType, completionTime: s.completionTime }))
    ];
};

/**
 * Hold an order to the drop-off rules the admin has set: how soon after pickup normal delivery may drop off,
 * and the express rules per service type.
 *
 * Needs a machine-readable date on both slots (`pickupSlot.isoDate`, `deliverySlot.isoDate`, "YYYY-MM-DD"),
 * which the customer app sends. Orders that carry none (older app versions, staff-created orders) are not
 * checked, because their display dates ("TOMORROW, Dec 2") cannot be read reliably.
 *
 * Resolves to { ok: true } or { ok: false, status, code, message, earliest? }.
 */
export const checkDropoffRules = async ({ items, deliveryMode, pickupSlot, deliverySlot }) => {
    const pickupDate = pickupSlot?.isoDate;
    const dropDate = deliverySlot?.isoDate;
    if (!isIsoDate(pickupDate) || !isIsoDate(dropDate)) return { ok: true };

    const [services, configs] = await Promise.all([
        loadServices(items),
        SystemConfig.find({ key: { $in: ['normal_min_dropoff_days', EXPRESS_RULES_CONFIG_KEY] } }).lean()
    ]);
    const config = (key) => configs.find((c) => c.key === key)?.value;
    const mode = deliveryMode === 'Express' ? 'Express' : 'Normal';

    const plan = planDropoff({
        mode,
        pickupDate,
        pickupTime: pickupSlot?.time,
        services,
        normalDays: normalizeNormalDays(config('normal_min_dropoff_days')),
        rules: rulesFromConfig(config(EXPRESS_RULES_CONFIG_KEY))
    });
    if (!plan.ok) return { ok: true }; // the pickup slot cannot be read, so there is nothing to compare with

    if (plan.blocked.length) {
        return {
            ok: false, status: 400, code: 'EXPRESS_NOT_AVAILABLE',
            message: `Express delivery is not available for: ${[...new Set(plan.blocked)].join(', ')}. Choose Normal delivery or remove it from your order.`
        };
    }
    if (!isDropoffAllowed(plan.earliest, dropDate, deliverySlot?.time)) {
        return {
            ok: false, status: 400, code: 'DROPOFF_TOO_EARLY', earliest: plan.earliest,
            message: `The earliest drop-off for this order is ${plan.earliest.date} from ${formatClock12(plan.earliest.minutes)}. Please choose a later drop-off slot.`
        };
    }
    return { ok: true };
};
