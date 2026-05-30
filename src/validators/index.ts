import { z } from 'zod';

// ─── Auth ───────────────────────────────────────────────────────────────────
export const loginSchema = z.object({
  username: z.string().min(1, 'Username is required'),
  password: z.string().min(1),
});

export const registerSchema = z.object({
  username: z.string().min(2).max(100),
  email: z.string().email(),
  password: z.string().min(6),
  fullName: z.string().min(2).max(200),
  companyCode: z.string().min(1).max(20),
  department: z.string().optional(),
  phone: z.string().optional(),
  roleName: z.string().min(1),
});

// ─── RFQ ────────────────────────────────────────────────────────────────────
export const createRFQSchema = z.object({
  title: z.string().min(3).max(200),
  description: z.string().optional(),
  priority: z.enum(['Low', 'Medium', 'High', 'Critical']).optional().default('Medium'),
  department: z.string().optional(),
  closingDate: z.string().optional(),
  currency: z.enum(['INR', 'USD', 'EUR']).optional().default('INR'),
  items: z.array(z.object({
    itemName: z.string().min(1),
    description: z.string().optional(),
    quantity: z.number().int().positive(),
    unit: z.string().optional(),
    expectedDate: z.string().optional(),
  })).min(1, 'At least one item required'),
  vendorIds: z.array(z.number().int().positive()).optional(),
});

export const updateRFQSchema = z.object({
  title: z.string().min(3).max(200).optional(),
  description: z.string().optional(),
  priority: z.enum(['Low', 'Medium', 'High', 'Critical']).optional(),
  department: z.string().optional(),
  closingDate: z.string().optional(),
  currency: z.enum(['INR', 'USD', 'EUR']).optional(),
  items: z.array(z.object({
    id: z.number().int().positive().optional(),
    itemName: z.string().min(1),
    description: z.string().optional(),
    quantity: z.number().int().positive(),
    unit: z.string().optional(),
    expectedDate: z.string().optional(),
  })).optional(),
});

export const addVendorsSchema = z.object({
  vendorIds: z.array(z.number().int().positive()).min(1),
});

export const rfqFilterSchema = z.object({
  status: z.string().optional(),
  from: z.string().optional(),
  to: z.string().optional(),
  page: z.string().optional(),
  limit: z.string().optional(),
  search: z.string().optional(),
});

// ─── Quotation ──────────────────────────────────────────────────────────────
export const submitQuotationSchema = z.object({
  totalPrice: z.number().positive(),
  leadTimeDays: z.number().int().positive().optional(),
  paymentTerms: z.string().optional(),
  items: z.array(z.object({
    rfqItemId: z.number().int().positive(),
    unitPrice: z.number().positive(),
    totalPrice: z.number().positive(),
  })).min(1),
});

export const selectQuotationSchema = z.object({
  quotationId: z.number().int().positive(),
});

// ─── Purchase Order ─────────────────────────────────────────────────────────
export const createPOSchema = z.object({
  rfqId: z.number().int().positive(),
  ccVendorIds: z.array(z.number().int().positive()).optional(),
  notes: z.string().optional(),
});

export const updatePOStatusSchema = z.object({
  status: z.enum([
    'DRAFT', 'PENDING_APPROVAL', 'APPROVED', 'SENT_TO_VENDOR',
    'ACKNOWLEDGED', 'GRN_RECEIVED', 'INVOICED', 'CLOSED', 'CANCELLED',
  ]),
});

// ─── Payments ───────────────────────────────────────────────────────────────
export const createPaymentSchema = z.object({
  invoiceId: z.number().int().positive().optional(),
  vendorId: z.number().int().positive().optional(),
  vendorName: z.string().min(2).max(200).optional(),
  invoiceRef: z.string().max(100).optional(),
  amount: z.number().positive(),
  currency: z.enum(['INR', 'USD', 'EUR']).optional().default('INR'),
  method: z.string().min(2).max(30).optional().default('NEFT'),
  scheduledAt: z.string().optional(),
  comments: z.string().optional(),
}).refine((d) => d.invoiceId || d.vendorId || d.vendorName, {
  message: 'invoiceId, vendorId, or vendorName is required',
});

export const updatePaymentStatusSchema = z.object({
  status: z.enum(['PENDING_APPROVAL', 'APPROVED', 'PROCESSING', 'COMPLETED', 'FAILED', 'CANCELLED']),
  comments: z.string().optional(),
});

// ─── Sales Orders ───────────────────────────────────────────────────────────
export const createSalesOrderSchema = z.object({
  soNumber: z.string().min(2).max(50).optional(),
  customerName: z.string().min(2).max(200),
  customerEmail: z.string().email().optional(),
  amount: z.number().positive(),
  currency: z.enum(['INR', 'USD', 'EUR']).optional().default('INR'),
  orderDate: z.string().optional(),
  expectedShipDate: z.string().optional(),
  comments: z.string().optional(),
});

