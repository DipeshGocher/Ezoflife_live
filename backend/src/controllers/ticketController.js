import { hasAdminPermission } from '../utils/adminPermissions.js';
import Ticket, { normalizeTicketCategory } from '../models/Ticket.js';
import Order from '../models/Order.js';
import User from '../models/User.js';
import { httpStatusForError } from '../utils/errorResponse.js';
import { supportActor, supportError, canAccessSupport, requireSupportAccess } from '../utils/supportAccess.js';
import Notification from '../models/Notification.js';

const TICKET_STATUSES = ['Open', 'In Progress', 'Resolved', 'Closed'];
const CLOSED_STATUSES = ['Resolved', 'Closed'];
const NOTIFICATION_ROLE = { Customer: 'user', Vendor: 'vendor', Supplier: 'supplier' };

/** Who owes the next action after `actorRole` did something to a ticket. */
export const awaitingAfter = (actorRole, status) => {
    if (actorRole !== 'Admin') return 'Admin';
    return CLOSED_STATUSES.includes(status) ? 'None' : 'Requester';
};

const ticketResponse = (req, value) => {
    if (Array.isArray(value)) return value.map(ticket => ticketResponse(req, ticket));
    if (!value || supportActor(req).role === 'Admin') return value;
    const record = value.toObject ? value.toObject() : { ...value };
    for (const key of ['assignmentHistory', 'assignmentVersion', 'assignedTo', 'assignedAt']) delete record[key];
    return record;
};
const fail = (res, error) => res.status(error.status || httpStatusForError(error)).json({ message: error.message });
const customerFields = 'displayName phone email role location addresses';
const orderFields = 'totalAmount status createdAt items pickupLocation orderType vendor';
const emit = async (room, event, data) => {
    // A transport failure must not turn a persisted message into a failed write.
    try {
        const { getEventPublisher } = await import('../socket.js');
        getEventPublisher().to(room).emit(event, data);
    } catch (error) { console.error('Support event delivery failed:', error.message); }
};
/**
 * Tell the vendor / customer / supplier that support acted on their ticket:
 * a saved notification (so it is there even if they were offline) plus a live
 * socket nudge so their bubble updates without a reload.
 */
const notifyRequester = async (ticket, title, message) => {
    try {
        const recipient = String(ticket.customer?._id || ticket.customer || '');
        if (!recipient) return;
        const role = NOTIFICATION_ROLE[ticket.userType] || 'user';
        await Notification.create({
            recipient, role, title, message: String(message || '').slice(0, 200) || title, type: 'support_reply',
            orderId: ticket.order || undefined,
            payload: { ticketId: String(ticket._id), orderId: ticket.order ? String(ticket.order) : null, status: ticket.status }
        });
        // ticketId / orderId let the app open the right conversation when the person taps the pop-up.
        await emit(`user_${recipient}`, 'push_notification', { title, body: String(message || '').slice(0, 200), kind: 'support', ticketId: String(ticket._id), orderId: ticket.order ? String(ticket.order) : null });
        await emit(`user_${recipient}`, 'support_update', { ticketId: String(ticket._id), orderId: ticket.order ? String(ticket.order) : null, awaiting: ticket.awaiting, status: ticket.status });
    } catch (error) { console.error('Support requester notification failed:', error.message); }
};
const findTicket = async id => {
    const ticket = await Ticket.findById(id);
    if (!ticket) throw supportError('Ticket not found', 404);
    return ticket;
};
const requireOrderAccess = async (req, orderId) => {
    const order = await Order.findById(orderId);
    if (!order) throw supportError('Order not found', 404);
    const actor = supportActor(req);
    if (actor.role === 'Admin') await requireSupportAccess(req, { order });
    else if (![order.customer, order.vendor].some(value => String(value) === String(actor.id))) throw supportError('You cannot access this order.');
    return order;
};

