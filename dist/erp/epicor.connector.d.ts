import { ERPConnector, ERPPurchaseOrder, ERPInvoice, ERPDocument, ERPVendor, ERPResult, ERPInvoicePost } from '../types';
/**
 * Epicor ERP Connector
 * Uses Epicor REST API v1 (BPM/BAQ endpoints)
 * Docs: https://epicor.com/api/v1
 */
export declare class EpicorConnector implements ERPConnector {
    name: string;
    private client;
    constructor();
    isEnabled(): boolean;
    private get company();
    private get plant();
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
//# sourceMappingURL=epicor.connector.d.ts.map