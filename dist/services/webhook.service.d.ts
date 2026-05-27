export declare function verifyWebhookSignature(payload: string, signature: string): boolean;
export declare function emitWebhook(eventName: string, payload: unknown): Promise<void>;
export declare const WEBHOOK_EVENTS: {
    RFQ_CREATED: string;
    RFQ_SENT: string;
    RFQ_APPROVED: string;
    QUOTATION_SUBMITTED: string;
    QUOTATION_SELECTED: string;
    PO_CREATED: string;
    PO_SENT: string;
    PO_ACKNOWLEDGED: string;
    PO_GRN_RECEIVED: string;
    VENDOR_APPROVED: string;
    VENDOR_REJECTED: string;
    ERP_PO_SYNCED: string;
    INVOICE_SYNCED: string;
    INVOICE_APPROVED: string;
};
//# sourceMappingURL=webhook.service.d.ts.map