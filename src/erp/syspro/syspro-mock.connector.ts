import { ERPConnector, ERPPurchaseOrder, ERPInvoice, ERPDocument, ERPVendor, ERPResult, ERPInvoicePost } from '../../types';
import { logger } from '../../utils/logger';
import {
  getSysproMockDb,
  findPurchaseOrder,
  findSupplier,
} from './mock-db';

/**
 * SYSPRO connector backed by in-memory mock DB (SYSPRO field names).
 * Enabled when ACTIVE_ERP=syspro and SYSPRO_DATA_MODE=mock.
 */
export class SYSPROMockConnector implements ERPConnector {
  name = 'SYSPRO (Mock DB)';

  isEnabled(): boolean {
    return process.env.ACTIVE_ERP === 'syspro';
  }

  async healthCheck(): Promise<boolean> {
    const db = getSysproMockDb();
    return db.suppliers.length > 0;
  }

  async createPurchaseOrder(po: ERPPurchaseOrder): Promise<ERPResult> {
    const db = getSysproMockDb();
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

    logger.info(`SYSPRO Mock: PO ${po.poNumber} created`);
    return {
      success: true,
      referenceId: po.poNumber,
      externalId: po.poNumber,
      message: `PO ${po.poNumber} created in SYSPRO mock DB`,
    };
  }

  async getPurchaseOrder(poNumber: string): Promise<ERPPurchaseOrder | null> {
    const hdr = findPurchaseOrder(poNumber);
    if (!hdr) return null;
    const sup = findSupplier(hdr.Supplier);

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

  async getInvoices(vendorCode: string): Promise<ERPInvoice[]> {
    const db = getSysproMockDb();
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

  async getDocuments(referenceId: string): Promise<ERPDocument[]> {
    const db = getSysproMockDb();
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

  async syncVendor(vendor: ERPVendor): Promise<ERPResult> {
    const db = getSysproMockDb();
    const existing = db.suppliers.find((s) => s.Supplier === vendor.vendorCode);
    if (existing) {
      existing.SupplierName = vendor.name;
      existing.Email = vendor.email;
      existing.Telephone = vendor.phone;
    } else {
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

  async postApprovedInvoice(invoice: ERPInvoicePost): Promise<ERPResult & { erpRef?: string }> {
    const db = getSysproMockDb();
    const erpRef = `SYS-AP-${Date.now()}`;
    const existing = db.invoices.find((i) => i.Invoice === invoice.invoiceNumber);
    if (existing) {
      existing.Status = 'Posted';
    } else {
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
    logger.info(`SYSPRO Mock: Invoice ${invoice.invoiceNumber} posted → ${erpRef}`);
    return { success: true, referenceId: erpRef, erpRef, message: 'Posted to SYSPRO mock' };
  }
}
