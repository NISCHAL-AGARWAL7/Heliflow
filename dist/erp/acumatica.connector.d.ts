import { ERPConnector, ERPPurchaseOrder, ERPInvoice, ERPDocument, ERPVendor, ERPResult, ERPInvoicePost } from '../types';
/**
 * Acumatica ERP Connector
 * Uses Acumatica REST Contract-Based API
 * Docs: https://help.acumatica.com
 */
export declare class AcumaticaConnector implements ERPConnector {
    name: string;
    private client;
    private cookieJar;
    constructor();
    isEnabled(): boolean;
    private ensureAuth;
    createPurchaseOrder(po: ERPPurchaseOrder): Promise<ERPResult>;
    getPurchaseOrder(poNumber: string): Promise<ERPPurchaseOrder | null>;
    getInvoices(vendorCode: string): Promise<ERPInvoice[]>;
    getDocuments(referenceId: string): Promise<ERPDocument[]>;
    syncVendor(vendor: ERPVendor): Promise<ERPResult>;
    healthCheck(): Promise<boolean>;
    postApprovedInvoice(invoice: ERPInvoicePost): Promise<ERPResult & {
        erpRef?: string;
    }>;
    logout(): Promise<void>;
}
//# sourceMappingURL=acumatica.connector.d.ts.map