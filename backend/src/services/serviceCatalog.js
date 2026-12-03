/**
 * Service catalogue helpers for the vendor "Services" flow.
 *
 *  - A vendor can ask to provide a service from the live catalogue (a "catalogue request"),
 *    or ask for a brand-new service that is not in the catalogue yet (a "custom request").
 *  - When an admin APPROVES a custom request, it is promoted into the shared catalogue
 *    (a MasterService) so every vendor can pick it, and every vendor is notified.
 *  - Every decision (approved / denied) is sent to the vendor who asked.
 */
import mongoose from 'mongoose';
import MasterService from '../models/MasterService.js';
import Category from '../models/Category.js';
import User from '../models/User.js';
import Notification from '../models/Notification.js';
import ServiceArea from '../models/ServiceArea.js';
import { exactCaseInsensitive } from '../utils/escapeRegex.js';
import { getEventPublisher } from '../socket.js';

const clean = (v) => String(v ?? '').replace(/\s+/g, ' ').trim();

export const toCatalogUnit = (unit) => (/kg/i.test(String(unit || '')) ? 'per_kg' : 'per_item');

/** The three statuses a vendor sees on a request. */
export const requestStatus = (raw) => {
    const v = String(raw || '').toLowerCase();
    if (v === 'approved') return 'approved';
    if (v === 'rejected' || v === 'denied') return 'denied';
    return 'awaiting';
};

const emitToUser = (userId, event, payload) => {
    try { getEventPublisher().to(`user_${userId}`).emit(event, payload); } catch { /* best effort */ }
};

/** Save a notification for one vendor and nudge them live. */
export const notifyVendor = async (vendorId, { title, message, type = 'service_update', payload = {} }) => {
    try {
        await Notification.create({ recipient: vendorId, role: 'vendor', title, message: String(message).slice(0, 250), type, payload });
        emitToUser(vendorId, 'new_notification', { role: 'vendor', recipient: String(vendorId), notification: { type, title, message } });
    } catch (err) {
        console.error('Vendor notification failed:', err.message);
    }
};

/** Tell every active vendor that a new service is available to pick. Returns how many were told. */
export const notifyAllVendorsNewService = async (master, { exceptVendorId = null } = {}) => {
    const query = { role: 'Vendor', status: 'approved', isBlocked: { $ne: true } };
    if (exceptVendorId) query._id = { $ne: exceptVendorId }; // the requester already gets their own "approved" message
    const vendors = await User.find(query).select('_id').lean();
    if (!vendors.length) return 0;
    const title = 'New service available';
    const message = `"${master.itemName}" is now open to all vendors. Open My Services → Available Services to add it.`;
    const docs = vendors.map((v) => ({
        recipient: v._id, role: 'vendor', title, message, type: 'service_available',
        payload: { serviceId: String(master._id), serviceName: master.itemName },
    }));
    for (let i = 0; i < docs.length; i += 500) await Notification.insertMany(docs.slice(i, i + 500), { ordered: false });
    vendors.forEach((v) => emitToUser(v._id, 'new_notification', { role: 'vendor', recipient: String(v._id), notification: { type: 'service_available', title, message } }));
    return vendors.length;
};

/** Let the admins know a vendor asked for something. */
export const notifyAdminsServiceRequest = async ({ vendorName, serviceName, custom }) => {
    try {
        const admins = await User.find({ role: 'Admin', isBlocked: { $ne: true } }).select('_id').lean();
        if (!admins.length) return;
        const title = custom ? 'New service request' : 'Vendor wants to provide a service';
        const message = `${vendorName} ${custom ? 'asked to add the new service' : 'asked to provide'} "${serviceName}".`;
        await Notification.insertMany(admins.map((a) => ({ recipient: a._id, role: 'admin', title, message, type: 'service_update' })), { ordered: false });
        admins.forEach((a) => emitToUser(a._id, 'new_notification', { role: 'admin', recipient: String(a._id), notification: { type: 'service_update', title, message } }));
    } catch (err) {
        console.error('Admin service-request notification failed:', err.message);
    }
};

