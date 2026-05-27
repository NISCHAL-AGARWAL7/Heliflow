"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.updateApprovalLevelSchema = exports.createApprovalLevelSchema = exports.updateQuotationStatusSchema = exports.orderFeedbackSchema = exports.bulkVendorRowSchema = exports.vendorChangePasswordSchema = exports.vendorPasswordSetupSchema = exports.vendorCredentialsSchema = exports.rejectVendorSchema = exports.approveVendorSchema = exports.onboardingInvitationSchema = exports.updateVendorSchema = exports.createVendorSchema = exports.updatePOStatusSchema = exports.createPOSchema = exports.selectQuotationSchema = exports.submitQuotationSchema = exports.rfqFilterSchema = exports.addVendorsSchema = exports.updateRFQSchema = exports.createRFQSchema = exports.registerSchema = exports.loginSchema = void 0;
exports.validate = validate;
const zod_1 = require("zod");
// ─── Auth ───────────────────────────────────────────────────────────────────
exports.loginSchema = zod_1.z.object({
    username: zod_1.z.string().min(1, 'Username is required'),
    password: zod_1.z.string().min(1),
});
exports.registerSchema = zod_1.z.object({
    username: zod_1.z.string().min(2).max(100),
    email: zod_1.z.string().email(),
    password: zod_1.z.string().min(6),
    fullName: zod_1.z.string().min(2).max(200),
    companyCode: zod_1.z.string().min(1).max(20),
    department: zod_1.z.string().optional(),
    phone: zod_1.z.string().optional(),
    roleName: zod_1.z.string().min(1),
});
// ─── RFQ ────────────────────────────────────────────────────────────────────
exports.createRFQSchema = zod_1.z.object({
    title: zod_1.z.string().min(3).max(200),
    description: zod_1.z.string().optional(),
    priority: zod_1.z.enum(['Low', 'Medium', 'High', 'Critical']).optional().default('Medium'),
    department: zod_1.z.string().optional(),
    closingDate: zod_1.z.string().optional(),
    currency: zod_1.z.enum(['INR', 'USD', 'EUR']).optional().default('INR'),
    items: zod_1.z.array(zod_1.z.object({
        itemName: zod_1.z.string().min(1),
        description: zod_1.z.string().optional(),
        quantity: zod_1.z.number().int().positive(),
        unit: zod_1.z.string().optional(),
        expectedDate: zod_1.z.string().optional(),
    })).min(1, 'At least one item required'),
    vendorIds: zod_1.z.array(zod_1.z.number().int().positive()).optional(),
});
exports.updateRFQSchema = zod_1.z.object({
    title: zod_1.z.string().min(3).max(200).optional(),
    description: zod_1.z.string().optional(),
    priority: zod_1.z.enum(['Low', 'Medium', 'High', 'Critical']).optional(),
    department: zod_1.z.string().optional(),
    closingDate: zod_1.z.string().optional(),
    currency: zod_1.z.enum(['INR', 'USD', 'EUR']).optional(),
    items: zod_1.z.array(zod_1.z.object({
        id: zod_1.z.number().int().positive().optional(),
        itemName: zod_1.z.string().min(1),
        description: zod_1.z.string().optional(),
        quantity: zod_1.z.number().int().positive(),
        unit: zod_1.z.string().optional(),
        expectedDate: zod_1.z.string().optional(),
    })).optional(),
});
exports.addVendorsSchema = zod_1.z.object({
    vendorIds: zod_1.z.array(zod_1.z.number().int().positive()).min(1),
});
exports.rfqFilterSchema = zod_1.z.object({
    status: zod_1.z.string().optional(),
    from: zod_1.z.string().optional(),
    to: zod_1.z.string().optional(),
    page: zod_1.z.string().optional(),
    limit: zod_1.z.string().optional(),
    search: zod_1.z.string().optional(),
});
// ─── Quotation ──────────────────────────────────────────────────────────────
exports.submitQuotationSchema = zod_1.z.object({
    totalPrice: zod_1.z.number().positive(),
    leadTimeDays: zod_1.z.number().int().positive().optional(),
    paymentTerms: zod_1.z.string().optional(),
    items: zod_1.z.array(zod_1.z.object({
        rfqItemId: zod_1.z.number().int().positive(),
        unitPrice: zod_1.z.number().positive(),
        totalPrice: zod_1.z.number().positive(),
    })).min(1),
});
exports.selectQuotationSchema = zod_1.z.object({
    quotationId: zod_1.z.number().int().positive(),
});
// ─── Purchase Order ─────────────────────────────────────────────────────────
exports.createPOSchema = zod_1.z.object({
    rfqId: zod_1.z.number().int().positive(),
    ccVendorIds: zod_1.z.array(zod_1.z.number().int().positive()).optional(),
    notes: zod_1.z.string().optional(),
});
exports.updatePOStatusSchema = zod_1.z.object({
    status: zod_1.z.enum([
        'DRAFT', 'PENDING_APPROVAL', 'APPROVED', 'SENT_TO_VENDOR',
        'ACKNOWLEDGED', 'GRN_RECEIVED', 'INVOICED', 'CLOSED', 'CANCELLED',
    ]),
});
// ─── Vendor ─────────────────────────────────────────────────────────────────
exports.createVendorSchema = zod_1.z.object({
    name: zod_1.z.string().min(2).max(200),
    email: zod_1.z.string().email(),
    phone: zod_1.z.string().optional(),
    address: zod_1.z.string().optional(),
});
exports.updateVendorSchema = zod_1.z
    .object({
    name: zod_1.z.string().min(2).max(200).optional(),
    email: zod_1.z.string().email().optional(),
    isActive: zod_1.z.boolean().optional(),
})
    .refine((data) => data.name !== undefined || data.email !== undefined || data.isActive !== undefined, {
    message: 'At least one field is required',
});
exports.onboardingInvitationSchema = zod_1.z.object({
    companyName: zod_1.z.string().min(2).max(200),
    contactEmail: zod_1.z.string().email(),
    contactPerson: zod_1.z.string().max(200).optional(),
    notes: zod_1.z.string().max(1000).optional(),
});
exports.approveVendorSchema = zod_1.z.object({
    notes: zod_1.z.string().optional(),
});
exports.rejectVendorSchema = zod_1.z.object({
    reason: zod_1.z.string().min(5),
});
exports.vendorCredentialsSchema = zod_1.z.object({
    password: zod_1.z
        .string()
        .min(8, 'Password must be at least 8 characters')
        .max(128, 'Password too long'),
});
exports.vendorPasswordSetupSchema = zod_1.z
    .object({
    token: zod_1.z.string().min(1),
    password: zod_1.z
        .string()
        .min(8, 'Password must be at least 8 characters')
        .max(128, 'Password too long'),
    confirmPassword: zod_1.z.string().min(8),
})
    .refine((d) => d.password === d.confirmPassword, {
    message: 'Passwords do not match',
    path: ['confirmPassword'],
});
exports.vendorChangePasswordSchema = zod_1.z
    .object({
    currentPassword: zod_1.z.string().min(1),
    newPassword: zod_1.z
        .string()
        .min(8, 'Password must be at least 8 characters')
        .max(128, 'Password too long'),
    confirmPassword: zod_1.z.string().min(8),
})
    .refine((d) => d.newPassword === d.confirmPassword, {
    message: 'Passwords do not match',
    path: ['confirmPassword'],
});
// ─── Bulk Import ─────────────────────────────────────────────────────────────
exports.bulkVendorRowSchema = zod_1.z.object({
    name: zod_1.z.string().min(1),
    email: zod_1.z.string().email(),
    phone: zod_1.z.string().optional(),
    address: zod_1.z.string().optional(),
});
// ─── Feedback ────────────────────────────────────────────────────────────────
exports.orderFeedbackSchema = zod_1.z.object({
    vendorId: zod_1.z.number().int().positive(),
    quality: zod_1.z.number().int().min(1).max(5),
    deliveryOnTime: zod_1.z.boolean(),
    priceRating: zod_1.z.number().int().min(1).max(5),
});
// ─── Quotation Status ───────────────────────────────────────────────────────
exports.updateQuotationStatusSchema = zod_1.z.object({
    status: zod_1.z.enum(['SUBMITTED', 'UNDER_REVIEW', 'SHORTLISTED', 'ACCEPTED', 'REJECTED']),
});
// ─── Approval Level ─────────────────────────────────────────────────────────
exports.createApprovalLevelSchema = zod_1.z.object({
    module: zod_1.z.string().min(1),
    requiredRole: zod_1.z.string().min(1),
    timeLimitHours: zod_1.z.number().int().min(1).max(168).optional().default(24),
});
exports.updateApprovalLevelSchema = zod_1.z.object({
    requiredRole: zod_1.z.string().min(1).optional(),
    timeLimitHours: zod_1.z.number().int().min(1).max(168).optional(),
});
// ─── Helper ──────────────────────────────────────────────────────────────────
function validate(schema, data) {
    const result = schema.safeParse(data);
    if (!result.success) {
        const msg = result.error.errors.map((e) => `${e.path.join('.')}: ${e.message}`).join('; ');
        return { data: null, errors: msg };
    }
    return { data: result.data, errors: null };
}
//# sourceMappingURL=index.js.map