"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.EpicorConnector = void 0;
const axios_1 = __importDefault(require("axios"));
const logger_1 = require("../utils/logger");
/**
 * Epicor ERP Connector
 * Uses Epicor REST API v1 (BPM/BAQ endpoints)
 * Docs: https://epicor.com/api/v1
 */
class EpicorConnector {
    constructor() {
        this.name = 'Epicor';
        this.client = axios_1.default.create({
            baseURL: `${process.env.EPICOR_BASE_URL}/api/v1`,
            timeout: parseInt(process.env.EPICOR_TIMEOUT_MS || '30000'),
            headers: {
                'Content-Type': 'application/json',
                Authorization: `Basic ${Buffer.from(`${process.env.EPICOR_API_KEY}:`).toString('base64')}`,
                'X-API-Key': process.env.EPICOR_API_KEY || '',
            },
        });
    }
    isEnabled() {
        return process.env.EPICOR_ENABLED === 'true';
    }
    get company() {
        return process.env.EPICOR_COMPANY || 'YOURCO';
    }
    get plant() {
        return process.env.EPICOR_PLANT || 'MFG';
    }
    async createPurchaseOrder(po) {
        try {
            // Epicor PO Header
            const epicorPO = {
                Company: this.company,
                VendorNum: 0, // Will be resolved from VendorID
                VendorID: po.vendorCode,
                PurPoint: '',
                PONum: 0, // Auto-assigned by Epicor
                OrderDate: new Date().toISOString(),
                ConfirmDate: po.deliveryDate || null,
                CurGroupCode: po.currency || 'USD',
                TermsCode: po.paymentTerms || 'NET30',
                POHeaderNote: `Heliflow Ref: ${po.poNumber}`,
                Plant: this.plant,
                PODetail: po.lineItems.map((item, idx) => ({
                    Company: this.company,
                    POLine: idx + 1,
                    LineDesc: item.description,
                    PartNum: item.itemCode || '',
                    IUM: item.unit || 'EA',
                    OrderQty: item.quantity,
                    DocUnitCost: item.unitPrice,
                    DueDate: po.deliveryDate || null,
                })),
            };
            const response = await this.client.post(`/Erp.BO.POSvc/POes`, epicorPO);
            const data = response.data;
            const epicorPONum = data?.PONum || data?.d?.PONum;
            // Store our reference number in PO note
            if (epicorPONum) {
                logger_1.logger.info(`Epicor PO created: PONum=${epicorPONum} for ${po.poNumber}`);
                return {
                    success: true,
                    referenceId: po.poNumber,
                    externalId: String(epicorPONum),
                    message: `PO ${po.poNumber} created in Epicor as PONum #${epicorPONum}`,
                    rawResponse: data,
                };
            }
            return { success: false, error: 'Epicor PO number not returned', rawResponse: data };
        }
        catch (err) {
            logger_1.logger.error(`Epicor createPurchaseOrder error: ${String(err)}`);
            return { success: false, error: String(err) };
        }
    }
    async getPurchaseOrder(poNumber) {
        try {
            // Search by note/reference containing our PO number
            const response = await this.client.get(`/Erp.BO.POSvc/POes?$filter=POHeaderNote eq '${poNumber}'&$expand=PODetails`);
            const items = response.data?.value || [];
            if (!items.length)
                return null;
            const epicorPO = items[0];
            return {
                poNumber,
                vendorCode: epicorPO.VendorID,
                vendorName: epicorPO.Name || '',
                vendorEmail: '',
                totalAmount: epicorPO.TotalLines || 0,
                lineItems: (epicorPO.PODetails || []).map((d, i) => ({
                    lineNumber: i + 1,
                    itemCode: String(d.PartNum),
                    description: String(d.LineDesc),
                    quantity: Number(d.OrderQty),
                    unit: String(d.IUM),
                    unitPrice: Number(d.DocUnitCost),
                    totalPrice: Number(d.OrderQty) * Number(d.DocUnitCost),
                })),
            };
        }
        catch (err) {
            logger_1.logger.error(`Epicor getPurchaseOrder error: ${String(err)}`);
            return null;
        }
    }
    async getInvoices(vendorCode) {
        try {
            const response = await this.client.get(`/Erp.BO.APInvSvc/APInvHeds?$filter=VendorID eq '${vendorCode}'&$top=50`);
            return (response.data?.value || []).map((inv) => ({
                invoiceNumber: String(inv.InvoiceNum),
                poNumber: String(inv.PONum || ''),
                vendorCode,
                amount: Number(inv.InvoiceAmt),
                currency: String(inv.CurrencyCode || 'USD'),
                status: String(inv.InvoiceStatus || 'OPEN'),
                dueDate: inv.DueDate ? String(inv.DueDate) : undefined,
                paidDate: inv.PayDate ? String(inv.PayDate) : undefined,
            }));
        }
        catch (err) {
            logger_1.logger.error(`Epicor getInvoices error: ${String(err)}`);
            return [];
        }
    }
    async getDocuments(referenceId) {
        try {
            const response = await this.client.get(`/Ice.BO.AttachSvc/Attaches?$filter=RelatedToSchemaName eq 'PO' and Key1 eq '${referenceId}'`);
            return (response.data?.value || []).map((doc) => ({
                id: String(doc.XFileRefNum),
                name: String(doc.FileName),
                type: String(doc.FileType || 'ATTACHMENT'),
                url: String(doc.SharePath || doc.FileName),
                createdAt: String(doc.SysRowID),
            }));
        }
        catch (err) {
            logger_1.logger.error(`Epicor getDocuments error: ${String(err)}`);
            return [];
        }
    }
    async syncVendor(vendor) {
        try {
            const response = await this.client.post('/Erp.BO.VendorSvc/Vendors', {
                Company: this.company,
                VendorID: vendor.vendorCode,
                Name: vendor.name,
                EMailAddress: vendor.email,
                PhoneNum: vendor.phone || '',
                Address1: vendor.address || '',
                TermsCode: 'NET30',
                TaxPayerID: vendor.vendorCode,
            });
            return {
                success: true,
                referenceId: vendor.vendorCode,
                externalId: String(response.data?.VendorNum),
                message: 'Vendor synced to Epicor',
            };
        }
        catch (err) {
            return { success: false, error: String(err) };
        }
    }
    // ── Post Approved Invoice to Epicor ───────────────────────────────────────
    async postApprovedInvoice(invoice) {
        try {
            const response = await this.client.post('/Erp.BO.APInvoiceSvc/APInvoices', {
                Company: process.env.EPICOR_COMPANY || 'EPIC01',
                VendorNum: invoice.vendorCode,
                InvoiceNum: invoice.invoiceNumber,
                InvoiceAmt: invoice.amount,
                CurrencyCode: invoice.currency,
                PONum: invoice.erpPoId || invoice.poNumber,
                Description: `AP Invoice for PO ${invoice.poNumber}`,
                InvoiceRef: invoice.invoiceNumber,
                Posted: true,
            });
            const erpRef = response.data?.InvoiceNum || `EPI-AP-${Date.now()}`;
            logger_1.logger.info(`Epicor: Invoice ${invoice.invoiceNumber} posted → ${erpRef}`);
            return { success: true, referenceId: erpRef, erpRef };
        }
        catch (err) {
            logger_1.logger.error(`Epicor postInvoice failed: ${err.message}`);
            return { success: false, error: err.message };
        }
    }
    async healthCheck() {
        try {
            await this.client.get('/Ice.BO.SessionModSvc/GetServerVersion');
            return true;
        }
        catch {
            return false;
        }
    }
}
exports.EpicorConnector = EpicorConnector;
//# sourceMappingURL=epicor.connector.js.map