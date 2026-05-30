import { z } from 'zod';
export declare const loginSchema: z.ZodObject<{
    username: z.ZodString;
    password: z.ZodString;
}, "strip", z.ZodTypeAny, {
    username: string;
    password: string;
}, {
    username: string;
    password: string;
}>;
export declare const registerSchema: z.ZodObject<{
    username: z.ZodString;
    email: z.ZodString;
    password: z.ZodString;
    fullName: z.ZodString;
    companyCode: z.ZodString;
    department: z.ZodOptional<z.ZodString>;
    phone: z.ZodOptional<z.ZodString>;
    roleName: z.ZodString;
}, "strip", z.ZodTypeAny, {
    username: string;
    password: string;
    email: string;
    fullName: string;
    companyCode: string;
    roleName: string;
    department?: string | undefined;
    phone?: string | undefined;
}, {
    username: string;
    password: string;
    email: string;
    fullName: string;
    companyCode: string;
    roleName: string;
    department?: string | undefined;
    phone?: string | undefined;
}>;
export declare const createRFQSchema: z.ZodObject<{
    title: z.ZodString;
    description: z.ZodOptional<z.ZodString>;
    priority: z.ZodDefault<z.ZodOptional<z.ZodEnum<["Low", "Medium", "High", "Critical"]>>>;
    department: z.ZodOptional<z.ZodString>;
    closingDate: z.ZodOptional<z.ZodString>;
    currency: z.ZodDefault<z.ZodOptional<z.ZodEnum<["INR", "USD", "EUR"]>>>;
    items: z.ZodArray<z.ZodObject<{
        itemName: z.ZodString;
        description: z.ZodOptional<z.ZodString>;
        quantity: z.ZodNumber;
        unit: z.ZodOptional<z.ZodString>;
        expectedDate: z.ZodOptional<z.ZodString>;
    }, "strip", z.ZodTypeAny, {
        itemName: string;
        quantity: number;
        description?: string | undefined;
        unit?: string | undefined;
        expectedDate?: string | undefined;
    }, {
        itemName: string;
        quantity: number;
        description?: string | undefined;
        unit?: string | undefined;
        expectedDate?: string | undefined;
    }>, "many">;
    vendorIds: z.ZodOptional<z.ZodArray<z.ZodNumber, "many">>;
}, "strip", z.ZodTypeAny, {
    title: string;
    priority: "Low" | "Medium" | "High" | "Critical";
    currency: "INR" | "USD" | "EUR";
    items: {
        itemName: string;
        quantity: number;
        description?: string | undefined;
        unit?: string | undefined;
        expectedDate?: string | undefined;
    }[];
    department?: string | undefined;
    description?: string | undefined;
    closingDate?: string | undefined;
    vendorIds?: number[] | undefined;
}, {
    title: string;
    items: {
        itemName: string;
        quantity: number;
        description?: string | undefined;
        unit?: string | undefined;
        expectedDate?: string | undefined;
    }[];
    department?: string | undefined;
    description?: string | undefined;
    priority?: "Low" | "Medium" | "High" | "Critical" | undefined;
    closingDate?: string | undefined;
    currency?: "INR" | "USD" | "EUR" | undefined;
    vendorIds?: number[] | undefined;
}>;
export declare const updateRFQSchema: z.ZodObject<{
    title: z.ZodOptional<z.ZodString>;
    description: z.ZodOptional<z.ZodString>;
    priority: z.ZodOptional<z.ZodEnum<["Low", "Medium", "High", "Critical"]>>;
    department: z.ZodOptional<z.ZodString>;
    closingDate: z.ZodOptional<z.ZodString>;
    currency: z.ZodOptional<z.ZodEnum<["INR", "USD", "EUR"]>>;
    items: z.ZodOptional<z.ZodArray<z.ZodObject<{
        id: z.ZodOptional<z.ZodNumber>;
        itemName: z.ZodString;
        description: z.ZodOptional<z.ZodString>;
        quantity: z.ZodNumber;
        unit: z.ZodOptional<z.ZodString>;
        expectedDate: z.ZodOptional<z.ZodString>;
    }, "strip", z.ZodTypeAny, {
        itemName: string;
        quantity: number;
        description?: string | undefined;
        unit?: string | undefined;
        expectedDate?: string | undefined;
        id?: number | undefined;
    }, {
        itemName: string;
        quantity: number;
        description?: string | undefined;
        unit?: string | undefined;
        expectedDate?: string | undefined;
        id?: number | undefined;
    }>, "many">>;
}, "strip", z.ZodTypeAny, {
    department?: string | undefined;
    title?: string | undefined;
    description?: string | undefined;
    priority?: "Low" | "Medium" | "High" | "Critical" | undefined;
    closingDate?: string | undefined;
    currency?: "INR" | "USD" | "EUR" | undefined;
    items?: {
        itemName: string;
        quantity: number;
        description?: string | undefined;
        unit?: string | undefined;
        expectedDate?: string | undefined;
        id?: number | undefined;
    }[] | undefined;
}, {
    department?: string | undefined;
    title?: string | undefined;
    description?: string | undefined;
    priority?: "Low" | "Medium" | "High" | "Critical" | undefined;
    closingDate?: string | undefined;
    currency?: "INR" | "USD" | "EUR" | undefined;
    items?: {
        itemName: string;
        quantity: number;
        description?: string | undefined;
        unit?: string | undefined;
        expectedDate?: string | undefined;
        id?: number | undefined;
    }[] | undefined;
}>;
export declare const addVendorsSchema: z.ZodObject<{
    vendorIds: z.ZodArray<z.ZodNumber, "many">;
}, "strip", z.ZodTypeAny, {
    vendorIds: number[];
}, {
    vendorIds: number[];
}>;
export declare const rfqFilterSchema: z.ZodObject<{
    status: z.ZodOptional<z.ZodString>;
    from: z.ZodOptional<z.ZodString>;
    to: z.ZodOptional<z.ZodString>;
    page: z.ZodOptional<z.ZodString>;
    limit: z.ZodOptional<z.ZodString>;
    search: z.ZodOptional<z.ZodString>;
}, "strip", z.ZodTypeAny, {
    search?: string | undefined;
    limit?: string | undefined;
    page?: string | undefined;
    status?: string | undefined;
    from?: string | undefined;
    to?: string | undefined;
}, {
    search?: string | undefined;
    limit?: string | undefined;
    page?: string | undefined;
    status?: string | undefined;
    from?: string | undefined;
    to?: string | undefined;
}>;
export declare const submitQuotationSchema: z.ZodObject<{
    totalPrice: z.ZodNumber;
    leadTimeDays: z.ZodOptional<z.ZodNumber>;
    paymentTerms: z.ZodOptional<z.ZodString>;
    items: z.ZodArray<z.ZodObject<{
        rfqItemId: z.ZodNumber;
        unitPrice: z.ZodNumber;
        totalPrice: z.ZodNumber;
    }, "strip", z.ZodTypeAny, {
        totalPrice: number;
        rfqItemId: number;
        unitPrice: number;
    }, {
        totalPrice: number;
        rfqItemId: number;
        unitPrice: number;
    }>, "many">;
}, "strip", z.ZodTypeAny, {
    items: {
        totalPrice: number;
        rfqItemId: number;
        unitPrice: number;
    }[];
    totalPrice: number;
    leadTimeDays?: number | undefined;
    paymentTerms?: string | undefined;
}, {
    items: {
        totalPrice: number;
        rfqItemId: number;
        unitPrice: number;
    }[];
    totalPrice: number;
    leadTimeDays?: number | undefined;
    paymentTerms?: string | undefined;
}>;
export declare const selectQuotationSchema: z.ZodObject<{
    quotationId: z.ZodNumber;
}, "strip", z.ZodTypeAny, {
    quotationId: number;
}, {
    quotationId: number;
}>;
export declare const createPOSchema: z.ZodObject<{
    rfqId: z.ZodNumber;
    ccVendorIds: z.ZodOptional<z.ZodArray<z.ZodNumber, "many">>;
    notes: z.ZodOptional<z.ZodString>;
}, "strip", z.ZodTypeAny, {
    rfqId: number;
    ccVendorIds?: number[] | undefined;
    notes?: string | undefined;
}, {
    rfqId: number;
    ccVendorIds?: number[] | undefined;
    notes?: string | undefined;
}>;
export declare const updatePOStatusSchema: z.ZodObject<{
    status: z.ZodEnum<["DRAFT", "PENDING_APPROVAL", "APPROVED", "SENT_TO_VENDOR", "ACKNOWLEDGED", "GRN_RECEIVED", "INVOICED", "CLOSED", "CANCELLED"]>;
}, "strip", z.ZodTypeAny, {
    status: "DRAFT" | "PENDING_APPROVAL" | "APPROVED" | "SENT_TO_VENDOR" | "ACKNOWLEDGED" | "GRN_RECEIVED" | "INVOICED" | "CLOSED" | "CANCELLED";
}, {
    status: "DRAFT" | "PENDING_APPROVAL" | "APPROVED" | "SENT_TO_VENDOR" | "ACKNOWLEDGED" | "GRN_RECEIVED" | "INVOICED" | "CLOSED" | "CANCELLED";
}>;
export declare const createPaymentSchema: z.ZodEffects<z.ZodObject<{
    invoiceId: z.ZodOptional<z.ZodNumber>;
    vendorId: z.ZodOptional<z.ZodNumber>;
    vendorName: z.ZodOptional<z.ZodString>;
    invoiceRef: z.ZodOptional<z.ZodString>;
    amount: z.ZodNumber;
    currency: z.ZodDefault<z.ZodOptional<z.ZodEnum<["INR", "USD", "EUR"]>>>;
    method: z.ZodDefault<z.ZodOptional<z.ZodString>>;
    scheduledAt: z.ZodOptional<z.ZodString>;
    comments: z.ZodOptional<z.ZodString>;
}, "strip", z.ZodTypeAny, {
    currency: "INR" | "USD" | "EUR";
    amount: number;
    method: string;
    invoiceId?: number | undefined;
    vendorId?: number | undefined;
    vendorName?: string | undefined;
    invoiceRef?: string | undefined;
    scheduledAt?: string | undefined;
    comments?: string | undefined;
}, {
    amount: number;
    currency?: "INR" | "USD" | "EUR" | undefined;
    invoiceId?: number | undefined;
    vendorId?: number | undefined;
    vendorName?: string | undefined;
    invoiceRef?: string | undefined;
    method?: string | undefined;
    scheduledAt?: string | undefined;
    comments?: string | undefined;
}>, {
    currency: "INR" | "USD" | "EUR";
    amount: number;
    method: string;
    invoiceId?: number | undefined;
    vendorId?: number | undefined;
    vendorName?: string | undefined;
    invoiceRef?: string | undefined;
    scheduledAt?: string | undefined;
    comments?: string | undefined;
}, {
    amount: number;
    currency?: "INR" | "USD" | "EUR" | undefined;
    invoiceId?: number | undefined;
    vendorId?: number | undefined;
    vendorName?: string | undefined;
    invoiceRef?: string | undefined;
    method?: string | undefined;
    scheduledAt?: string | undefined;
    comments?: string | undefined;
}>;
export declare const updatePaymentStatusSchema: z.ZodObject<{
    status: z.ZodEnum<["PENDING_APPROVAL", "APPROVED", "PROCESSING", "COMPLETED", "FAILED", "CANCELLED"]>;
    comments: z.ZodOptional<z.ZodString>;
}, "strip", z.ZodTypeAny, {
    status: "PENDING_APPROVAL" | "APPROVED" | "CANCELLED" | "PROCESSING" | "COMPLETED" | "FAILED";
    comments?: string | undefined;
}, {
    status: "PENDING_APPROVAL" | "APPROVED" | "CANCELLED" | "PROCESSING" | "COMPLETED" | "FAILED";
    comments?: string | undefined;
}>;
export declare const createSalesOrderSchema: z.ZodObject<{
    soNumber: z.ZodOptional<z.ZodString>;
    customerName: z.ZodString;
    customerEmail: z.ZodOptional<z.ZodString>;
    amount: z.ZodNumber;
    currency: z.ZodDefault<z.ZodOptional<z.ZodEnum<["INR", "USD", "EUR"]>>>;
    orderDate: z.ZodOptional<z.ZodString>;
    expectedShipDate: z.ZodOptional<z.ZodString>;
    comments: z.ZodOptional<z.ZodString>;
}, "strip", z.ZodTypeAny, {
    currency: "INR" | "USD" | "EUR";
    amount: number;
    customerName: string;
    comments?: string | undefined;
    soNumber?: string | undefined;
    customerEmail?: string | undefined;
    orderDate?: string | undefined;
    expectedShipDate?: string | undefined;
}, {
    amount: number;
    customerName: string;
    currency?: "INR" | "USD" | "EUR" | undefined;
    comments?: string | undefined;
    soNumber?: string | undefined;
    customerEmail?: string | undefined;
    orderDate?: string | undefined;
    expectedShipDate?: string | undefined;
}>;
export declare const updateSalesOrderStatusSchema: z.ZodObject<{
    status: z.ZodEnum<["PENDING_APPROVAL", "APPROVED", "CONFIRMED", "SHIPPED", "DELIVERED", "CANCELLED", "REJECTED"]>;
    comments: z.ZodOptional<z.ZodString>;
}, "strip", z.ZodTypeAny, {
    status: "PENDING_APPROVAL" | "APPROVED" | "CANCELLED" | "CONFIRMED" | "SHIPPED" | "DELIVERED" | "REJECTED";
    comments?: string | undefined;
}, {
    status: "PENDING_APPROVAL" | "APPROVED" | "CANCELLED" | "CONFIRMED" | "SHIPPED" | "DELIVERED" | "REJECTED";
    comments?: string | undefined;
}>;
export declare const createVendorSchema: z.ZodObject<{
    name: z.ZodString;
    email: z.ZodString;
    phone: z.ZodOptional<z.ZodString>;
    contactPerson: z.ZodOptional<z.ZodString>;
    category: z.ZodOptional<z.ZodString>;
    location: z.ZodOptional<z.ZodString>;
    website: z.ZodOptional<z.ZodString>;
    address: z.ZodOptional<z.ZodString>;
}, "strip", z.ZodTypeAny, {
    email: string;
    name: string;
    phone?: string | undefined;
    contactPerson?: string | undefined;
    category?: string | undefined;
    location?: string | undefined;
    website?: string | undefined;
    address?: string | undefined;
}, {
    email: string;
    name: string;
    phone?: string | undefined;
    contactPerson?: string | undefined;
    category?: string | undefined;
    location?: string | undefined;
    website?: string | undefined;
    address?: string | undefined;
}>;
export declare const updateVendorSchema: z.ZodEffects<z.ZodObject<{
    name: z.ZodOptional<z.ZodString>;
    email: z.ZodOptional<z.ZodString>;
    phone: z.ZodOptional<z.ZodString>;
    contactPerson: z.ZodOptional<z.ZodString>;
    category: z.ZodOptional<z.ZodString>;
    location: z.ZodOptional<z.ZodString>;
    website: z.ZodOptional<z.ZodString>;
    isActive: z.ZodOptional<z.ZodBoolean>;
}, "strip", z.ZodTypeAny, {
    email?: string | undefined;
    phone?: string | undefined;
    name?: string | undefined;
    contactPerson?: string | undefined;
    category?: string | undefined;
    location?: string | undefined;
    website?: string | undefined;
    isActive?: boolean | undefined;
}, {
    email?: string | undefined;
    phone?: string | undefined;
    name?: string | undefined;
    contactPerson?: string | undefined;
    category?: string | undefined;
    location?: string | undefined;
    website?: string | undefined;
    isActive?: boolean | undefined;
}>, {
    email?: string | undefined;
    phone?: string | undefined;
    name?: string | undefined;
    contactPerson?: string | undefined;
    category?: string | undefined;
    location?: string | undefined;
    website?: string | undefined;
    isActive?: boolean | undefined;
}, {
    email?: string | undefined;
    phone?: string | undefined;
    name?: string | undefined;
    contactPerson?: string | undefined;
    category?: string | undefined;
    location?: string | undefined;
    website?: string | undefined;
    isActive?: boolean | undefined;
}>;
export declare const onboardingInvitationSchema: z.ZodObject<{
    companyName: z.ZodString;
    contactEmail: z.ZodString;
    contactPerson: z.ZodOptional<z.ZodString>;
    notes: z.ZodOptional<z.ZodString>;
    items: z.ZodOptional<z.ZodArray<z.ZodObject<{
        itemCode: z.ZodString;
        itemName: z.ZodString;
    }, "strip", z.ZodTypeAny, {
        itemName: string;
        itemCode: string;
    }, {
        itemName: string;
        itemCode: string;
    }>, "many">>;
}, "strip", z.ZodTypeAny, {
    companyName: string;
    contactEmail: string;
    items?: {
        itemName: string;
        itemCode: string;
    }[] | undefined;
    notes?: string | undefined;
    contactPerson?: string | undefined;
}, {
    companyName: string;
    contactEmail: string;
    items?: {
        itemName: string;
        itemCode: string;
    }[] | undefined;
    notes?: string | undefined;
    contactPerson?: string | undefined;
}>;
export declare const approveVendorSchema: z.ZodObject<{
    notes: z.ZodOptional<z.ZodString>;
}, "strip", z.ZodTypeAny, {
    notes?: string | undefined;
}, {
    notes?: string | undefined;
}>;
export declare const rejectVendorSchema: z.ZodObject<{
    reason: z.ZodString;
}, "strip", z.ZodTypeAny, {
    reason: string;
}, {
    reason: string;
}>;
export declare const vendorCredentialsSchema: z.ZodObject<{
    password: z.ZodString;
}, "strip", z.ZodTypeAny, {
    password: string;
}, {
    password: string;
}>;
export declare const vendorPasswordSetupSchema: z.ZodEffects<z.ZodObject<{
    token: z.ZodString;
    password: z.ZodString;
    confirmPassword: z.ZodString;
}, "strip", z.ZodTypeAny, {
    password: string;
    token: string;
    confirmPassword: string;
}, {
    password: string;
    token: string;
    confirmPassword: string;
}>, {
    password: string;
    token: string;
    confirmPassword: string;
}, {
    password: string;
    token: string;
    confirmPassword: string;
}>;
export declare const vendorChangePasswordSchema: z.ZodEffects<z.ZodObject<{
    currentPassword: z.ZodString;
    newPassword: z.ZodString;
    confirmPassword: z.ZodString;
}, "strip", z.ZodTypeAny, {
    confirmPassword: string;
    currentPassword: string;
    newPassword: string;
}, {
    confirmPassword: string;
    currentPassword: string;
    newPassword: string;
}>, {
    confirmPassword: string;
    currentPassword: string;
    newPassword: string;
}, {
    confirmPassword: string;
    currentPassword: string;
    newPassword: string;
}>;
export declare const userChangePasswordSchema: z.ZodEffects<z.ZodObject<{
    currentPassword: z.ZodString;
    newPassword: z.ZodString;
    confirmPassword: z.ZodString;
}, "strip", z.ZodTypeAny, {
    confirmPassword: string;
    currentPassword: string;
    newPassword: string;
}, {
    confirmPassword: string;
    currentPassword: string;
    newPassword: string;
}>, {
    confirmPassword: string;
    currentPassword: string;
    newPassword: string;
}, {
    confirmPassword: string;
    currentPassword: string;
    newPassword: string;
}>;
export declare const updateMyProfileSchema: z.ZodObject<{
    phone: z.ZodOptional<z.ZodString>;
    department: z.ZodOptional<z.ZodString>;
}, "strip", z.ZodTypeAny, {
    department?: string | undefined;
    phone?: string | undefined;
}, {
    department?: string | undefined;
    phone?: string | undefined;
}>;
export declare const bulkVendorRowSchema: z.ZodObject<{
    name: z.ZodString;
    email: z.ZodString;
    phone: z.ZodOptional<z.ZodString>;
    address: z.ZodOptional<z.ZodString>;
}, "strip", z.ZodTypeAny, {
    email: string;
    name: string;
    phone?: string | undefined;
    address?: string | undefined;
}, {
    email: string;
    name: string;
    phone?: string | undefined;
    address?: string | undefined;
}>;
export declare const orderFeedbackSchema: z.ZodObject<{
    vendorId: z.ZodNumber;
    quality: z.ZodNumber;
    deliveryOnTime: z.ZodBoolean;
    priceRating: z.ZodNumber;
}, "strip", z.ZodTypeAny, {
    vendorId: number;
    quality: number;
    deliveryOnTime: boolean;
    priceRating: number;
}, {
    vendorId: number;
    quality: number;
    deliveryOnTime: boolean;
    priceRating: number;
}>;
export declare const updateQuotationStatusSchema: z.ZodObject<{
    status: z.ZodEnum<["SUBMITTED", "UNDER_REVIEW", "SHORTLISTED", "ACCEPTED", "REJECTED"]>;
}, "strip", z.ZodTypeAny, {
    status: "REJECTED" | "SUBMITTED" | "UNDER_REVIEW" | "SHORTLISTED" | "ACCEPTED";
}, {
    status: "REJECTED" | "SUBMITTED" | "UNDER_REVIEW" | "SHORTLISTED" | "ACCEPTED";
}>;
export declare const createApprovalLevelSchema: z.ZodObject<{
    module: z.ZodString;
    requiredRole: z.ZodString;
    timeLimitHours: z.ZodDefault<z.ZodOptional<z.ZodNumber>>;
}, "strip", z.ZodTypeAny, {
    module: string;
    requiredRole: string;
    timeLimitHours: number;
}, {
    module: string;
    requiredRole: string;
    timeLimitHours?: number | undefined;
}>;
export declare const updateApprovalLevelSchema: z.ZodObject<{
    requiredRole: z.ZodOptional<z.ZodString>;
    timeLimitHours: z.ZodOptional<z.ZodNumber>;
}, "strip", z.ZodTypeAny, {
    requiredRole?: string | undefined;
    timeLimitHours?: number | undefined;
}, {
    requiredRole?: string | undefined;
    timeLimitHours?: number | undefined;
}>;
export type ValidationResult<T> = {
    ok: true;
    data: T;
} | {
    ok: false;
    errors: string;
};
export declare function validate<T>(schema: z.ZodSchema<T>, data: unknown): ValidationResult<T>;
//# sourceMappingURL=index.d.ts.map