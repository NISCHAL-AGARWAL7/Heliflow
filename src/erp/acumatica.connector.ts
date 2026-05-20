import axios, { AxiosInstance } from 'axios';
import { ERPConnector, ERPPurchaseOrder, ERPInvoice, ERPDocument, ERPVendor, ERPResult, ERPInvoicePost } from '../types';
import { logger } from '../utils/logger';

/**
 * Acumatica ERP Connector
 * Uses Acumatica REST Contract-Based API
 * Docs: https://help.acumatica.com
 */
export class AcumaticaConnector implements ERPConnector {
  name = 'Acumatica';
  private client: AxiosInstance;
  private cookieJar: string | null = null;

  constructor() {
    this.client = axios.create({
      baseURL: `${process.env.ACUMATICA_BASE_URL}/entity/Default/22.200.001`,
      timeout: parseInt(process.env.ACUMATICA_TIMEOUT_MS || '30000'),
      headers: { 'Content-Type': 'application/json' },
      withCredentials: true,
    });
  }

  isEnabled(): boolean {
    return process.env.ACUMATICA_ENABLED === 'true';
  }

  private async ensureAuth(): Promise<void> {
    if (this.cookieJar) return;

    try {
      const loginUrl = `${process.env.ACUMATICA_BASE_URL}/entity/auth/login`;
      const response = await axios.post(loginUrl, {
        name: process.env.ACUMATICA_USERNAME,
        password: process.env.ACUMATICA_PASSWORD,
        company: process.env.ACUMATICA_COMPANY,
        branch: process.env.ACUMATICA_BRANCH,
      });

      const cookies = response.headers['set-cookie'];
      if (cookies) {
        this.cookieJar = cookies.map((c: string) => c.split(';')[0]).join('; ');
        this.client.defaults.headers.common['Cookie'] = this.cookieJar;
        logger.info('Acumatica session established');
      }
    } catch (err) {
      logger.error(`Acumatica login failed: ${String(err)}`);
      throw new Error('Acumatica authentication failed');
    }
  }

  async createPurchaseOrder(po: ERPPurchaseOrder): Promise<ERPResult> {
    try {
      await this.ensureAuth();

      const acumaticaPO = {
        OrderNbr: { value: po.poNumber },
        VendorID: { value: po.vendorCode },
        VendorRef: { value: po.poNumber },
        Date: { value: new Date().toISOString().split('T')[0] },
        PromisedOn: { value: po.deliveryDate || null },
        PaymentMethod: { value: po.paymentTerms || 'WIRE' },
        Description: { value: `Heliflow PO: ${po.poNumber}` },
        Details: po.lineItems.map((item) => ({
          BranchID: { value: process.env.ACUMATICA_BRANCH },
          InventoryID: { value: item.itemCode || 'NON-STOCK' },
          LineDescription: { value: item.description },
          Quantity: { value: item.quantity },
          UOM: { value: item.unit || 'EA' },
          UnitCost: { value: item.unitPrice },
          ExtCost: { value: item.totalPrice },
        })),
      };

      const response = await this.client.put('/PurchaseOrder', acumaticaPO);
      const data = response.data;

      return {
        success: true,
        referenceId: po.poNumber,
        externalId: data?.OrderNbr?.value || po.poNumber,
        message: `PO created in Acumatica: ${data?.OrderNbr?.value}`,
        rawResponse: data,
      };
    } catch (err) {
      this.cookieJar = null; // Reset session
      logger.error(`Acumatica createPurchaseOrder error: ${String(err)}`);
      return { success: false, error: String(err) };
    }
  }

  async getPurchaseOrder(poNumber: string): Promise<ERPPurchaseOrder | null> {
    try {
      await this.ensureAuth();
      const response = await this.client.get(
        `/PurchaseOrder?$filter=OrderNbr eq '${poNumber}'&$expand=Details`
      );

      const orders = response.data;
      if (!orders?.length) return null;

      const order = orders[0];
      return {
        poNumber,
        vendorCode: order.VendorID?.value,
        vendorName: order.VendorName?.value || '',
        vendorEmail: '',
        totalAmount: order.ControlTotal?.value || 0,
        lineItems: (order.Details || []).map((d: Record<string, { value: unknown }>, i: number) => ({
          lineNumber: i + 1,
          itemCode: String(d.InventoryID?.value || ''),
          description: String(d.LineDescription?.value || ''),
          quantity: Number(d.Quantity?.value || 0),
          unit: String(d.UOM?.value || 'EA'),
          unitPrice: Number(d.UnitCost?.value || 0),
          totalPrice: Number(d.ExtCost?.value || 0),
        })),
      };
    } catch (err) {
      logger.error(`Acumatica getPurchaseOrder error: ${String(err)}`);
      return null;
    }
  }

