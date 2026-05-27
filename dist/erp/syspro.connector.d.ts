import { ERPConnector, ERPPurchaseOrder, ERPInvoice, ERPDocument, ERPVendor, ERPResult, ERPInvoicePost } from '../types';
/**
 * SYSPRO ERP Connector
 * Uses SYSPRO WCF REST Service (e-net solutions)
 * Docs: https://syspro.com/integrations
 */
export declare class SYSPROConnector implements ERPConnector {
    name: string;
    private client;
    private sessionKey;
    constructor();
    isEnabled(): boolean;
    private ensureSession;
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
//# sourceMappingURL=syspro.connector.d.ts.map