export const createTicket = async (req, res) => {
    try {
        const actor = supportActor(req);
        const { subject, category, attachments } = req.body;
        const description = req.body.description || req.body.message || subject || 'Support request';
        const orderId = req.body.orderId || req.body.order;
        const userType = ['Vendor', 'Supplier'].includes(actor.role) ? actor.role : 'Customer';
        const customer = actor.role === 'Admin' ? (req.body.customer || actor.id) : actor.id;
        if (!await User.exists({ _id: customer })) throw supportError('Customer not found', 404);
        if (orderId) await requireOrderAccess(req, orderId);
        await requireSupportAccess(req, { customer, order: orderId || null });
        const newTicket = await Ticket.create({ customer, userType, vendor: userType === 'Vendor' ? actor.id : null, supplier: userType === 'Supplier' ? actor.id : null, subject: subject || `${userType} Support Ticket`, category: normalizeTicketCategory(category), description, order: orderId || null,
            messages: [{ sender: actor.id, senderRole: actor.role, message: description, attachments: attachments || [] }],
            awaiting: awaitingAfter(actor.role, 'Open') });
        await emit('admins_pool', 'new_ticket', { ticketId: newTicket._id, subject: newTicket.subject });
        res.status(201).json(ticketResponse(req, newTicket));
    } catch (error) { fail(res, error); }
};

export const getCustomerTickets = async (req, res) => {
    try {
        const actor = supportActor(req);
        if (actor.role !== 'Admin' && String(actor.id) !== req.params.customerId) throw supportError('You cannot access these tickets.');
        const tickets = await Ticket.find({ customer: req.params.customerId }).sort({ createdAt: -1 });
        const visible = await Promise.all(tickets.map(ticket => canAccessSupport(req, ticket)));
        res.status(200).json(ticketResponse(req, tickets.filter((ticket, index) => visible[index])));
    } catch (error) { fail(res, error); }
};

export const getTicketByOrder = async (req, res) => {
    try {
        await requireOrderAccess(req, req.params.orderId);
        const actor = supportActor(req);
        const query = { order: req.params.orderId };
        if (req.query.role) query.userType = req.query.role;
        if (actor.role !== 'Admin') query.customer = actor.id;
        const ticket = await Ticket.findOne(query).sort({ createdAt: -1 });
        if (ticket) await requireSupportAccess(req, ticket);
        res.status(200).json(ticketResponse(req, ticket));
    } catch (error) { fail(res, error); }
};

/**
 * Tickets where support has acted and the signed-in vendor / customer / supplier has not yet.
 * Powers the notification bubbles on the order tabs and order cards.
 */
export const getMyAwaiting = async (req, res) => {
    try {
        const actor = supportActor(req);
        const userType = ['Vendor', 'Supplier'].includes(actor.role) ? actor.role : 'Customer';
        const filter = { customer: actor.id, userType, awaiting: 'Requester' };
        // The bubble settles once the person has opened the conversation (see markSeen); support's next reply raises it again.
        filter.requesterSeen = { $ne: true };
        const tickets = await Ticket.find(filter)
            .select('order subject status lastMessageAt').sort({ lastMessageAt: -1 }).lean();
        res.status(200).json({
            total: tickets.length,
            tickets: tickets.map(t => ({ ticketId: t._id, orderId: t.order || null, subject: t.subject, status: t.status, lastMessageAt: t.lastMessageAt }))
        });
    } catch (error) { fail(res, error); }
};

/**
 * POST /api/tickets/:ticketId/seen
 * The person who raised the ticket (customer, vendor or supplier) opened the conversation, so the "new reply" bubble
 * for it settles. Support's next reply or status change raises it again. Does nothing for anyone else.
 */
export const markSeen = async (req, res) => {
    try {
        const ticket = await findTicket(req.params.ticketId);
        await requireSupportAccess(req, ticket);
        const actor = supportActor(req);
        const isRequester = actor.role !== 'Admin' && String(ticket.customer) === String(actor.id);
        if (isRequester && ticket.awaiting === 'Requester' && !ticket.requesterSeen) {
            await Ticket.updateOne({ _id: ticket._id }, { $set: { requesterSeen: true } }, { timestamps: false });
        }
        res.status(200).json({ ok: true, settled: Boolean(isRequester) });
    } catch (error) { fail(res, error); }
};

export const getAllTickets = async (req, res) => {
    try {
        const tickets = await Ticket.find().populate('customer', customerFields).populate('vendor', 'displayName phone email role shopDetails').populate('supplier', 'displayName phone email role supplierDetails').populate('order', orderFields).populate('assignedTo', 'displayName').sort({ createdAt: -1 });
        const visible = await Promise.all(tickets.map(ticket => canAccessSupport(req, ticket)));
        res.status(200).json(ticketResponse(req, tickets.filter((ticket, index) => visible[index])));
    } catch (error) { fail(res, error); }
};

