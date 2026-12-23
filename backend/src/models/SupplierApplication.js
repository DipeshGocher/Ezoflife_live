import mongoose from 'mongoose';

const supplierApplicationSchema = new mongoose.Schema({
    user: {
        type: mongoose.Schema.Types.ObjectId,
        ref: 'User',
        required: true
    },
    // Step 1: Identity & Category
    registeredBusinessName: { type: String, required: true },
    contactPersonName: { type: String, required: true },
    designation: { type: String, required: true },
    entityType: { type: String, enum: ['Supplier', 'Distributor/Wholesaler'], required: true },
    supplyCategories: [{ type: String }],

    // Step 2: Legal & Tax
    panNumber: { type: String, required: true },
    panDoc: { type: String, required: true },
    gstNumber: { type: String, required: true },
    gstDoc: { type: String, required: true },
    msmeDoc: { type: String },
    manufacturerAuthDoc: { type: String },

    // Step 3: Warehouse & Logistics
    warehouseAddress: { type: String, required: true },
    warehouseLocation: {
        lat: Number,
        lng: Number
    },
    city: { type: String },
    zone: { type: String },
    pincode: { type: String },
    serviceableAreas: [{ type: String }],
    vehicles: [{ type: String }],
    deliveryFrequency: [{ type: String }],
    weeklyDay: { type: String },
    thriceWeekDays: [{ type: String }],
    monthlyDate: { type: String },
    warehousePhotos: [{ type: String }],
    dispatchPhoto: { type: String },
    ownerAadhaar: { type: String },

    // Step 4: bank details and cancelled cheque are no longer collected (kept optional so old applications still load)
    bankName: { type: String, default: "" },
    accountNumber: { type: String, default: "" },
    ifscCode: { type: String, default: "" },
    cancelledChequeDoc: { type: String, default: "" },
    priceListDoc: { type: String, required: true },
    
    // Verification Status
    isGstVerified: { type: Boolean, default: false },
    isBankVerified: { type: Boolean, default: false },
    bankVerificationAmount: { type: Number }, // Secret random amount sent
    
    onboardingStage: {
        type: String,
        enum: [
            'Initial_Approval_Pending', 
            'Product_Selection_Phase', 
            'Final_Approval_Pending', 
            'Onboarded'
        ],
        default: 'Initial_Approval_Pending'
    },
    selectedProducts: [{
        productName: String,
        category: String,
        capacityPerMonth: String,
        wholesaleRate: Number,
        unit: String,
        bulkDiscount: Number,
        bulkThreshold: Number,
        movFreeDelivery: Number,
        freeDeliveryMinQty: Number,
        freeDeliveryMode: { type: String, enum: ['any', 'all'] },
        images: [String]
    }],

    status: {
        type: String,
        enum: ['Pending', 'Approved', 'Rejected', 'Revision_Required'],
        default: 'Pending'
    },
    rejectionReason: { type: String },
    rejectionFlags: [String],
    appliedAt: { type: Date, default: Date.now },
    reviewedAt: { type: Date }
}, { timestamps: true });

const SupplierApplication = mongoose.model('SupplierApplication', supplierApplicationSchema);

export default SupplierApplication;
