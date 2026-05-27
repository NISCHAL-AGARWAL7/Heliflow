"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.syncSysproToHeliflow = syncSysproToHeliflow;
const bcryptjs_1 = __importDefault(require("bcryptjs"));
const prisma_1 = require("../../utils/prisma");
const logger_1 = require("../../utils/logger");
const mock_db_1 = require("./mock-db");
const index_1 = require("../index");
const IMPORT_RFQ_NUMBER = 'RFQ-SYSPRO-IMPORT';
async function ensureAdminUser() {
    let admin = await prisma_1.prisma.user.findFirst({ where: { username: 'admin' } });
    if (admin)
        return admin;
    const hash = await bcryptjs_1.default.hash('admin123', 10);
    let role = await prisma_1.prisma.role.findUnique({ where: { roleName: 'Super Admin' } });
    if (!role) {
        role = await prisma_1.prisma.role.create({
            data: { roleName: 'Super Admin', description: 'Full access', isSystem: true },
        });
    }
    admin = await prisma_1.prisma.user.create({
        data: {
            username: 'admin',
            email: 'admin@heliflow.com',
            passwordHash: hash,
            fullName: 'System Administrator',
            companyCode: 'HFL',
            department: 'IT',
            isActive: true,
            userRoles: { create: { roleId: role.id } },
        },
    });
    return admin;
}
async function ensureImportRfq(createdBy) {
    let rfq = await prisma_1.prisma.rFQ.findUnique({ where: { rfqNumber: IMPORT_RFQ_NUMBER } });
    if (rfq)
        return rfq;
    rfq = await prisma_1.prisma.rFQ.create({
        data: {
            rfqNumber: IMPORT_RFQ_NUMBER,
            title: 'SYSPRO ERP Import (system)',
            description: 'Placeholder RFQ for purchase orders synced from SYSPRO',
            createdBy,
            status: 'PO_CREATED',
            department: 'ERP',
            currency: 'INR',
        },
    });
    return rfq;
}
/**
 * Pull SYSPRO mock (or live) master data into Heliflow PostgreSQL.
 * Frontend reads Heliflow API; ERP remains source of truth for PO/invoice/vendor codes.
 */