export const addMessage = async (req, res) => {
    try {
        const ticket = await findTicket(req.params.ticketId);
        await requireSupportAccess(req, ticket);
        const actor = supportActor(req);
        const attachments = req.body.attachments || [];
        const message = req.body.message || (attachments.length ? 'Attachment' : '');
        ticket.messages.push({ sender: actor.id, senderRole: actor.role, message, attachments });
        ticket.lastMessageAt = new Date();
        if (actor.role === 'Admin' && ticket.status === 'Open') ticket.status = 'In Progress';
        // A manual response is the action that settles the bubble for the replier and raises it for the other side.
        ticket.awaiting = awaitingAfter(actor.role, ticket.status);
        if (actor.role === 'Admin') ticket.requesterSeen = false;
        await ticket.save();
        await emit(`ticket_${ticket._id}`, 'new_message', { ticketId: ticket._id, message: ticket.messages.at(-1) });
        if (actor.role === 'Admin') await notifyRequester(ticket, 'Support replied to your request', message);
        else await emit('admins_pool', 'new_ticket', { ticketId: ticket._id, subject: ticket.subject });
        res.status(200).json(ticketResponse(req, ticket));
    } catch (error) { fail(res, error); }
};

export const updateTicketStatus = async (req, res) => {
    try {
        const ticket = await findTicket(req.params.ticketId);
        await requireSupportAccess(req, ticket);
        if (!TICKET_STATUSES.includes(req.body.status)) throw supportError(`Status must be one of: ${TICKET_STATUSES.join(', ')}`, 400);
        const changed = ticket.status !== req.body.status;
        ticket.status = req.body.status;
        // A status change is an admin action: it settles the admin bubble and tells the requester.
        if (changed) { ticket.awaiting = awaitingAfter('Admin', ticket.status); ticket.requesterSeen = false; }
        await ticket.save();
        await emit(`ticket_${ticket._id}`, 'status_updated', { ticketId: ticket._id, status: ticket.status });
        if (changed) await notifyRequester(ticket, 'Support request updated', `Your support request is now "${ticket.status}".`);
        res.status(200).json(ticketResponse(req, ticket));
    } catch (error) { fail(res, error); }
};

/**
 * PUT /api/tickets/:ticketId
 * The person who raised the request can change its HEADING (subject) and nothing else: the description is the
 * first message of the conversation, which has already been sent, and the category is part of how it was filed.
 * Anything else in the body is ignored. Admins reach the ticket through the status / reply routes, not this one.
 */
export const updateTicket = async (req, res) => {
    try {
        const ticket = await findTicket(req.params.ticketId);
        await requireSupportAccess(req, ticket);
        const actor = supportActor(req);
        if (actor.role === 'Admin' || String(ticket.customer) !== String(actor.id)) throw supportError('Only the person who raised this request can change its heading.', 403);
        if (['Resolved', 'Closed'].includes(ticket.status)) throw supportError('Resolved tickets cannot be edited', 400);
        const subject = typeof req.body.subject === 'string' ? req.body.subject.replace(/\s+/g, ' ').trim() : '';
        if (!subject) throw supportError('A heading is required.', 400);
        if (subject.length > 150) throw supportError('The heading must be 150 characters or fewer.', 400);
        ticket.subject = subject;
        await ticket.save();
        // The admin panel shows the new heading straight away (list, open chat and the room of this ticket).
        const update = { ticketId: String(ticket._id), subject: ticket.subject };
        await emit('admins_pool', 'ticket_updated', update);
        await emit(`ticket_${ticket._id}`, 'ticket_updated', update);
        res.status(200).json(ticketResponse(req, ticket));
    } catch (error) { fail(res, error); }
};

export const deleteTicket = async (req, res) => {
    try {
        const ticket = await findTicket(req.params.ticketId);
        await requireSupportAccess(req, ticket);
        await ticket.deleteOne();
        res.status(200).json({ message: 'Ticket deleted successfully' });
    } catch (error) { fail(res, error); }
};

export const getTicketDetails = async (req, res) => {
    try {
        const ticket = await findTicket(req.params.ticketId);
        await requireSupportAccess(req, ticket);
        await ticket.populate([{ path: 'customer', select: customerFields }, { path: 'order', select: orderFields }, { path: 'assignedTo', select: 'displayName' }, { path: 'assignmentHistory.actor', select: 'displayName' }, { path: 'assignmentHistory.from', select: 'displayName' }, { path: 'assignmentHistory.to', select: 'displayName' }, { path: 'messages.sender', select: 'displayName image role' }]);
        res.status(200).json(ticketResponse(req, ticket));
    } catch (error) { fail(res, error); }
};


