import mongoose from 'mongoose';

const b2bOrderSchema = new mongoose.Schema({
    vendor: {
        type: mongoose.Schema.Types.ObjectId,
        ref: 'User',
        required: false,
        default: null
    },
    vendorSnapshot: {
        displayName: { type: String, default: null },
        businessName: { type: String, default: null },
        phone: { type: String, default: null },
        isExUser: { type: Boolean, default: false }
    },
    supplier: {
        type: mongoose.Schema.Types.ObjectId,
        ref: 'User',
        required: false,
        default: null
    },
    supplierSnapshot: {
        displayName: { type: String, default: null },
        businessName: { type: String, default: null },
        phone: { type: String, default: null },
        isExUser: { type: Boolean, default: false }
    },
    items: [
        {
            materialId: { type: mongoose.Schema.Types.ObjectId, ref: 'VendorMasterSupply' },
            name: { type: String, required: true },
            quantity: { type: Number, required: true },
            // What one "quantity" is (Kg, Litre, Piece...), copied from the product when the order is placed.
            unit: { type: String, default: '' },
            price: { type: Number, required: true },
            costPrice: { type: Number, default: null },
            gst: { type: Number, default: 18 }
        }
    ],
    status: {
        type: String,
        enum: [
            'CART', 'PENDING_PAYMENT', 'SUBMITTED', 'ACCEPTED', 'PROCESSING', 'DISPATCHED', 'DELIVERED', 'REJECTED', 'CANCELLED', 'SETTLED',
            'Submitted', 'Confirmed', 'Out for Delivery', 'Delivered', 'Cancelled', 'Settled'
        ],
        default: 'SUBMITTED'
    },
    cycleId: {
        type: String,
        required: true
    },
    deliveryDay: {
        type: String,
        required: true
    },
    deliveryDate: {
        type: Date,
        required: true
    },
    pincode: { 
        type: String, 
        required: true ,
        required: false,
        default: '-'
    },
    city: {
        type: String,
        required: false,
        required: false,
        default: '-'
    },
    state: {
        type: String,
        default: '-'
    },
    shippingAddress: {
        type: String,
        required: true,
        required: false,
        default: 'Store Address'
    },
    totalAmount: {
        type: Number,
        required: true
    },
    deliveryCharge: {
        type: Number,
        default: 0
    },
    platformFee: {
        type: Number,
        required: true,
        default: 0
    },
    // Goods value (excl. GST & delivery) the platform fee was calculated on.
    platformFeeBase: {
        type: Number,
        default: 0
    },
    // Snapshot of the rule used, so later admin changes don't rewrite history.
    platformFeeRule: {
        type: { type: String, enum: ['PERCENTAGE', 'FLAT', 'NONE'], default: 'NONE' },
        value: { type: Number, default: 0 },
        minFee: { type: Number, default: 0 },
        maxFee: { type: Number, default: null },
        source: { type: String, enum: ['ZONE', 'GLOBAL', 'NONE'], default: 'NONE' }
    },
    platformFeeStatus: {
        type: String,
        enum: ['NOT_APPLICABLE', 'PENDING', 'PAID'],
        default: 'NOT_APPLICABLE'
    },
    platformFeePaymentId: {
        type: String,
        default: null
    },
    razorpayOrderId: {
        type: String,
        required: false
    },
    paymentStatus: {
        type: String,
        enum: ['Pending', 'Paid', 'Direct'],
        default: 'Direct'
    },
    escrowStatus: {
        type: String,
        enum: ['Held', 'Released', 'Refunded', 'Not Applicable'],
        default: 'Not Applicable'
    },
    b2bOrderId: {
        type: String,
        unique: true
    },
    deliveryOtp: {
        type: String,
        required: false
    },
    stockDecreased: {
        type: Boolean,
        default: false
    },
    // Why the delivery was free (or not), frozen when the order was placed. The supplier's own
    // "MOV for free delivery" setting drives this, so the supplier is told when it applied.
    freeDelivery: {
        threshold: { type: Number, default: 0 },
        goodsSubtotal: { type: Number, default: 0 },
        applied: { type: Boolean, default: false }
    },
    // Filled when the supplier refuses the order.
    rejection: {
        reason: { type: String, default: '' },
        rejectedAt: { type: Date, default: null },
        rejectedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null }
    },
    // Set when this order was placed automatically by (or started) a vendor's repeat-order plan.
    recurringPlan: { type: mongoose.Schema.Types.ObjectId, ref: 'RecurringSupplyPlan', default: null, index: true },
    acceptedAt: { type: Date, default: null },
    processingStartedAt: { type: Date, default: null },
    dispatchedAt: { type: Date, default: null },
    deliveredAt: { type: Date, default: null },
    // The ordering vendor's rating of the supplier, once the order is delivered.
    supplierRating: {
        rating: { type: Number, min: 1, max: 5, default: null },
        comment: { type: String, default: '', maxlength: 500 },
        ratedAt: { type: Date, default: null }
    }
}, { timestamps: true });

b2bOrderSchema.index({ supplier: 1, 'supplierRating.rating': 1 });

b2bOrderSchema.pre('save', async function(next) {
    if (!this.b2bOrderId) {
        const random = Math.floor(100000 + Math.random() * 900000);
        this.b2bOrderId = `B2B-${random}`;
    }
    if (this.isNew || this.isModified('status')) {
        const statusTime = new Date();
        if (['ACCEPTED', 'Confirmed'].includes(this.status) && !this.acceptedAt) this.acceptedAt = statusTime;
        if (this.status === 'PROCESSING' && !this.processingStartedAt) this.processingStartedAt = statusTime;
        if (['DISPATCHED', 'Out for Delivery'].includes(this.status) && !this.dispatchedAt) this.dispatchedAt = statusTime;
        if (['DELIVERED', 'Delivered', 'SETTLED', 'Settled'].includes(this.status) && !this.deliveredAt) this.deliveredAt = statusTime;
    }
    next();
});

const B2BOrder = mongoose.model('B2BOrder', b2bOrderSchema);

export default B2BOrder;
