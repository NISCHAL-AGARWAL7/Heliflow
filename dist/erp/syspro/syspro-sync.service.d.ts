export interface SysproSyncResult {
    erp: string;
    dataMode: string;
    vendors: {
        created: number;
        updated: number;
    };
    purchaseOrders: {
        created: number;
        updated: number;
    };
    invoices: {
        created: number;
        updated: number;
    };
    rfqId?: number;
}
/**
 * Pull SYSPRO mock (or live) master data into Heliflow PostgreSQL.
 * Frontend reads Heliflow API; ERP remains source of truth for PO/invoice/vendor codes.
 */
export declare function syncSysproToHeliflow(): Promise<SysproSyncResult>;
//# sourceMappingURL=syspro-sync.service.d.ts.map