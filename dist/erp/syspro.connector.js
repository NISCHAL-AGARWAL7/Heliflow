"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.SYSPROConnector = void 0;
const axios_1 = __importDefault(require("axios"));
const logger_1 = require("../utils/logger");
/**
 * SYSPRO ERP Connector
 * Uses SYSPRO WCF REST Service (e-net solutions)
 * Docs: https://syspro.com/integrations
 */
class SYSPROConnector {
    constructor() {
        this.name = 'SYSPRO';
        this.sessionKey = null;
        this.client = axios_1.default.create({
            baseURL: process.env.SYSPRO_BASE_URL,
            timeout: parseInt(process.env.SYSPRO_TIMEOUT_MS || '30000'),
            headers: { 'Content-Type': 'application/json' },
        });
    }
    isEnabled() {
        return process.env.SYSPRO_ENABLED === 'true';
    }
    async ensureSession() {
        if (this.sessionKey)
            return this.sessionKey;
        try {
            const response = await this.client.post('/Logon', {
                Operator: process.env.SYSPRO_OPERATOR,
                Password: process.env.SYSPRO_PASSWORD,
                Company: process.env.SYSPRO_COMPANY_ID,
            });
            this.sessionKey = response.data.sessionKey || response.data.SessionKey;
            if (!this.sessionKey)
                throw new Error('No session key returned');
            logger_1.logger.info('SYSPRO session established');
            return this.sessionKey;
        }
        catch (err) {
            logger_1.logger.error(`SYSPRO login failed: ${String(err)}`);
            throw new Error('SYSPRO authentication failed');
        }
    }
    async createPurchaseOrder(po) {
        try {
            const session = await this.ensureSession();
            // SYSPRO Purchase Order format (PORQHD / PORQDT business objects)
            const sysproPayload = {
                Header: {
                    SessionKey: session,
                    Supplier: po.vendorCode,
                    OrderDate: new Date().toISOString().split('T')[0],
                    OurReference: po.poNumber,
                    PaymentTerms: po.paymentTerms || 'NET30',
                    Narration: `Heliflow PO: ${po.poNumber}`,
                },
                Lines: po.lineItems.map((item, idx) => ({
                    LineNumber: idx + 1,
                    StockCode: item.itemCode || `ITEM-${idx + 1}`,
                    Description: item.description,
                    OrderQty: item.quantity,
                    Price: item.unitPrice,
                    Unit: item.unit || 'EA',
                    MemoNarration: item.description,
                })),
            };
            const response = await this.client.post('/BusinessObjects/PORQHD', sysproPayload);
            if (response.data?.Status === 'Success' || response.data?.status === 'success') {
                return {
                    success: true,
                    referenceId: po.poNumber,
                    externalId: response.data?.PurchaseOrder || response.data?.purchaseOrder,
                    message: `PO ${po.poNumber} created in SYSPRO`,
                    rawResponse: response.data,
                };
            }
            return {
                success: false,
                error: response.data?.ErrorMessage || 'SYSPRO PO creation failed',
                rawResponse: response.data,
            };
        }
        catch (err) {
            this.sessionKey = null; // Reset session on error
            logger_1.logger.error(`SYSPRO createPurchaseOrder error: ${String(err)}`);
            return { success: false, error: String(err) };
        }
    }
    async getPurchaseOrder(poNumber) {
        try {
            const session = await this.ensureSession();
            const response = await this.client.get(`/BusinessObjects/PORQRY/${poNumber}?SessionKey=${session}`);
            const data = response.data;
            if (!data || data.Status === 'Error')
                return null;
            return {
                poNumber: data.PurchaseOrder || poNumber,
                vendorCode: data.Supplier,
                vendorName: data.SupplierName,
                vendorEmail: '',
                totalAmount: parseFloat(data.TotalValue || '0'),
                lineItems: (data.Lines || []).map((l, i) => ({
                    lineNumber: i + 1,
                    itemCode: l.StockCode,
                    description: l.Description,
                    quantity: parseFloat(l.OrderQty),
                    unitPrice: parseFloat(l.Price),
                    totalPrice: parseFloat(l.OrderQty) * parseFloat(l.Price),
                })),
            };
        }
        catch (err) {
            logger_1.logger.error(`SYSPRO getPurchaseOrder error: ${String(err)}`);
            return null;
        }
    }
    async getInvoices(vendorCode) {
        try {
            const session = await this.ensureSession();
            const response = await this.client.get(`/BusinessObjects/APSINV?Supplier=${vendorCode}&SessionKey=${session}`);
            const invoices = response.data?.Invoices || [];
            return invoices.map((inv) => ({
                invoiceNumber: inv.Invoice,
                poNumber: inv.PurchaseOrder || '',
                vendorCode,
                amount: parseFloat(inv.InvoiceValue || '0'),
                currency: inv.Currency || 'USD',
                status: inv.Status || 'UNKNOWN',
                dueDate: inv.DueDate,
                paidDate: inv.PaidDate,
                documentUrl: inv.DocumentUrl,
            }));
        }
        catch (err) {
            logger_1.logger.error(`SYSPRO getInvoices error: ${String(err)}`);
            return [];
        }
    }
    async getDocuments(referenceId) {
        try {
            const session = await this.ensureSession();
            const response = await this.client.get(`/Documents/${referenceId}?SessionKey=${session}`);
            const docs = response.data?.Documents || [];
            return docs.map((d) => ({
                id: d.Id || d.DocumentId,
                name: d.Description || d.FileName,
                type: d.DocumentType || 'ATTACHMENT',
                url: d.Url || d.DownloadUrl,
                createdAt: d.CreatedDate || new Date().toISOString(),
            }));
        }
        catch (err) {
            logger_1.logger.error(`SYSPRO getDocuments error: ${String(err)}`);
            return [];
        }
    }
    async syncVendor(vendor) {
        try {
            const session = await this.ensureSession();
            const response = await this.client.post('/BusinessObjects/APSSUP', {
                SessionKey: session,
                Supplier: vendor.vendorCode,
                SupplierName: vendor.name,
                Email: vendor.email,
                Telephone: vendor.phone || '',
                Address: vendor.address || '',
            });
            return {
                success: true,
                referenceId: vendor.vendorCode,
                externalId: response.data?.Supplier,
                message: 'Vendor synced to SYSPRO',
            };
        }
        catch (err) {
            return { success: false, error: String(err) };
        }
    }
    // ── Post Approved Invoice Back to SYSPRO ───────────────────────────────────
    async postApprovedInvoice(invoice) {
        try {
            await this.ensureSession();
            const payload = `
        <Transaction>
          <Item>
            <Key><InvoiceNumber>${invoice.invoiceNumber}</InvoiceNumber></Key>
            <PurchaseOrder>${invoice.erpPoId || invoice.poNumber}</PurchaseOrder>
            <Supplier>${invoice.vendorCode}</Supplier>
            <InvoiceValue>${invoice.amount}</InvoiceValue>
            <Currency>${invoice.currency}</Currency>
          </Item>
        </Transaction>`;
            const response = await this.client.post('/Transaction/Post', null, {
                params: {
                    UserId: this.sessionKey,
                    BusinessObject: 'APSTPO',
                    XmlIn: payload,
                },
            });
            const erpRef = response.data?.TransactionKey || `SYS-AP-${Date.now()}`;
            logger_1.logger.info(`SYSPRO: Invoice ${invoice.invoiceNumber} posted → ${erpRef}`);
            return { success: true, referenceId: erpRef, erpRef };
        }
        catch (err) {
            logger_1.logger.error(`SYSPRO postInvoice failed: ${err.message}`);
            return { success: false, error: err.message };
        }
    }
    async healthCheck() {
        try {
            await this.ensureSession();
            return true;
        }
        catch {
            return false;
        }
    }
}
exports.SYSPROConnector = SYSPROConnector;
//# sourceMappingURL=syspro.connector.js.map