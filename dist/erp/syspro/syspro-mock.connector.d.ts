import { ERPConnector, ERPPurchaseOrder, ERPInvoice, ERPDocument, ERPVendor, ERPResult, ERPInvoicePost } from '../../types';
/**
 * SYSPRO connector backed by in-memory mock DB (SYSPRO field names).
 * Enabled when ACTIVE_ERP=syspro and SYSPRO_DATA_MODE=mock.
 */
export declare class SYSPROMockConnector implements ERPConnector {
    name: string;
    isEnabled(): boolean;
    healthCheck(): Promise<boolean>;
    createPurchaseOrder(po: ERPPurchaseOrder): Promise<ERPResult>;
    getPurchaseOrder(poNumber: string): Promise<ERPPurchaseOrder | null>;
    getInvoices(vendorCode: string): Promise<ERPInvoice[]>;
    getDocuments(referenceId: string): Promise<ERPDocument[]>;
    syncVendor(vendor: ERPVendor): Promise<ERPResult>;
    postApprovedInvoice(invoice: ERPInvoicePost): Promise<ERPResult & {
        erpRef?: string;
    }>;
}
//# sourceMappingURL=syspro-mock.connector.d.ts.map