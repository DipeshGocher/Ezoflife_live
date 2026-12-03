import mongoose from 'mongoose';

/**
 * Every category a support ticket can carry: the dispute / order categories, plus the ones the vendor and
 * customer Help forms offer. A category missing from this list used to make the whole ticket fail to save.
 */
export const TICKET_CATEGORIES = [
    'Missing Items',
    'Damaged Items',
    'Wrong Items',
    'Payment Issue',
    'Rider Behavior',
    'Rider Delay',
    'Pickup Issue',
    'Processing Issue',
    'Order Dispute',
    'Customer Unreachable',
    'Technical Issue',
    'Billing & Payments',
    'Onboarding Help',
    'Service Quality',
    'Others'
];

/**
 * Turn whatever a client sent into a valid category. Case and spacing are forgiven; anything else (free text,
 * a number, an object, nothing) becomes 'Others', because a category must never be the reason a request is lost.
 */
export const normalizeTicketCategory = (value) => {
    if (typeof value !== 'string') return 'Others';
    const wanted = value.replace(/\s+/g, ' ').trim().toLowerCase();
    return TICKET_CATEGORIES.find((category) => category.toLowerCase() === wanted) || 'Others';
};

const messageSchema = new mongoose.Schema({
    sender: {
        type: mongoose.Schema.Types.ObjectId,
        ref: 'User',
        required: true
    },
    senderRole: {
        type: String,
        enum: ['Customer', 'Vendor', 'Supplier', 'Rider', 'Admin'],
        required: true
    },
    message: {
        type: String,
        required: true
    },
    attachments: [
        {
            type: { type: String, enum: ['image', 'document'], default: 'image' },
            url: String
        }
    ],
    createdAt: {
        type: Date,
        default: Date.now
    }
});

const ticketSchema = new mongoose.Schema({
    customer: {
        type: mongoose.Schema.Types.ObjectId,
        ref: 'User',
        required: false,
        default: null
    },
    vendor: {
        type: mongoose.Schema.Types.ObjectId,
        ref: 'User',
        required: false,
        default: null
    },
    supplier: {
        type: mongoose.Schema.Types.ObjectId,
        ref: 'User',
        required: false,
        default: null
    },
    userType: {
        type: String,
        enum: ['Customer', 'Vendor', 'Supplier'],
        default: 'Customer'
    },
    customerSnapshot: {
        displayName: { type: String, default: null },
        phone: { type: String, default: null },
        customerType: { type: String, default: null },
        gstNumber: { type: String, default: null },
        isExUser: { type: Boolean, default: false }
    },
    order: {
        type: mongoose.Schema.Types.ObjectId,
        ref: 'Order',
        default: null
    },
    subject: {
        type: String,
        required: true
    },
    category: {
        type: String,
        enum: TICKET_CATEGORIES,
        default: 'Others'
    },
    description: {
        type: String,
        required: true
    },
    status: {
        type: String,
        enum: ['Open', 'In Progress', 'Resolved', 'Closed'],
        default: 'Open'
    },
    priority: {
        type: String,
        enum: ['Low', 'Medium', 'High'],
        default: 'Medium'
    },
    assignedTo: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
    assignmentVersion: { type: Number, default: 0 },
    assignedAt: Date,
    assignmentHistory: [{
        from: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
        to: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
        actor: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
        reason: { type: String, required: true },
        at: { type: Date, default: Date.now }
    }],
    messages: [messageSchema],
    // Who has to act next. Drives the notification bubbles:
    //   'Admin'     -> the requester wrote last, admin owes a reply / status change
    //   'Requester' -> admin replied or changed the status, the vendor/customer/supplier has not acted yet
    //   'None'      -> resolved / closed, nobody owes anything
    // Tickets created before this field existed have no value; they are treated as 'Admin'.
    awaiting: { type: String, enum: ['Admin', 'Requester', 'None'], default: 'Admin' },
    // A customer's bubble is a "you have a new reply" signal: opening the chat once settles it, and the next reply or
    // status change from support raises it again. (Vendor and supplier bubbles keep the stricter rule: they only
    // clear when the vendor/supplier acts.) Reset to false whenever support does something.
    requesterSeen: { type: Boolean, default: false },
    lastMessageAt: {
        type: Date,
        default: Date.now
    }
}, { timestamps: true });

ticketSchema.index({ assignedTo: 1, status: 1 });

const Ticket = mongoose.model('Ticket', ticketSchema);
export default Ticket;
