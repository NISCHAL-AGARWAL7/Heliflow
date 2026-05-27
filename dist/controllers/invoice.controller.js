"use strict";
var __createBinding = (this && this.__createBinding) || (Object.create ? (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    var desc = Object.getOwnPropertyDescriptor(m, k);
    if (!desc || ("get" in desc ? !m.__esModule : desc.writable || desc.configurable)) {
      desc = { enumerable: true, get: function() { return m[k]; } };
    }
    Object.defineProperty(o, k2, desc);
}) : (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    o[k2] = m[k];
}));
var __setModuleDefault = (this && this.__setModuleDefault) || (Object.create ? (function(o, v) {
    Object.defineProperty(o, "default", { enumerable: true, value: v });
}) : function(o, v) {
    o["default"] = v;
});
var __importStar = (this && this.__importStar) || (function () {
    var ownKeys = function(o) {
        ownKeys = Object.getOwnPropertyNames || function (o) {
            var ar = [];
            for (var k in o) if (Object.prototype.hasOwnProperty.call(o, k)) ar[ar.length] = k;
            return ar;
        };
        return ownKeys(o);
    };
    return function (mod) {
        if (mod && mod.__esModule) return mod;
        var result = {};
        if (mod != null) for (var k = ownKeys(mod), i = 0; i < k.length; i++) if (k[i] !== "default") __createBinding(result, mod, k[i]);
        __setModuleDefault(result, mod);
        return result;
    };
})();
Object.defineProperty(exports, "__esModule", { value: true });
exports.syncInvoicesFromERP = syncInvoicesFromERP;
exports.registerInvoice = registerInvoice;
exports.postInvoice = postInvoice;
exports.runThreeWayMatch = runThreeWayMatch;
exports.listInvoices = listInvoices;
exports.getInvoice = getInvoice;
exports.updateInvoiceStatus = updateInvoiceStatus;
exports.postInvoiceToERP = postInvoiceToERP;
const prisma_1 = require("../utils/prisma");
const response_1 = require("../utils/response");
const audit_middleware_1 = require("../middleware/audit.middleware");
const erp_1 = require("../erp");
const logger_1 = require("../utils/logger");
const approval_workflow_service_1 = require("../services/approval-workflow.service");
const three_way_matching_service_1 = require("../services/three-way-matching.service");
const webhook_service_1 = require("../services/webhook.service");
const sse_service_1 = require("../services/sse.service");
// ─── Sync Invoices from ERP ─────────────────────────────────────────────────
/**
 * Pulls invoices from the active ERP for all vendors with POs in GRN_RECEIVED
 * or INVOICED status. New invoices are stored locally in DRAFT status,
 * waiting for AP Clerk registration.
 */
async function syncInvoicesFromERP(req, res) {
    const erp = (0, erp_1.getERPConnector)();
    const erpName = (0, erp_1.getActiveERPName)();
    if (!erp.isEnabled()) {
        (0, response_1.sendError)(res, 'No ERP configured for invoice sync', 'ERP_NOT_CONFIGURED');
        return;
    }
    const eligiblePOs = await prisma_1.prisma.purchaseOrder.findMany({
        where: { status: { in: ['GRN_RECEIVED', 'INVOICED', 'CLOSED'] } },
        include: { vendor: true, rfq: true },
    });
    if (eligiblePOs.length === 0) {
        (0, response_1.sendSuccess)(res, { synced: 0, total: 0 }, 'No eligible POs for invoice sync');
        return;
    }
    const vendorCodes = [...new Set(eligiblePOs.map((po) => po.vendor.email.split('@')[0]))];
    let totalSynced = 0;
    for (const vendorCode of vendorCodes) {
        const erpInvoices = await erp.getInvoices(vendorCode);
        for (const erpInv of erpInvoices) {
            const exists = await prisma_1.prisma.invoice.findUnique({
                where: { invoiceNumber: erpInv.invoiceNumber },
            });
            if (exists)
                continue;
            const matchingPO = eligiblePOs.find((po) => po.poNumber === erpInv.poNumber || po.erpPoId === erpInv.poNumber);
            if (!matchingPO)
                continue;
            await prisma_1.prisma.invoice.create({
                data: {
                    invoiceNumber: erpInv.invoiceNumber,
                    poId: matchingPO.id,
                    vendorId: matchingPO.vendorId,
                    amount: erpInv.amount,
                    paidAmount: 0,
                    currency: erpInv.currency || 'INR',
                    status: 'DRAFT', // Starts as DRAFT — needs AP Clerk registration
                    paymentTerms: matchingPO.rfq?.currency || 'Net 30',
                    invoiceDate: erpInv.dueDate ? new Date(erpInv.dueDate) : new Date(),
                    dueDate: erpInv.dueDate ? new Date(erpInv.dueDate) : new Date(Date.now() + 30 * 24 * 60 * 60 * 1000),
                    erpInvoiceRef: erpInv.invoiceNumber,
                    department: matchingPO.rfq?.department || null,
                },
            });
            await (0, audit_middleware_1.createAuditEntry)(req.user.id, `INVOICE_SYNCED: ${erpInv.invoiceNumber} from ${erpName}`, 'INVOICE');
            totalSynced++;
        }
    }
    sse_service_1.sseService.broadcast(sse_service_1.SSE_EVENTS.NOTIFICATION, {
        title: 'Invoice Sync Complete',
        message: `${totalSynced} new invoice(s) synced from ${erpName}`,
    });
    (0, response_1.sendSuccess)(res, { synced: totalSynced, erp: erpName }, `${totalSynced} invoice(s) synced from ${erpName}`);
}
// ─── Step 1: AP Invoice Registration (Finance Clerk / AP Clerk) ─────────────
/**
 * Finance Clerk reviews the synced invoice and formally registers it.
 * This moves the status from DRAFT → REGISTERED and triggers 3-way matching.
 */
