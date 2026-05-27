import { Request } from 'express';
export interface AuthUser {
    id: number;
    username: string;
    email: string;
    fullName: string;
    companyCode: string;
    roles: string[];
}
export interface AuthVendor {
    id: number;
    email: string;
    name: string;
}
export interface AuthRequest extends Request {
    user?: AuthUser;
    vendor?: AuthVendor;
}
export interface ApiResponse<T = unknown> {
    success: boolean;
    data?: T;
    message?: string;
    error?: string;
    code?: string;
}
export interface PaginationQuery {
    page?: number;
    limit?: number;
}
export interface ERPConnector {
    name: string;
    isEnabled(): boolean;
    createPurchaseOrder(po: ERPPurchaseOrder): Promise<ERPResult>;
    getPurchaseOrder(poNumber: string): Promise<ERPPurchaseOrder | null>;
    getInvoices(vendorCode: string): Promise<ERPInvoice[]>;
    getDocuments(referenceId: string): Promise<ERPDocument[]>;
    syncVendor(vendor: ERPVendor): Promise<ERPResult>;
    postApprovedInvoice(invoice: ERPInvoicePost): Promise<ERPResult & {
        erpRef?: string;
    }>;
    healthCheck(): Promise<boolean>;
}
export interface ERPPurchaseOrder {
    poNumber: string;
    vendorCode: string;
    vendorName: string;
    vendorEmail: string;
    totalAmount: number;
    currency?: string;
    lineItems: ERPLineItem[];
    deliveryDate?: string;
    paymentTerms?: string;
    notes?: string;
}
export interface ERPLineItem {
    lineNumber: number;
    itemCode?: string;
    description: string;
    quantity: number;
    unit?: string;
    unitPrice: number;
    totalPrice: number;
}
export interface ERPInvoice {
    invoiceNumber: string;
    poNumber: string;
    vendorCode: string;
    amount: number;
    currency: string;
    status: string;
    dueDate?: string;
    paidDate?: string;
    documentUrl?: string;
}
export interface ERPDocument {
    id: string;
    name: string;
    type: string;
    url: string;
    createdAt: string;
}
export interface ERPVendor {
    vendorCode: string;
    name: string;
    email: string;
    phone?: string;
    address?: string;
}
export interface ERPResult {
    success: boolean;
    referenceId?: string;
    externalId?: string;
    message?: string;
    error?: string;
    rawResponse?: unknown;
}
export interface WebhookEvent {
    id: string;
    event: string;
    payload: unknown;
    timestamp: string;
    signature?: string;
}
export type ERPProvider = 'syspro' | 'epicor' | 'acumatica' | 'none';
export interface ERPInvoicePost {
    invoiceNumber: string;
    poNumber: string;
    erpPoId: string;
    vendorCode: string;
    amount: number;
    currency: string;
}
export interface SSEClient {
    userId: number;
    res: import('express').Response;
    connectedAt: Date;
}
//# sourceMappingURL=index.d.ts.map