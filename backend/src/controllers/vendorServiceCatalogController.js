import User from '../models/User.js';
import Service from '../models/Service.js';
import MasterService from '../models/MasterService.js';
import { requestStatus, isValidId, notifyAdminsServiceRequest } from '../services/serviceCatalog.js';

const vendorName = (u) => u.shopDetails?.name || u.displayName || u.phone || 'A vendor';
const requireVendor = (req, res) => {
    if (req.user?.role !== 'Vendor') { res.status(403).json({ message: 'Only vendors can use the service catalogue.' }); return false; }
    return true;
};
const entryOf = (vendor, id) => (vendor.shopDetails?.services || []).find((s) => String(s.id) === String(id));

/**
 * GET /api/services/vendor/available
 * The full list of ACTIVE catalogue services this vendor has not added yet (including ones the admin
 * offered, and ones they were denied before and may ask for again).
 */
export const getAvailableServices = async (req, res) => {
    try {
        if (!requireVendor(req, res)) return;
        const vendor = await User.findById(req.user.id).select('shopDetails.services').lean();
        if (!vendor) return res.status(404).json({ message: 'Vendor not found' });
        const entries = new Map((vendor.shopDetails?.services || []).map((s) => [String(s.id), s]));

        const masters = await MasterService.find({ isActive: true, curr_ind: 'y' }).populate('categoryId', 'mainCategory subCategory').sort({ itemName: 1 }).lean();
        const available = masters.filter((m) => {
            const e = entries.get(String(m._id));
            return !e || ['offered', 'rejected'].includes(e.status);
        }).map((m) => {
            const e = entries.get(String(m._id));
            return {
                id: String(m._id), name: m.itemName, category: m.categoryId?.mainCategory || 'General', subCategory: m.categoryId?.subCategory || 'General',
                basePrice: m.basePrice, discountedPrice: m.discountedPrice, unit: m.unit, icon: m.icon,
                offeredByAdmin: e?.status === 'offered', previouslyDenied: e?.status === 'rejected', deniedReason: e?.status === 'rejected' ? (e.adminMessage || e.rejectionReason || '') : '',
            };
        });
        res.json(available);
    } catch (err) {
        console.error('Available services error:', err);
        res.status(500).json({ message: 'Could not load the available services' });
    }
};

/**
 * POST /api/services/vendor/request   { serviceId }
 * "Provide this service": creates a request that waits for the admin.
 */
export const requestCatalogService = async (req, res) => {
    try {
        if (!requireVendor(req, res)) return;
        const { serviceId } = req.body || {};
        if (!isValidId(serviceId)) return res.status(400).json({ message: 'A valid serviceId is required' });

        const master = await MasterService.findById(serviceId);
        if (!master || !master.isActive || master.curr_ind === 'n') return res.status(404).json({ message: 'This service is not available' });

        const vendor = await User.findById(req.user.id);
        if (!vendor) return res.status(404).json({ message: 'Vendor not found' });
        if (vendor.isBlocked) return res.status(403).json({ message: 'Your account is blocked' });

        const services = vendor.shopDetails?.services || [];
        const existing = services.find((s) => String(s.id) === String(serviceId));
        if (existing && existing.status === 'approved') return res.status(409).json({ message: 'You already provide this service' });
        if (existing && existing.status === 'pending') return res.status(409).json({ message: 'You already asked for this service. It is awaiting the admin.' });

        const entry = {
            id: String(master._id), name: master.itemName, adminRate: master.basePrice, vendorRate: master.discountedPrice,
            status: 'pending', active: false, icon: master.icon, normalTime: '', expressTime: '', adminMessage: '', rejectionReason: '', requestedAt: new Date(),
        };
        if (existing) Object.assign(existing, entry); else services.push(entry);
        vendor.shopDetails.services = services;
        vendor.markModified('shopDetails.services');
        await vendor.save();

        await notifyAdminsServiceRequest({ vendorName: vendorName(vendor), serviceName: master.itemName, custom: false });
        res.status(201).json({ message: 'Request sent. It is awaiting the admin.', request: { serviceId: String(master._id), name: master.itemName, status: 'awaiting' } });
    } catch (err) {
        console.error('Catalogue request error:', err);
        res.status(500).json({ message: 'Could not send the request' });
    }
};

/**
 * GET /api/services/vendor/requests
 * Everything this vendor asked for, each with one of: awaiting | approved | denied.
 */
export const getMyServiceRequests = async (req, res) => {
    try {
        if (!requireVendor(req, res)) return;
        const vendor = await User.findById(req.user.id).select('shopDetails.services').lean();
        if (!vendor) return res.status(404).json({ message: 'Vendor not found' });

        const custom = await Service.find({ vendorId: req.user.id, isMaster: false }).sort({ createdAt: -1 }).lean();
        const customIds = new Set(custom.map((c) => String(c._id)));
        const promotedIds = new Set(custom.map((c) => c.promotedToMasterId).filter(Boolean).map(String));

        const rows = custom.map((c) => ({
            requestId: String(c._id), kind: 'custom', serviceId: String(c._id), name: c.name, category: c.category, subCategory: c.subCategory || '',
            price: c.basePrice, unit: c.unit, status: requestStatus(c.approvalStatus), adminMessage: c.adminMessage || '', requestedAt: c.createdAt, decidedAt: c.approvalStatus === 'Pending' ? null : c.updatedAt,
        }));

        // Catalogue requests: everything in the vendor's list that is not an admin offer, and is not the
        // approved copy of one of the custom requests above (which is already listed).
        const catalogEntries = (vendor.shopDetails?.services || []).filter((s) => s.status !== 'offered' && !customIds.has(String(s.id)) && !promotedIds.has(String(s.id)));
        const masters = catalogEntries.length
            ? await MasterService.find({ _id: { $in: catalogEntries.map((s) => s.id).filter(isValidId) } }).populate('categoryId', 'mainCategory subCategory').lean()
            : [];
        const byId = new Map(masters.map((m) => [String(m._id), m]));
        for (const s of catalogEntries) {
            const m = byId.get(String(s.id));
            rows.push({
                requestId: String(s.id), kind: 'catalog', serviceId: String(s.id), name: s.name || m?.itemName || 'Service', category: m?.categoryId?.mainCategory || 'General',
                subCategory: m?.categoryId?.subCategory || '', price: s.adminRate ?? m?.basePrice ?? 0, unit: m?.unit || '',
                status: requestStatus(s.status), adminMessage: s.adminMessage || s.rejectionReason || '', requestedAt: s.requestedAt || null, decidedAt: null,
            });
        }
        rows.sort((a, b) => new Date(b.requestedAt || 0) - new Date(a.requestedAt || 0));
        res.json(rows);
    } catch (err) {
        console.error('Service requests error:', err);
        res.status(500).json({ message: 'Could not load your service requests' });
    }
};

export { entryOf };