async function registerInvoice(req, res) {
    const invoiceId = parseInt(req.params.id);
    const invoice = await prisma_1.prisma.invoice.findUnique({
        where: { id: invoiceId },
        include: { purchaseOrder: true },
    });
    if (!invoice) {
        (0, response_1.sendError)(res, 'Invoice not found', 'NOT_FOUND', 404);
        return;
    }
    if (invoice.status !== 'DRAFT') {
        (0, response_1.sendError)(res, `Invoice must be in DRAFT status to register. Current: ${invoice.status}`, 'INVALID_STATUS');
        return;
    }
    // Update status to REGISTERED
    const updated = await prisma_1.prisma.invoice.update({
        where: { id: invoiceId },
        data: {
            status: 'REGISTERED',
            registeredById: req.user.id,
            registeredAt: new Date(),
        },
    });
    // Auto-run 3-way matching
    let matchResult = null;
    try {
        matchResult = await (0, three_way_matching_service_1.performThreeWayMatch)(invoiceId);
        logger_1.logger.info(`3-Way match for ${updated.invoiceNumber}: ${matchResult.matched ? 'MATCHED' : 'MISMATCH'}`);
    }
    catch (err) {
        logger_1.logger.warn(`3-Way match failed for ${updated.invoiceNumber}: ${String(err)}`);
    }
    await (0, audit_middleware_1.createAuditEntry)(req.user.id, `AP_INVOICE_REGISTERED: ${updated.invoiceNumber} | 3-Way: ${matchResult?.matched ? 'MATCHED' : 'MISMATCH'}`, 'INVOICE');
    // Notify Finance Manager that invoice is ready for posting
    const { notifyRole: notifyRoleFn } = await Promise.resolve().then(() => __importStar(require('../services/notification.service')));
    await notifyRoleFn('finance_manager', 'Invoice Ready for Posting', `Invoice #${updated.invoiceNumber} has been registered by AP Clerk and is ready for review. 3-Way Match: ${matchResult?.matched ? '✅ Matched' : '❌ Mismatch'}.`);
    (0, response_1.sendSuccess)(res, {
        invoice: updated,
        threeWayMatch: matchResult,
    }, `Invoice ${updated.invoiceNumber} registered. 3-Way Match: ${matchResult?.matched ? 'Matched' : 'Mismatch'}`);
}
// ─── Step 2: AP Invoice Posting (Finance Manager) ───────────────────────────
/**
 * Finance Manager reviews the 3-way match and posts the invoice.
 * This moves REGISTERED → POSTED and initiates the multi-level approval chain.
 * Value-based routing: document amount determines how many approval levels.
 */
