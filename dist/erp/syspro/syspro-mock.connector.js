"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.SYSPROMockConnector = void 0;
const logger_1 = require("../../utils/logger");
const mock_db_1 = require("./mock-db");
/**
 * SYSPRO connector backed by in-memory mock DB (SYSPRO field names).
 * Enabled when ACTIVE_ERP=syspro and SYSPRO_DATA_MODE=mock.
 */
class SYSPROMockConnector {
    constructor() {
        this.name = 'SYSPRO (Mock DB)';
    }
    isEnabled() {
        return process.env.ACTIVE_ERP === 'syspro';
    }
    async healthCheck() {
        const db = (0, mock_db_1.getSysproMockDb)();
        return db.suppliers.length > 0;
    }
    async createPurchaseOrder(po) {
        const db = (0, mock_db_1.getSysproMockDb)();
        const exists = db.purchaseOrders.some((p) => p.PurchaseOrder === po.poNumber);
        if (exists) {
            return { success: true, referenceId: po.poNumber, message: 'PO already exists in SYSPRO mock' };
        }
        db.purchaseOrders.push({
            PurchaseOrder: po.poNumber,
            Supplier: po.vendorCode,
            SupplierName: po.vendorName,
            OrderDate: new Date().toISOString().split('T')[0],
            TotalValue: po.totalAmount,
            Currency: po.currency || 'INR',
            Status: 'Open',
            PaymentTerms: po.paymentTerms || 'NET30',
            Lines: po.lineItems.map((l, i) => ({
                LineNumber: i + 1,
                StockCode: l.itemCode || `ITEM-${i + 1}`,
                Description: l.description,
                OrderQty: l.quantity,
                Price: l.unitPrice,
                Unit: l.unit || 'EA',
            })),
        });
        logger_1.logger.info(`SYSPRO Mock: PO ${po.poNumber} created`);
        return {
            success: true,
            referenceId: po.poNumber,
            externalId: po.poNumber,
            message: `PO ${po.poNumber} created in SYSPRO mock DB`,
        };
    }
    async getPurchaseOrder(poNumber) {
        const hdr = (0, mock_db_1.findPurchaseOrder)(poNumber);
        if (!hdr)
            return null;
        const sup = (0, mock_db_1.findSupplier)(hdr.Supplier);
        return {
            poNumber: hdr.PurchaseOrder,
            vendorCode: hdr.Supplier,
            vendorName: hdr.SupplierName,
            vendorEmail: sup?.Email || '',
            totalAmount: hdr.TotalValue,
            currency: hdr.Currency,
            paymentTerms: hdr.PaymentTerms,
            lineItems: hdr.Lines.map((l) => ({
                lineNumber: l.LineNumber,
                itemCode: l.StockCode,
                description: l.Description,
                quantity: l.OrderQty,
                unitPrice: l.Price,
                totalPrice: l.OrderQty * l.Price,
                unit: l.Unit,
            })),
        };
    }
    async getInvoices(vendorCode) {
        const db = (0, mock_db_1.getSysproMockDb)();
        return db.invoices
            .filter((inv) => inv.Supplier === vendorCode)
            .map((inv) => ({
            invoiceNumber: inv.Invoice,
            poNumber: inv.PurchaseOrder,
            vendorCode: inv.Supplier,
            amount: inv.InvoiceValue,
            currency: inv.Currency,
            status: inv.Status,
            dueDate: inv.DueDate,
            paidDate: inv.PaidDate,
            documentUrl: inv.DocumentUrl,
        }));
    }
    async getDocuments(referenceId) {
        const db = (0, mock_db_1.getSysproMockDb)();
        return db.documents
            .filter((d) => d.ReferenceId === referenceId || referenceId.includes(d.ReferenceId))
            .map((d) => ({
            id: d.Id,
            name: d.FileName,
            type: d.DocumentType,
            url: d.Url,
            createdAt: d.CreatedDate,
        }));
    }
    async syncVendor(vendor) {
        const db = (0, mock_db_1.getSysproMockDb)();
        const existing = db.suppliers.find((s) => s.Supplier === vendor.vendorCode);
        if (existing) {
            existing.SupplierName = vendor.name;
            existing.Email = vendor.email;
            existing.Telephone = vendor.phone;
        }
        else {
            db.suppliers.push({
                Supplier: vendor.vendorCode,
                SupplierName: vendor.name,
                Email: vendor.email,
                Telephone: vendor.phone,
                Currency: 'INR',
                PaymentTerms: 'NET30',
                OnHold: 'N',
            });
        }
        return {
            success: true,
            referenceId: vendor.vendorCode,
            message: 'Vendor synced to SYSPRO mock DB',
        };
    }
    async postApprovedInvoice(invoice) {
        const db = (0, mock_db_1.getSysproMockDb)();
        const erpRef = `SYS-AP-${Date.now()}`;
        const existing = db.invoices.find((i) => i.Invoice === invoice.invoiceNumber);
        if (existing) {
            existing.Status = 'Posted';
        }
        else {
            db.invoices.push({
                Invoice: invoice.invoiceNumber,
                PurchaseOrder: invoice.poNumber,
                Supplier: invoice.vendorCode,
                InvoiceValue: invoice.amount,
                Currency: invoice.currency,
                Status: 'Posted',
                DueDate: new Date().toISOString().split('T')[0],
            });
        }
        logger_1.logger.info(`SYSPRO Mock: Invoice ${invoice.invoiceNumber} posted → ${erpRef}`);
        return { success: true, referenceId: erpRef, erpRef, message: 'Posted to SYSPRO mock' };
    }
}
exports.SYSPROMockConnector = SYSPROMockConnector;
//# sourceMappingURL=syspro-mock.connector.js.map