const nextSkuId = async (category, itemName) => {
    const code = (s, n) => clean(s).substring(0, n).toUpperCase().replace(/[^A-Z0-9]/g, '') || 'GEN';
    const prefix = `SPZ-${code(category.mainCategory, 3)}-${code(category.subCategory, 3)}`;
    const existing = await MasterService.find({ skuId: new RegExp(`^${prefix}-`) }).select('skuId').lean();
    let max = -1;
    existing.forEach((s) => { const n = parseInt(String(s.skuId).split('-').pop(), 10); if (!Number.isNaN(n) && n > max) max = n; });
    return `${prefix}-${code(itemName, 5)}-${String(max + 1).padStart(3, '0')}`;
};

/**
 * Make an approved custom service part of the shared catalogue (idempotent).
 * Returns { master, created }.
 */
export const promoteCustomServiceToCatalog = async (service) => {
    const itemName = clean(service.name);
    let master = await MasterService.findOne({ itemName: exactCaseInsensitive(itemName) });
    if (master) return { master, created: false };

    const mainCategory = clean(service.category) || 'General';
    const subCategory = clean(service.subCategory) || 'General';
    let category = await Category.findOne({ mainCategory: exactCaseInsensitive(mainCategory), subCategory: exactCaseInsensitive(subCategory) });
    if (!category) category = await Category.create({ mainCategory, subCategory, isActive: true });

    const price = Number(service.basePrice) || 0;
    master = await MasterService.create({
        itemName,
        categoryId: category._id,
        basePrice: price,
        discountedPrice: price,
        unit: toCatalogUnit(service.unit),
        description: service.description || '',
        isActive: true,
        skuId: await nextSkuId(category, itemName),
        excelCategoryId: category.excelCategoryId,
        curr_ind: 'y',
    });

    // Create the per-area pricing rows. This can fail when invoice settings are incomplete; the
    // catalogue entry itself must not be lost because of that.
    try {
        const { masterPricingService } = await import('./masterPricingService.js');
        const areas = await ServiceArea.find();
        for (const area of areas) await masterPricingService.syncAreaWithServices(area._id);
    } catch (err) {
        console.error('Area sync after promoting a service failed:', err.message);
    }
    return { master, created: true };
};

const entryFor = (vendor, id) => (vendor.shopDetails?.services || []).find((s) => String(s.id) === String(id) || String(s._id) === String(id));

/**
 * Apply an admin's decision to a vendor-created (custom) service.
 * `service` is a mongoose Service document owned by a vendor (isMaster false).
 */
export const decideCustomService = async (service, { approved, message = '' }) => {
    const text = clean(message);
    const vendor = service.vendorId ? await User.findById(service.vendorId) : null;
    let result = { master: null, createdCatalogEntry: false, notifiedVendors: 0 };

    service.approvalStatus = approved ? 'Approved' : 'Rejected';
    service.status = approved ? 'Active' : 'Suspended';
    service.adminMessage = text;

    if (approved) {
        const { master, created } = await promoteCustomServiceToCatalog(service);
        service.promotedToMasterId = master._id;
        result.master = master;
        result.createdCatalogEntry = created;

        // The requester gets the catalogue entry as their own approved service (switched off until they
        // turn it on), instead of seeing the same service offered to them a second time.
        // Promoting the service may already have added an "offered" entry to every vendor in the area, this
        // one included, so work on a fresh copy; saving the copy loaded before would fail with a VersionError.
        const requester = vendor ? await User.findById(vendor._id) : null;
        if (requester) {
            const services = requester.shopDetails?.services || [];
            const oldIdx = services.findIndex((s) => String(s.id) === String(service._id));
            const entry = {
                id: String(master._id), name: master.itemName, adminRate: master.basePrice, vendorRate: Number(service.basePrice) || master.discountedPrice,
                status: 'approved', active: false, icon: master.icon, normalTime: '', expressTime: '', adminMessage: text, requestedAt: service.createdAt,
            };
            const existingMasterIdx = services.findIndex((s) => String(s.id) === String(master._id));
            if (existingMasterIdx !== -1) services[existingMasterIdx] = { ...(services[existingMasterIdx].toObject?.() || services[existingMasterIdx]), status: 'approved', adminMessage: text };
            else if (oldIdx !== -1) services.splice(oldIdx, 1, entry);
            else services.push(entry);
            if (existingMasterIdx !== -1 && oldIdx !== -1) services.splice(oldIdx, 1);
            requester.shopDetails.services = services;
            requester.markModified('shopDetails.services');
            await requester.save();
        }
    } else if (vendor) {
        const e = entryFor(vendor, service._id);
        if (e) { e.status = 'rejected'; e.rejectionReason = text; e.adminMessage = text; e.active = false; vendor.markModified('shopDetails.services'); await vendor.save(); }
    }
    await service.save();

    if (vendor) {
        await notifyVendor(vendor._id, approved
            ? { title: 'Service approved', message: `Your service "${service.name}" was approved${text ? `: ${text}` : '.'}`, payload: { serviceId: String(service._id), status: 'approved' } }
            : { title: 'Service request denied', message: `Your service "${service.name}" was denied${text ? `: ${text}` : '.'}`, payload: { serviceId: String(service._id), status: 'denied' } });
    }
    // Only the first approval announces the new service to everyone.
    if (approved && result.createdCatalogEntry) result.notifiedVendors = await notifyAllVendorsNewService(result.master, { exceptVendorId: service.vendorId });
    return result;
};