export const getSupportStaff = async (req, res) => {
    try {
        const staff = await User.find({ role: 'Admin', status: 'approved', isBlocked: { $ne: true }, adminAccessType: { $ne: 'Read-Only' } }).select('displayName adminRole adminPermissions').lean();
        const tickets = await Ticket.find({ status: { $in: ['Open', 'In Progress'] } }).select('customer order assignedTo').lean();
        const visible = await Promise.all(tickets.map(ticket => canAccessSupport(req, ticket)));
        const counts = new Map();
        tickets.forEach((ticket, index) => { if (visible[index] && ticket.assignedTo) counts.set(String(ticket.assignedTo), (counts.get(String(ticket.assignedTo)) || 0) + 1); });
        res.json(staff.filter(user => hasAdminPermission(user, 'Support Tickets')).map(user => ({ _id: user._id, displayName: user.displayName || 'Admin', workload: counts.get(String(user._id)) || 0 })));
    } catch (error) { fail(res, error); }
};

export const assignTicket = async (req, res) => {
    try {
        const ticket = await findTicket(req.params.ticketId);
        await requireSupportAccess(req, ticket);
        if (['Closed', 'Resolved'].includes(ticket.status)) throw supportError('Reopen the ticket before assigning it.', 409);
        const { assignedTo, expectedVersion, reason } = req.body;
        if (!Number.isInteger(expectedVersion) || expectedVersion < 0 || typeof reason !== 'string' || !reason.trim() || reason.length > 1000) throw supportError('Provide the current assignment version and a reason (up to 1000 characters).', 400);
        if (assignedTo !== null) {
            const staff = await User.findById(assignedTo);
            if (!staff || staff.role !== 'Admin' || staff.status !== 'approved' || staff.isBlocked || staff.adminAccessType === 'Read-Only' || !hasAdminPermission(staff, 'Support Tickets')) throw supportError('Choose an active admin with write access.', 400);
            if (!await canAccessSupport({ user: { id: String(staff._id), role: 'Admin' }, account: staff }, ticket)) throw supportError('This admin cannot access the ticket service area.', 400);
        }
        const version = expectedVersion === 0 ? { $or: [{ assignmentVersion: 0 }, { assignmentVersion: { $exists: false } }] } : { assignmentVersion: expectedVersion };
        const updated = await Ticket.findOneAndUpdate({ _id: ticket._id, status: { $in: ['Open', 'In Progress'] }, ...version }, {
            $set: { assignedTo, assignedAt: new Date(), status: assignedTo ? 'In Progress' : ticket.status },
            $inc: { assignmentVersion: 1 },
            $push: { assignmentHistory: { from: ticket.assignedTo || null, to: assignedTo, actor: supportActor(req).id, reason: reason.trim(), at: new Date() } }
        }, { new: true, runValidators: true });
        if (!updated) throw supportError('Ticket assignment changed. Reload before assigning again.', 409);
        await emit(`ticket_${ticket._id}`, 'assignment_updated', { ticketId: ticket._id, assignedTo, assignmentVersion: updated.assignmentVersion });
        res.json(updated);
    } catch (error) { fail(res, error); }
};


export const getTicketEvidence = async (req, res) => {
    try {
        const ticket = await findTicket(req.params.ticketId);
        await requireSupportAccess(req, ticket);
        if (!ticket.order) return res.json({ order: null, bookingPhotos: [], itemPhotos: [], custody: [], limitation: 'This ticket has no linked order.' });
        const order = await Order.findById(ticket.order).select('orderId customerPhotos items.name items.photos statusHistory logisticsHandshakes.phase logisticsHandshakes.isVerified logisticsHandshakes.verifiedAt createdAt').lean();
        if (!order) return res.status(404).json({ message: 'Linked order no longer exists.' });
        const validUrl = url => typeof url === 'string' && /^https?:\/\//i.test(url);
        res.json({ order: { _id: order._id, orderNumber: order.orderId },
            bookingPhotos: (order.customerPhotos || []).filter(validUrl),
            itemPhotos: (order.items || []).map(item => ({ name: item.name, photos: (item.photos || []).filter(validUrl) })).filter(item => item.photos.length),
            custody: (order.logisticsHandshakes || []).map(event => ({ phase: event.phase, verified: event.isVerified, verifiedAt: event.verifiedAt || null })),
            timeline: order.statusHistory || [],
            limitation: 'Booking and item photos are submitted evidence; capture time and original custody phase are not verified. Vendor dispatch and delivery photos are unavailable unless recorded separately. Existing media storage URLs retain their current access policy.'
        });
    } catch (error) { fail(res, error); }
};