export const updateSalesOrderStatusSchema = z.object({
  status: z.enum(['PENDING_APPROVAL', 'APPROVED', 'CONFIRMED', 'SHIPPED', 'DELIVERED', 'CANCELLED', 'REJECTED']),
  comments: z.string().optional(),
});

// ─── Vendor ─────────────────────────────────────────────────────────────────
export const createVendorSchema = z.object({
  name: z.string().min(2).max(200),
  email: z.string().email(),
  phone: z.string().max(30).optional(),
  contactPerson: z.string().max(200).optional(),
  category: z.string().max(100).optional(),
  location: z.string().max(200).optional(),
  website: z.string().max(200).optional(),
  address: z.string().optional(),
});

export const updateVendorSchema = z
  .object({
    name: z.string().min(2).max(200).optional(),
    email: z.string().email().optional(),
    phone: z.string().max(30).optional(),
    contactPerson: z.string().max(200).optional(),
    category: z.string().max(100).optional(),
    location: z.string().max(200).optional(),
    website: z.string().max(200).optional(),
    isActive: z.boolean().optional(),
  })
  .refine((data) => Object.values(data).some((value) => value !== undefined), {
    message: 'At least one field is required',
  });

export const onboardingInvitationSchema = z.object({
  companyName: z.string().min(2).max(200),
  contactEmail: z.string().email(),
  contactPerson: z.string().max(200).optional(),
  notes: z.string().max(1000).optional(),
  items: z.array(z.object({
    itemCode: z.string().min(1).max(50),
    itemName: z.string().min(1).max(200),
  })).optional(),
});

export const approveVendorSchema = z.object({
  notes: z.string().optional(),
});

export const rejectVendorSchema = z.object({
  reason: z.string().min(5),
});

export const vendorCredentialsSchema = z.object({
  password: z
    .string()
    .min(8, 'Password must be at least 8 characters')
    .max(128, 'Password too long'),
});

export const vendorPasswordSetupSchema = z
  .object({
    token: z.string().min(1),
    password: z
      .string()
      .min(8, 'Password must be at least 8 characters')
      .max(128, 'Password too long'),
    confirmPassword: z.string().min(8),
  })
  .refine((d) => d.password === d.confirmPassword, {
    message: 'Passwords do not match',
    path: ['confirmPassword'],
  });

export const vendorChangePasswordSchema = z
  .object({
    currentPassword: z.string().min(1),
    newPassword: z
      .string()
      .min(8, 'Password must be at least 8 characters')
      .max(128, 'Password too long'),
    confirmPassword: z.string().min(8),
  })
  .refine((d) => d.newPassword === d.confirmPassword, {
    message: 'Passwords do not match',
    path: ['confirmPassword'],
  });

export const userChangePasswordSchema = vendorChangePasswordSchema;

export const updateMyProfileSchema = z.object({
  phone: z.string().max(30).optional(),
  department: z.string().max(100).optional(),
});

// ─── Bulk Import ─────────────────────────────────────────────────────────────
export const bulkVendorRowSchema = z.object({
  name: z.string().min(1),
  email: z.string().email(),
  phone: z.string().optional(),
  address: z.string().optional(),
});

// ─── Feedback ────────────────────────────────────────────────────────────────
export const orderFeedbackSchema = z.object({
  vendorId: z.number().int().positive(),
  quality: z.number().int().min(1).max(5),
  deliveryOnTime: z.boolean(),
  priceRating: z.number().int().min(1).max(5),
});

// ─── Quotation Status ───────────────────────────────────────────────────────
export const updateQuotationStatusSchema = z.object({
  status: z.enum(['SUBMITTED', 'UNDER_REVIEW', 'SHORTLISTED', 'ACCEPTED', 'REJECTED']),
});

// ─── Approval Level ─────────────────────────────────────────────────────────
export const createApprovalLevelSchema = z.object({
  module: z.string().min(1),
  requiredRole: z.string().min(1),
  timeLimitHours: z.number().int().min(1).max(168).optional().default(24),
});

export const updateApprovalLevelSchema = z.object({
  requiredRole: z.string().min(1).optional(),
  timeLimitHours: z.number().int().min(1).max(168).optional(),
});

// ─── Helper ──────────────────────────────────────────────────────────────────
export type ValidationResult<T> =
  | { ok: true; data: T }
  | { ok: false; errors: string };

export function validate<T>(schema: z.ZodSchema<T>, data: unknown): ValidationResult<T> {
  const result = schema.safeParse(data);
  if (!result.success) {
    const msg = result.error.errors.map((e) => `${e.path.join('.')}: ${e.message}`).join('; ');
    return { ok: false, errors: msg };
  }
  return { ok: true, data: result.data };
}