  async getInvoices(vendorCode: string): Promise<ERPInvoice[]> {
    try {
      await this.ensureAuth();
      const response = await this.client.get(
        `/APInvoice?$filter=VendorID eq '${vendorCode}'&$top=50`
      );

      return (response.data || []).map((inv: Record<string, { value: unknown }>) => ({
        invoiceNumber: String(inv.ReferenceNbr?.value || ''),
        poNumber: String(inv.PONbr?.value || ''),
        vendorCode,
        amount: Number(inv.Amount?.value || 0),
        currency: String(inv.CurrencyID?.value || 'USD'),
        status: String(inv.Status?.value || 'OPEN'),
        dueDate: inv.DueDate?.value ? String(inv.DueDate.value) : undefined,
        documentUrl: inv.DocumentRef?.value ? String(inv.DocumentRef.value) : undefined,
      }));
    } catch (err) {
      logger.error(`Acumatica getInvoices error: ${String(err)}`);
      return [];
    }
  }

  async getDocuments(referenceId: string): Promise<ERPDocument[]> {
    try {
      await this.ensureAuth();
      const response = await this.client.get(
        `/PurchaseOrder/${referenceId}/files`
      );

      return (response.data || []).map((doc: Record<string, unknown>) => ({
        id: String(doc.id || doc.fileID),
        name: String(doc.filename || doc.name),
        type: String(doc.contentType || 'ATTACHMENT'),
        url: String(doc.href || doc.url),
        createdAt: String(doc.createdAt || new Date().toISOString()),
      }));
    } catch (err) {
      logger.error(`Acumatica getDocuments error: ${String(err)}`);
      return [];
    }
  }

  async syncVendor(vendor: ERPVendor): Promise<ERPResult> {
    try {
      await this.ensureAuth();
      const response = await this.client.put('/Vendor', {
        VendorID: { value: vendor.vendorCode },
        VendorName: { value: vendor.name },
        Email: { value: vendor.email },
        Phone1: { value: vendor.phone || '' },
        MainContact: {
          Email: { value: vendor.email },
        },
      });

      return {
        success: true,
        referenceId: vendor.vendorCode,
        externalId: response.data?.VendorID?.value,
        message: 'Vendor synced to Acumatica',
      };
    } catch (err) {
      return { success: false, error: String(err) };
    }
  }

  async healthCheck(): Promise<boolean> {
    try {
      await this.ensureAuth();
      await this.client.get('/Currency?$top=1');
      return true;
    } catch {
      return false;
    }
  }

  // ── Post Approved Invoice to Acumatica ─────────────────────────────────────
  async postApprovedInvoice(invoice: ERPInvoicePost): Promise<ERPResult & { erpRef?: string }> {
    try {
      await this.ensureAuth();
      const response = await this.client.put('/Bill', {
        Type: { value: 'Bill' },
        ReferenceNbr: { value: invoice.invoiceNumber },
        VendorRef: { value: invoice.invoiceNumber },
        Vendor: { value: invoice.vendorCode },
        Amount: { value: invoice.amount },
        CurrencyID: { value: invoice.currency },
        Hold: { value: false },
        Description: { value: `AP Invoice for PO ${invoice.poNumber}` },
      });

      const erpRef = response.data?.ReferenceNbr?.value || `ACU-AP-${Date.now()}`;
      logger.info(`Acumatica: Invoice ${invoice.invoiceNumber} posted → ${erpRef}`);
      return { success: true, referenceId: erpRef, erpRef };
    } catch (err: any) {
      logger.error(`Acumatica postInvoice failed: ${err.message}`);
      return { success: false, error: err.message };
    }
  }

  async logout(): Promise<void> {
    if (!this.cookieJar) return;
    try {
      await axios.post(`${process.env.ACUMATICA_BASE_URL}/entity/auth/logout`);
    } catch { /* ignore */ } finally {
      this.cookieJar = null;
    }
  }
}