async function postInvoice(req, res) {
    const invoiceId = parseInt(req.params.id);
    const { comments } = req.body;
    const invoice = await prisma_1.prisma.invoice.findUnique({
        where: { id: invoiceId },
        include: { purchaseOrder: true, vendor: true },
    });
    if (!invoice) {
        (0, response_1.sendError)(res, 'Invoice not found', 'NOT_FOUND', 404);
        return;
    }
    if (invoice.status !== 'REGISTERED') {
        (0, response_1.sendError)(res, `Invoice must be in REGISTERED status to post. Current: ${invoice.status}`, 'INVALID_STATUS');
        return;
    }
    // Optionally block posting if 3-way match failed (configurable)
    const blockOnMismatch = process.env.BLOCK_POST_ON_MISMATCH === 'true';
    if (blockOnMismatch && invoice.threeWayMatch === 'MISMATCH') {
        (0, response_1.sendError)(res, '3-Way Matching failed. Cannot post invoice until discrepancies are resolved.', 'MATCH_FAILED');
        return;
    }
    // Update status to POSTED
    const updated = await prisma_1.prisma.invoice.update({
        where: { id: invoiceId },
        data: {
            status: 'POSTED',
            postedById: req.user.id,
            postedAt: new Date(),
            comments: comments || invoice.comments,
        },
    });
    // Update PO status to INVOICED if not already
    if (invoice.purchaseOrder.status !== 'INVOICED' && invoice.purchaseOrder.status !== 'CLOSED') {
        await prisma_1.prisma.purchaseOrder.update({
            where: { id: invoice.poId },
            data: { status: 'INVOICED' },
        });
    }
    // Initiate multi-level approval with VALUE-BASED routing
    const docValue = Number(invoice.amount);
    try {
        await (0, approval_workflow_service_1.initiateApproval)('AccountsPayable', invoice.id, req.user.id, docValue);
        logger_1.logger.info(`AP approval initiated for invoice ${updated.invoiceNumber}, value: ₹${docValue}`);
    }
    catch (err) {
        logger_1.logger.warn(`Could not initiate AP approval for ${updated.invoiceNumber}: ${String(err)}`);
    }
    await (0, audit_middleware_1.createAuditEntry)(req.user.id, `AP_INVOICE_POSTED: ${updated.invoiceNumber} | Value: ₹${docValue} | Match: ${invoice.threeWayMatch}`, 'INVOICE');
    await (0, webhook_service_1.emitWebhook)(webhook_service_1.WEBHOOK_EVENTS.INVOICE_SYNCED, {
        invoiceNumber: updated.invoiceNumber,
        poNumber: invoice.purchaseOrder.poNumber,
        amount: docValue,
        status: 'POSTED',
    });
    (0, response_1.sendSuccess)(res, updated, `Invoice ${updated.invoiceNumber} posted. Approval workflow initiated.`);
}
// ─── Re-run 3-Way Match ─────────────────────────────────────────────────────
/**
 * Manually re-trigger 3-way matching (e.g. after GRN update).
 */