async function syncSysproToHeliflow() {
    const erp = (0, index_1.getERPConnector)();
    if (!erp.isEnabled()) {
        throw new Error('ERP connector is not enabled. Set ACTIVE_ERP=syspro in .env');
    }
    const db = (0, mock_db_1.getSysproMockDb)();
    const admin = await ensureAdminUser();
    const rfq = await ensureImportRfq(admin.id);
    const result = {
        erp: (0, index_1.getActiveERPName)(),
        dataMode: process.env.SYSPRO_DATA_MODE || 'mock',
        vendors: { created: 0, updated: 0 },
        purchaseOrders: { created: 0, updated: 0 },
        invoices: { created: 0, updated: 0 },
        rfqId: rfq.id,
    };
    const vendorByCode = new Map();
    for (const sup of db.suppliers) {
        const existing = await prisma_1.prisma.vendor.findUnique({ where: { email: sup.Email } });
        if (existing) {
            await prisma_1.prisma.vendor.update({
                where: { id: existing.id },
                data: {
                    name: sup.SupplierName,
                    isActive: true,
                    status: 'APPROVED',
                },
            });
            vendorByCode.set(sup.Supplier, existing.id);
            result.vendors.updated++;
        }
        else {
            const created = await prisma_1.prisma.vendor.create({
                data: {
                    name: sup.SupplierName,
                    email: sup.Email,
                    createdBy: admin.id,
                    isActive: true,
                    status: 'APPROVED',
                    hasAcceptedInvitation: true,
                    passwordHash: await bcryptjs_1.default.hash('vendor123', 10),
                },
            });
            vendorByCode.set(sup.Supplier, created.id);
            result.vendors.created++;
        }
    }
    for (const po of db.purchaseOrders) {
        const vendorId = vendorByCode.get(po.Supplier);
        if (!vendorId)
            continue;
        const existing = await prisma_1.prisma.purchaseOrder.findUnique({
            where: { poNumber: po.PurchaseOrder },
        });
        const status = po.Status === 'Complete' ? 'CLOSED' : po.Status === 'Open' ? 'APPROVED' : 'PENDING_APPROVAL';
        if (existing) {
            await prisma_1.prisma.purchaseOrder.update({
                where: { id: existing.id },
                data: {
                    totalAmount: po.TotalValue,
                    status,
                    erpPoId: po.PurchaseOrder,
                    erpName: 'syspro',
                },
            });
            result.purchaseOrders.updated++;
        }
        else {
            await prisma_1.prisma.purchaseOrder.create({
                data: {
                    poNumber: po.PurchaseOrder,
                    rfqId: rfq.id,
                    vendorId,
                    totalAmount: po.TotalValue,
                    status,
                    erpPoId: po.PurchaseOrder,
                    erpName: 'syspro',
                },
            });
            result.purchaseOrders.created++;
        }
    }
    for (const inv of db.invoices) {
        const vendorId = vendorByCode.get(inv.Supplier);
        if (!vendorId)
            continue;
        const po = await prisma_1.prisma.purchaseOrder.findUnique({
            where: { poNumber: inv.PurchaseOrder },
        });
        if (!po)
            continue;
        const heliflowStatus = inv.Status === 'Paid' ? 'PAID' : inv.Status === 'Posted' ? 'POSTED_TO_ERP' : 'DRAFT';
        const existing = await prisma_1.prisma.invoice.findUnique({
            where: { invoiceNumber: inv.Invoice },
        });
        if (existing) {
            await prisma_1.prisma.invoice.update({
                where: { id: existing.id },
                data: {
                    amount: inv.InvoiceValue,
                    status: heliflowStatus,
                    erpInvoiceRef: inv.Invoice,
                    paidDate: inv.PaidDate ? new Date(inv.PaidDate) : null,
                },
            });
            result.invoices.updated++;
        }
        else {
            await prisma_1.prisma.invoice.create({
                data: {
                    invoiceNumber: inv.Invoice,
                    poId: po.id,
                    vendorId,
                    amount: inv.InvoiceValue,
                    currency: inv.Currency,
                    status: heliflowStatus,
                    invoiceDate: new Date(),
                    dueDate: new Date(inv.DueDate),
                    paidDate: inv.PaidDate ? new Date(inv.PaidDate) : null,
                    erpInvoiceRef: inv.Invoice,
                    department: 'ERP',
                },
            });
            result.invoices.created++;
        }
    }
    const vendorIds = [...vendorByCode.values()];
    await ensureDemoProcurementData(admin.id, vendorIds);
    logger_1.logger.info(`SYSPRO → Heliflow sync: vendors +${result.vendors.created}/~${result.vendors.updated}, ` +
        `POs +${result.purchaseOrders.created}/~${result.purchaseOrders.updated}, ` +
        `invoices +${result.invoices.created}/~${result.invoices.updated}`);
    return result;
}
/** Seed demo RFQs/quotations/notifications so UI pages are not empty after SYSPRO sync */
async function ensureDemoProcurementData(adminId, vendorIds) {
    if (vendorIds.length === 0)
        return;
    const demoRfqs = await prisma_1.prisma.rFQ.count({
        where: { rfqNumber: { not: IMPORT_RFQ_NUMBER } },
    });
    if (demoRfqs < 2) {
        const v1 = vendorIds[0];
        const v2 = vendorIds[1] ?? v1;
        const rfq1 = await prisma_1.prisma.rFQ.upsert({
            where: { rfqNumber: 'RFQ-2026-DEMO-001' },
            create: {
                rfqNumber: 'RFQ-2026-DEMO-001',
                title: 'Industrial Safety Equipment',
                description: 'PPE and safety gear for plant operations',
                createdBy: adminId,
                status: 'SENT',
                department: 'Operations',
                priority: 'High',
                currency: 'INR',
                items: { create: [{ itemName: 'Safety Helmets', quantity: 100, unit: 'Pcs' }] },
                vendors: {
                    create: [
                        { vendorId: v1, status: 'INVITED' },
                        { vendorId: v2, status: 'INVITED' },
                    ],
                },
            },
            update: { status: 'SENT' },
        });
        const rfq2 = await prisma_1.prisma.rFQ.upsert({
            where: { rfqNumber: 'RFQ-2026-DEMO-002' },
            create: {
                rfqNumber: 'RFQ-2026-DEMO-002',
                title: 'Office Furniture Supply',
                description: 'Desks, chairs, and storage for new wing',
                createdBy: adminId,
                status: 'QUOTATIONS_RECEIVED',
                department: 'Admin',
                priority: 'Medium',
                currency: 'INR',
                items: {
                    create: [
                        { itemName: 'Executive Desk', quantity: 20, unit: 'Pcs' },
                        { itemName: 'Ergonomic Chair', quantity: 40, unit: 'Pcs' },
                    ],
                },
                vendors: { create: [{ vendorId: v1, status: 'QUOTED' }] },
            },
            update: { status: 'QUOTATIONS_RECEIVED' },
        });
        const existingQ = await prisma_1.prisma.quotation.findFirst({
            where: { rfqId: rfq2.id, vendorId: v1 },
        });
        if (!existingQ) {
            await prisma_1.prisma.quotation.create({
                data: {
                    rfqId: rfq2.id,
                    vendorId: v1,
                    totalPrice: 425000,
                    leadTimeDays: 14,
                    paymentTerms: 'Net 30',
                    score: 4.2,
                    status: 'SUBMITTED',
                },
            });
        }
        const existingQ2 = await prisma_1.prisma.quotation.findFirst({
            where: { rfqId: rfq1.id, vendorId: v2 },
        });
        if (!existingQ2 && v2 !== v1) {
            await prisma_1.prisma.quotation.create({
                data: {
                    rfqId: rfq1.id,
                    vendorId: v2,
                    totalPrice: 185000,
                    leadTimeDays: 21,
                    paymentTerms: 'Net 45',
                    score: 3.8,
                    status: 'SUBMITTED',
                },
            });
        }
        logger_1.logger.info(`Demo RFQs ready: ${rfq1.rfqNumber}, ${rfq2.rfqNumber}`);
    }
    const notifCount = await prisma_1.prisma.notification.count({ where: { userId: adminId } });
    if (notifCount < 3) {
        await prisma_1.prisma.notification.createMany({
            data: [
                {
                    userId: adminId,
                    title: 'New quotation received',
                    message: 'A vendor submitted a quotation for RFQ-2026-DEMO-002',
                    isRead: false,
                },
                {
                    userId: adminId,
                    title: 'SYSPRO sync complete',
                    message: 'Purchase orders and invoices were synced from SYSPRO mock data',
                    isRead: false,
                },
                {
                    userId: adminId,
                    title: 'RFQ sent to vendors',
                    message: 'RFQ-2026-DEMO-001 invitations are pending vendor response',
                    isRead: true,
                },
            ],
            skipDuplicates: true,
        });
    }
}
//# sourceMappingURL=syspro-sync.service.js.map