/** Admin decision on a catalogue request sitting in a vendor's shopDetails.services. */
export const decideCatalogRequest = async (vendor, serviceId, { approved, message = '' }) => {
    const e = entryFor(vendor, serviceId);
    if (!e) return null;
    const text = clean(message);
    e.status = approved ? 'approved' : 'rejected';
    e.rejectionReason = approved ? '' : (text || 'Criteria not met');
    e.adminMessage = text;
    if (!approved) e.active = false;
    vendor.markModified('shopDetails.services');
    await vendor.save();
    await notifyVendor(vendor._id, approved
        ? { title: 'Service approved', message: `You can now provide "${e.name}"${text ? `: ${text}` : '.'}`, payload: { serviceId: String(serviceId), status: 'approved' } }
        : { title: 'Service request denied', message: `Your request to provide "${e.name}" was denied: ${e.rejectionReason}`, payload: { serviceId: String(serviceId), status: 'denied' } });
    return e;
};

export const isValidId = (v) => mongoose.Types.ObjectId.isValid(String(v || ''));

/**
 * Catalogue requests ("Provide this service") that are still waiting for an admin.
 *
 * These live inside the vendor's own `shopDetails.services` (status 'pending'), NOT in the Service
 * collection, so the admin queue has to read them from the vendors. Each row has the same shape as a
 * pending custom Service so one admin table can show both:
 *   _id            `${vendorId}:${serviceId}`  (unique, and never clashes with a Service _id)
 *   kind           'catalog'
 *   vendorId       { _id, displayName, phone, shopDetails: { name } }
 *   serviceId      the MasterService id; this is what the approve / deny endpoint takes
 *
 * `filterVendors(vendors)` narrows the vendors to the ones the signed-in admin may see (service-area scoping).
 */
export const listPendingCatalogRequests = async ({ filterVendors = async (v) => v } = {}) => {
    const vendors = await User.find({ role: 'Vendor', 'shopDetails.services': { $elemMatch: { status: 'pending' } } })
        .select('displayName phone role location shopDetails.name shopDetails.location shopDetails.services').lean();
    const visible = await filterVendors(vendors);
    const pending = [];
    for (const v of visible) {
        for (const s of v.shopDetails?.services || []) if (s.status === 'pending' && isValidId(s.id)) pending.push({ v, s });
    }
    if (!pending.length) return [];

    const masters = await MasterService.find({ _id: { $in: [...new Set(pending.map(({ s }) => String(s.id)))] } })
        .populate('categoryId', 'mainCategory subCategory').lean();
    const byId = new Map(masters.map((m) => [String(m._id), m]));

    return pending.map(({ v, s }) => {
        const m = byId.get(String(s.id));
        return {
            _id: `${v._id}:${s.id}`, kind: 'catalog', serviceId: String(s.id),
            vendorId: { _id: v._id, displayName: v.displayName, phone: v.phone, shopDetails: { name: v.shopDetails?.name } },
            name: s.name || m?.itemName || 'Service', category: m?.categoryId?.mainCategory || 'General', subCategory: m?.categoryId?.subCategory || '',
            basePrice: s.adminRate ?? m?.basePrice ?? 0, unit: m?.unit === 'per_kg' ? 'kg' : 'item', description: m?.description || '',
            approvalStatus: 'Pending', createdAt: s.requestedAt || null,
        };
    });
};
