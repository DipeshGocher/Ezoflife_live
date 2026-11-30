import { canAccessAccount, isScopedAdmin, filterAccountsByScope } from '../utils/adminScope.js';
import User from '../models/User.js';
import Notification from '../models/Notification.js';
import Promotion from '../models/Promotion.js';
import { getEventPublisher } from '../socket.js';

const BROADCAST_AUDIENCES = {
    customers: ['Customer'],
    vendors: ['Vendor'],
    suppliers: ['Supplier'],
    all: ['Customer', 'Vendor', 'Supplier'],
};
const NOTIFICATION_ROLE = { Customer: 'user', Vendor: 'vendor', Supplier: 'supplier' };
const BROADCAST_KINDS = new Set(['offers', 'maintenance', 'payment']);
const MAX_MESSAGE_LENGTH = 200;
const INSERT_BATCH = 1000;

/**
 * Admin broadcast: really delivers a message to every user of an audience.
 *
 * For an offer, an optional `promoCode` can be attached. It must be a live
 * admin (PLATFORM) promotion, otherwise customers would be told to use a code
 * that the cart then rejects with "Invalid promo code".
 */
export const broadcastNotification = async (req, res) => {
    try {
        const title = String(req.body?.title ?? '').trim();
        const message = String(req.body?.message ?? '').trim();
        const audience = String(req.body?.audience ?? 'customers').toLowerCase();
        const kind = String(req.body?.kind ?? 'offers').toLowerCase();
        const rawCode = String(req.body?.promoCode ?? '').trim().toUpperCase();

        if (!title) return res.status(400).json({ message: 'Title is required' });
        if (!message) return res.status(400).json({ message: 'Message is required' });
        if (message.length > MAX_MESSAGE_LENGTH) {
            return res.status(400).json({ message: `Message must be ${MAX_MESSAGE_LENGTH} characters or fewer` });
        }
        if (!BROADCAST_AUDIENCES[audience]) {
            return res.status(400).json({ message: 'Audience must be one of: customers, vendors, suppliers, all' });
        }
        if (!BROADCAST_KINDS.has(kind)) {
            return res.status(400).json({ message: 'Kind must be one of: offers, maintenance, payment' });
        }

        let promoPayload = null;
        if (rawCode) {
            if (kind !== 'offers') {
                return res.status(400).json({ message: 'A promo code can only be attached to an offer broadcast' });
            }
            const promo = await Promotion.findOne({ code: rawCode, owner_type: 'PLATFORM' });
            const now = new Date();
            if (!promo) {
                return res.status(400).json({ message: `Promo code ${rawCode} does not exist. Create it under Promotions first, then broadcast it.` });
            }
            if (promo.approval_status !== 'APPROVED' || promo.status !== 'Active') {
                return res.status(400).json({ message: `Promo code ${rawCode} is not active, so customers could not use it.` });
            }
            if (promo.expiryDate && new Date(promo.expiryDate) < now) {
                return res.status(400).json({ message: `Promo code ${rawCode} has already expired.` });
            }
            promoPayload = {
                promoCode: promo.code,
                discountType: promo.discountType,
                discountValue: promo.discountValue,
                minOrderValue: promo.minOrderValue || 0,
                expiryDate: promo.expiryDate,
            };
        }

        const roles = BROADCAST_AUDIENCES[audience];
        let recipients = await User.find({ role: { $in: roles }, isBlocked: { $ne: true } })
            .select('_id role addresses location shopDetails supplierDetails warehouseLocation')
            .lean();
        // A geofence-restricted sub-admin may only reach users inside their own areas.
        if (isScopedAdmin(req)) recipients = await filterAccountsByScope(req, recipients);

        const broadcastId = `bc_${Date.now()}`;
        const type = kind === 'offers' ? 'promotion' : 'announcement';
        const docs = recipients.map((u) => ({
            recipient: u._id,
            role: NOTIFICATION_ROLE[u.role],
            title,
            message,
            type,
            payload: { broadcastId, kind, audience, ...(promoPayload || {}) },
        }));

        for (let i = 0; i < docs.length; i += INSERT_BATCH) {
            await Notification.insertMany(docs.slice(i, i + INSERT_BATCH), { ordered: false });
        }

        // Real-time nudge for anyone online right now (best effort: the saved
        // notification above is what guarantees delivery).
        try {
            const io = getEventPublisher();
            recipients.forEach((u) => io.to(`user_${u._id}`).emit('push_notification', { title, body: message }));
        } catch (socketErr) {
            console.error('Broadcast socket emit failed:', socketErr.message);
        }

        // Keep a record on the sender's own feed ("Recent Broadcasts").
        if (req.user?.id) {
            await Notification.create({
                recipient: req.user.id,
                role: 'admin',
                title,
                message,
                type,
                payload: { broadcastId, kind, audience, sentTo: docs.length, ...(promoPayload || {}) },
            });
        }

        res.status(201).json({ message: 'Broadcast sent', sent: docs.length, audience, kind, promoCode: promoPayload?.promoCode || null });
    } catch (err) {
        console.error('Broadcast Notification Error:', err);
        res.status(500).json({ message: 'Failed to send broadcast' });
    }
};

export const getNotifications = async (req, res) => {
    try {
        const { userId, role } = req.query;
        if (!userId) return res.status(400).json({ message: 'User ID required' });
        if (String(userId) !== String(req.user.id)) {
            if (req.user.role !== 'Admin') return res.status(403).json({ message: 'You cannot access these notifications.' });
            const target = await User.findById(userId);
            if (!target || !await canAccessAccount(req, target)) return res.status(403).json({ message: 'You cannot access these notifications.' });
        }
        const query = { recipient: userId };
        if (role) query.role = role.toLowerCase();

        const notifications = await Notification.find(query)
        .sort({ createdAt: -1 })
        .limit(20);

        res.status(200).json(notifications);
    } catch (err) {
        console.error('Fetch Notifications Error:', err);
        res.status(500).json({ message: 'Error fetching notifications' });
    }
};

export const markAsRead = async (req, res) => {
    try {
        const { id } = req.params;
        const saved = await Notification.findOneAndUpdate({ _id: id, recipient: req.user.id }, { isRead: true });
        if (!saved) return res.status(404).json({ message: 'Notification not found.' });
        res.status(200).json({ message: 'Notification marked as read' });
    } catch (err) {
        res.status(500).json({ message: 'Error marking notification' });
    }
};

export const clearAll = async (req, res) => {
    try {
        const { userId, role } = req.query;

        // Without this, a missing role throws on .toLowerCase() and 500s. A
        // missing userId would also match nothing and delete nothing, so both
        // are required explicitly.
        if (!userId || !role) {
            return res.status(400).json({ message: 'userId and role are required' });
        }

        if (String(userId) !== String(req.user.id)) return res.status(403).json({ message: 'You can only clear your own notifications.' });
        await Notification.deleteMany({ recipient: req.user.id, role: role.toLowerCase() });
        res.status(200).json({ message: 'Notifications cleared' });
    } catch (err) {
        res.status(500).json({ message: 'Error clearing notifications' });
    }
};
