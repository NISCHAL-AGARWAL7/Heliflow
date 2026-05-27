/**
 * SYSPRO-shaped mock database
 *
 * Field names mirror SYSPRO business objects (ApSupplier, PorMasterHdr, ApInvoice, InvMaster)
 * so switching SYSPRO_DATA_MODE=live only changes the connector — not Heliflow mappings.
 */
export interface SysproSupplier {
    Supplier: string;
    SupplierName: string;
    Email: string;
    Telephone?: string;
    Currency?: string;
    PaymentTerms?: string;
    OnHold?: string;
}
export interface SysproStockItem {
    StockCode: string;
    Description: string;
    UnitOfMeasure: string;
    ProductClass?: string;
}
export interface SysproPoLine {
    LineNumber: number;
    StockCode: string;
    Description: string;
    OrderQty: number;
    Price: number;
    Unit?: string;
}
export interface SysproPurchaseOrder {
    PurchaseOrder: string;
    Supplier: string;
    SupplierName: string;
    OrderDate: string;
    TotalValue: number;
    Currency: string;
    Status: string;
    PaymentTerms?: string;
    Lines: SysproPoLine[];
}
export interface SysproInvoice {
    Invoice: string;
    PurchaseOrder: string;
    Supplier: string;
    InvoiceValue: number;
    Currency: string;
    Status: string;
    DueDate: string;
    PaidDate?: string;
    DocumentUrl?: string;
}
export interface SysproDocument {
    Id: string;
    FileName: string;
    Description: string;
    DocumentType: string;
    Url: string;
    CreatedDate: string;
    ReferenceId: string;
}
export interface SysproMockDatabase {
    companyId: string;
    suppliers: SysproSupplier[];
    stockItems: SysproStockItem[];
    purchaseOrders: SysproPurchaseOrder[];
    invoices: SysproInvoice[];
    documents: SysproDocument[];
}
export declare function getSysproMockDb(): SysproMockDatabase;
export declare function findSupplier(code: string): SysproSupplier | undefined;
export declare function findPurchaseOrder(poNumber: string): SysproPurchaseOrder | undefined;
//# sourceMappingURL=mock-db.d.ts.map