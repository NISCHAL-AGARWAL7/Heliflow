"use strict";
/**
 * SYSPRO-shaped mock database
 *
 * Field names mirror SYSPRO business objects (ApSupplier, PorMasterHdr, ApInvoice, InvMaster)
 * so switching SYSPRO_DATA_MODE=live only changes the connector — not Heliflow mappings.
 */
Object.defineProperty(exports, "__esModule", { value: true });
exports.getSysproMockDb = getSysproMockDb;
exports.findSupplier = findSupplier;
exports.findPurchaseOrder = findPurchaseOrder;
const SYSPRO_MOCK_DB = {
    companyId: process.env.SYSPRO_COMPANY_ID || 'COMP',
    suppliers: [
        {
            Supplier: 'ACME',
            SupplierName: 'Acme Tech Solutions',
            Email: 'vendor1@acmetech.com',
            Telephone: '+91-8765432100',
            Currency: 'INR',
            PaymentTerms: 'NET30',
            OnHold: 'N',
        },
        {
            Supplier: 'GSC',
            SupplierName: 'Global Supply Corp',
            Email: 'vendor2@globalsupply.com',
            Telephone: '+91-8765432101',
            Currency: 'INR',
            PaymentTerms: 'NET45',
            OnHold: 'N',
        },
        {
            Supplier: 'QPL',
            SupplierName: 'Quality Parts Ltd',
            Email: 'vendor3@qualityparts.com',
            Telephone: '+91-8765432102',
            Currency: 'INR',
            PaymentTerms: 'NET30',
            OnHold: 'N',
        },
        {
            Supplier: 'TECH',
            SupplierName: 'TechSupply Co.',
            Email: 'sales@techsupply.in',
            Telephone: '+91-98765-11100',
            Currency: 'INR',
            PaymentTerms: 'NET30',
            OnHold: 'N',
        },
    ],
    stockItems: [
        { StockCode: 'LED-6060', Description: 'LED Panel 60x60', UnitOfMeasure: 'EA', ProductClass: 'ELEC' },
        { StockCode: 'DRV-40W', Description: 'LED Driver 40W', UnitOfMeasure: 'EA', ProductClass: 'ELEC' },
        { StockCode: 'CHR-ERG', Description: 'Ergonomic Office Chair', UnitOfMeasure: 'EA', ProductClass: 'FURN' },
        { StockCode: 'SAF-HEL', Description: 'Safety Helmet ISI', UnitOfMeasure: 'EA', ProductClass: 'SAFE' },
    ],
    purchaseOrders: [
        {
            PurchaseOrder: 'PO-2025-0041',
            Supplier: 'ACME',
            SupplierName: 'Acme Tech Solutions',
            OrderDate: '2025-03-15',
            TotalValue: 410000,
            Currency: 'INR',
            Status: 'Complete',
            PaymentTerms: 'NET30',
            Lines: [
                { LineNumber: 1, StockCode: 'LED-6060', Description: 'LED Panel 60x60', OrderQty: 200, Price: 1250, Unit: 'EA' },
                { LineNumber: 2, StockCode: 'DRV-40W', Description: 'LED Driver 40W', OrderQty: 200, Price: 480, Unit: 'EA' },
            ],
        },
        {
            PurchaseOrder: 'PO-2025-0056',
            Supplier: 'GSC',
            SupplierName: 'Global Supply Corp',
            OrderDate: '2025-04-10',
            TotalValue: 805000,
            Currency: 'INR',
            Status: 'Open',
            PaymentTerms: 'NET45',
            Lines: [
                { LineNumber: 1, StockCode: 'CHR-ERG', Description: 'Ergonomic Office Chair', OrderQty: 50, Price: 8500, Unit: 'EA' },
            ],
        },
        {
            PurchaseOrder: 'PO-2025-0063',
            Supplier: 'QPL',
            SupplierName: 'Quality Parts Ltd',
            OrderDate: '2025-04-22',
            TotalValue: 885000,
            Currency: 'INR',
            Status: 'Open',
            PaymentTerms: 'NET30',
            Lines: [
                { LineNumber: 1, StockCode: 'SAF-HEL', Description: 'Safety Helmet ISI', OrderQty: 500, Price: 420, Unit: 'EA' },
            ],
        },
    ],
    invoices: [
        {
            Invoice: 'INV-2026-0065',
            PurchaseOrder: 'PO-2025-0041',
            Supplier: 'ACME',
            InvoiceValue: 320016,
            Currency: 'INR',
            Status: 'Paid',
            DueDate: '2026-04-27',
            PaidDate: '2026-04-25',
        },
        {
            Invoice: 'INV-2026-0098',
            PurchaseOrder: 'PO-2025-0056',
            Supplier: 'GSC',
            InvoiceValue: 804760,
            Currency: 'INR',
            Status: 'Open',
            DueDate: '2026-06-12',
        },
        {
            Invoice: 'INV-2026-0112',
            PurchaseOrder: 'PO-2025-0063',
            Supplier: 'QPL',
            InvoiceValue: 885000,
            Currency: 'INR',
            Status: 'Open',
            DueDate: '2026-06-09',
        },
    ],
    documents: [
        {
            Id: 'DOC-001',
            FileName: 'PO-2025-0041.pdf',
            Description: 'Purchase Order PO-2025-0041',
            DocumentType: 'PO',
            Url: '/uploads/syspro-mock/PO-2025-0041.pdf',
            CreatedDate: '2025-03-15T10:00:00Z',
            ReferenceId: 'PO-2025-0041',
        },
        {
            Id: 'DOC-002',
            FileName: 'INV-2026-0065.pdf',
            Description: 'Invoice INV-2026-0065',
            DocumentType: 'INVOICE',
            Url: '/uploads/syspro-mock/INV-2026-0065.pdf',
            CreatedDate: '2026-03-28T09:00:00Z',
            ReferenceId: 'INV-2026-0065',
        },
    ],
};
function getSysproMockDb() {
    return SYSPRO_MOCK_DB;
}
function findSupplier(code) {
    return SYSPRO_MOCK_DB.suppliers.find((s) => s.Supplier === code);
}
function findPurchaseOrder(poNumber) {
    return SYSPRO_MOCK_DB.purchaseOrders.find((p) => p.PurchaseOrder === poNumber);
}
//# sourceMappingURL=mock-db.js.map