async function runThreeWayMatch(req, res) {
    const invoiceId = parseInt(req.params.id);
    const invoice = await prisma_1.prisma.invoice.findUnique({ where: { id: invoiceId } });
    if (!invoice) {
        (0, response_1.sendError)(res, 'Invoice not found', 'NOT_FOUND', 404);
        return;
    }
    try {
        const result = await (0, three_way_matching_service_1.performThreeWayMatch)(invoiceId);
        await (0, audit_middleware_1.createAuditEntry)(req.user.id, `3WAY_MATCH_RUN: ${invoice.invoiceNumber} → ${result.matched ? 'MATCHED' : 'MISMATCH'}`, 'INVOICE');
        (0, response_1.sendSuccess)(res, result, `3-Way Match: ${result.matched ? 'Matched ✅' : 'Mismatch ❌'}`);
    }
    catch (err) {
        (0, response_1.sendError)(res, `3-Way match failed: ${String(err)}`, 'MATCH_ERROR');
    }
}
// ─── List Invoices ──────────────────────────────────────────────────────────
async function listInvoices(req, res) {
    const { page, limit, skip } = (0, response_1.parsePagination)(req.query);
    const { status, search, matchStatus } = req.query;
    const where = {};
    if (status && status !== 'ALL')
        where.status = status;
    if (matchStatus && matchStatus !== 'ALL')
        where.threeWayMatch = matchStatus;
    if (search?.trim()) {
        where.OR = [
            { invoiceNumber: { contains: search, mode: 'insensitive' } },
            { vendor: { name: { contains: search, mode: 'insensitive' } } },
            { purchaseOrder: { poNumber: { contains: search, mode: 'insensitive' } } },
        ];
    }
    const [invoices, total] = await Promise.all([
        prisma_1.prisma.invoice.findMany({
            where,
            skip,
            take: limit,
            orderBy: { syncedAt: 'desc' },
            include: {
                vendor: { select: { id: true, name: true, email: true } },
                purchaseOrder: { select: { id: true, poNumber: true, erpPoId: true, erpName: true, totalAmount: true } },
                grn: { select: { id: true, grnNumber: true, receivedDate: true, status: true } },
            },
        }),
        prisma_1.prisma.invoice.count({ where }),
    ]);
    (0, response_1.sendSuccess)(res, { invoices, total, page, limit });
}
// ─── Get Invoice Details ────────────────────────────────────────────────────
async function getInvoice(req, res) {
    const invoice = await prisma_1.prisma.invoice.findUnique({
        where: { id: parseInt(req.params.id) },
        include: {
            vendor: true,
            purchaseOrder: {
                include: {
                    rfq: { select: { id: true, rfqNumber: true, title: true, department: true, items: true } },
                    grns: { include: { items: true } },
                },
            },
            grn: { include: { items: true } },
        },
    });
    if (!invoice) {
        (0, response_1.sendError)(res, 'Invoice not found', 'NOT_FOUND', 404);
        return;
    }
    (0, response_1.sendSuccess)(res, invoice);
}
// ─── Update Invoice Status (manual) ─────────────────────────────────────────
async function updateInvoiceStatus(req, res) {
    const invoiceId = parseInt(req.params.id);
    const { status, comments } = req.body;
    const validStatuses = ['DRAFT', 'REGISTERED', 'POSTED', 'PENDING_APPROVAL', 'APPROVED', 'REJECTED', 'RETURNED', 'PAID', 'PARTIAL', 'OVERDUE'];
    if (!validStatuses.includes(status)) {
        (0, response_1.sendError)(res, `Invalid status. Valid: ${validStatuses.join(', ')}`, 'VALIDATION_ERROR');
        return;
    }
    const updated = await prisma_1.prisma.invoice.update({
        where: { id: invoiceId },
        data: {
            status,
            comments: comments || undefined,
            paidDate: status === 'PAID' ? new Date() : undefined,
        },
    });
    await (0, audit_middleware_1.createAuditEntry)(req.user.id, `INVOICE_STATUS_UPDATED: ${updated.invoiceNumber} → ${status}`, 'INVOICE');
    (0, response_1.sendSuccess)(res, updated, `Invoice ${updated.invoiceNumber} status updated to ${status}`);
}
// ─── Post Approved Invoice to ERP ───────────────────────────────────────────
/**
 * After approval chain completes, this posts the approved document back to ERP.
 * Called either manually by finance or automatically on approval complete.
 */
async function postInvoiceToERP(req, res) {
    const invoiceId = parseInt(req.params.id);
    const invoice = await prisma_1.prisma.invoice.findUnique({
        where: { id: invoiceId },
        include: { vendor: true, purchaseOrder: true },
    });
    if (!invoice) {
        (0, response_1.sendError)(res, 'Invoice not found', 'NOT_FOUND', 404);
        return;
    }
    if (invoice.status !== 'APPROVED') {
        (0, response_1.sendError)(res, 'Only approved invoices can be posted to ERP', 'INVALID_STATUS');
        return;
    }
    const erp = (0, erp_1.getERPConnector)();
    const erpName = (0, erp_1.getActiveERPName)();
    if (!erp.isEnabled()) {
        (0, response_1.sendError)(res, 'No ERP configured', 'ERP_NOT_CONFIGURED');
        return;
    }
    // Post to ERP
    try {
        const result = await erp.postApprovedInvoice({
            invoiceNumber: invoice.invoiceNumber,
            poNumber: invoice.purchaseOrder.poNumber,
            erpPoId: invoice.purchaseOrder.erpPoId || '',
            vendorCode: invoice.vendor.email.split('@')[0],
            amount: Number(invoice.amount),
            currency: invoice.currency,
        });
        if (result.success) {
            await prisma_1.prisma.invoice.update({
                where: { id: invoiceId },
                data: {
                    postedToErpAt: new Date(),
                    erpPostRef: result.erpRef || `${erpName}-${Date.now()}`,
                },
            });
            await (0, audit_middleware_1.createAuditEntry)(req.user.id, `INVOICE_POSTED_TO_ERP: ${invoice.invoiceNumber} → ${erpName}`, 'INVOICE');
            (0, response_1.sendSuccess)(res, { erpRef: result.erpRef, erp: erpName }, `Invoice posted to ${erpName}`);
        }
        else {
            (0, response_1.sendError)(res, `ERP posting failed: ${result.error}`, 'ERP_ERROR');
        }
    }
    catch (err) {
        logger_1.logger.error(`ERP posting failed for ${invoice.invoiceNumber}: ${String(err)}`);
        (0, response_1.sendError)(res, 'Failed to post invoice to ERP', 'ERP_ERROR');
    }
}
//# sourceMappingURL=invoice.controller.js.map