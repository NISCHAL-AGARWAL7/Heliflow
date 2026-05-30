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
exports.initiateApproval = initiateApproval;
exports.processApprovalAction = processApprovalAction;
exports.checkExpiredApprovals = checkExpiredApprovals;
exports.getApprovalChainStatus = getApprovalChainStatus;
const prisma_1 = require("../utils/prisma");
const logger_1 = require("../utils/logger");
const notification_service_1 = require("./notification.service");
const audit_middleware_1 = require("../middleware/audit.middleware");
const sse_service_1 = require("./sse.service");
const MODULE_ALIASES = {
    Quotations: ['Quotations', 'Quotation', 'QUOTATION', 'Quotation Approval'],
    Quotation: ['Quotations', 'Quotation', 'QUOTATION', 'Quotation Approval'],
    QUOTATION: ['Quotations', 'Quotation', 'QUOTATION', 'Quotation Approval'],
    'Quotation Approval': ['Quotations', 'Quotation', 'QUOTATION', 'Quotation Approval'],
    PurchaseOrders: ['PurchaseOrders', 'PurchaseOrder', 'Purchase Orders', 'PO Approval'],
    PurchaseOrder: ['PurchaseOrders', 'PurchaseOrder', 'Purchase Orders', 'PO Approval'],
    'Purchase Orders': ['PurchaseOrders', 'PurchaseOrder', 'Purchase Orders', 'PO Approval'],
    'PO Approval': ['PurchaseOrders', 'PurchaseOrder', 'Purchase Orders', 'PO Approval'],
    AccountsPayable: ['AccountsPayable', 'Accounts Payable'],
    'Accounts Payable': ['AccountsPayable', 'Accounts Payable'],
    Payments: ['Payments', 'Payment'],
    Payment: ['Payments', 'Payment'],
    SalesOrders: ['SalesOrders', 'SalesOrder', 'Sales Orders'],
    SalesOrder: ['SalesOrders', 'SalesOrder', 'Sales Orders'],
    'Sales Orders': ['SalesOrders', 'SalesOrder', 'Sales Orders'],
};
function moduleAliases(module) {
    return MODULE_ALIASES[module] || [module];
}
function isModule(module, canonical) {
    return moduleAliases(canonical).includes(module);
}
function filterLevelsByValue(levels, documentValue) {
    if (documentValue === undefined)
        return levels;
    const valueLevels = levels.filter((l) => {
        const min = l.minValue !== null ? Number(l.minValue) : null;
        const max = l.maxValue !== null ? Number(l.maxValue) : null;
        if (min === null && max === null)
            return true;
        const aboveMin = min === null || documentValue >= min;
        const belowMax = max === null || documentValue <= max;
        return aboveMin && belowMax;
    });
    return valueLevels.length > 0 ? valueLevels : levels;
}
async function getDocumentValue(module, referenceId) {
    if (isModule(module, 'Quotations')) {
        const quotation = await prisma_1.prisma.quotation.findUnique({
            where: { id: referenceId },
            select: { totalPrice: true },
        });
        return quotation ? Number(quotation.totalPrice) : undefined;
    }
    return undefined;
}
// ─── Initiate Approval Chain ────────────────────────────────────────────────
/**
 * Start the approval workflow for a given module + reference.
 * Looks up ApprovalLevels for the module, creates a RequestApproval
 * for Level 1 with a calculated deadline.
 *
 * Value-based routing: If ApprovalLevels have minValue/maxValue set,
 * only levels matching the document value are used.
 * E.g. value < 500 → 2 levels, value >= 500 → 4 levels
 */
async function initiateApproval(module, referenceId, createdById, documentValue) {
    // Find all approval levels for this module
    let allLevels = await prisma_1.prisma.approvalLevel.findMany({
        where: { module: { in: moduleAliases(module) } },
        orderBy: { levelNumber: 'asc' },
    });
    if (allLevels.length === 0) {
        logger_1.logger.info(`No approval levels configured for module '${module}'. Skipping approval workflow.`);
        return;
    }
    const routedValue = documentValue ?? await getDocumentValue(module, referenceId);
    const levels = filterLevelsByValue(allLevels, routedValue);
    if (routedValue !== undefined && levels.length !== allLevels.length) {
        logger_1.logger.info(`Value-based routing: document value ₹${routedValue} matched ${levels.length} approval level(s) for '${module}'`);
    }
    const firstLevel = levels[0];
    const deadline = new Date(Date.now() + firstLevel.timeLimitHours * 60 * 60 * 1000);
    await prisma_1.prisma.requestApproval.create({
        data: {
            module,
            referenceId,
            levelId: firstLevel.id,
            status: 'PENDING',
            createdById,
            deadline,
        },
    });
    // Notify all users with the required role
    await (0, notification_service_1.notifyRole)(firstLevel.requiredRole, `New ${module} Approval Required`, `A ${module} item (#${referenceId}) requires your approval. Level ${firstLevel.levelNumber}/${levels.length}. ${routedValue ? `Value: ₹${routedValue.toLocaleString()}.` : ''} Deadline: ${deadline.toLocaleString()}.`);
    logger_1.logger.info(`Approval initiated: module=${module}, ref=${referenceId}, level=1/${levels.length}, value=${routedValue || 'N/A'}, deadline=${deadline.toISOString()}`);
}
// ─── Process Approval Action ────────────────────────────────────────────────
/**
 * Handle approve/reject/return on a RequestApproval.
 * On APPROVE: auto-creates next level if exists, or marks chain complete.
 * On REJECT: marks chain as rejected.
 * On RETURN: marks as returned, notifies requester.
 */
async function processApprovalAction(approvalId, action, approverId, comments) {
    const approval = await prisma_1.prisma.requestApproval.findUnique({
        where: { id: approvalId },
        include: { level: true },
    });
    if (!approval) {
        return { success: false, message: 'Approval request not found' };
    }
    if (approval.status !== 'PENDING') {
        return { success: false, message: 'Only pending requests can be acted upon' };
    }
    // Update the current approval
    await prisma_1.prisma.requestApproval.update({
        where: { id: approvalId },
        data: {
            status: action,
            approverId,
            comments: comments || null,
            actionAt: new Date(),
        },
    });
    const { module, referenceId } = approval;
    if (action === 'APPROVED') {
        // Check for next level
        const allLevels = await prisma_1.prisma.approvalLevel.findMany({
            where: { module: { in: moduleAliases(module) } },
            orderBy: { levelNumber: 'asc' },
        });
        const documentValue = await getDocumentValue(module, referenceId);
        let levels = filterLevelsByValue(allLevels, documentValue);
        let currentLevelIdx = levels.findIndex((l) => l.id === approval.levelId);
        if (currentLevelIdx === -1) {
            levels = allLevels;
            currentLevelIdx = allLevels.findIndex((l) => l.id === approval.levelId);
        }
        const nextLevel = currentLevelIdx === -1 ? undefined : levels[currentLevelIdx + 1];
        if (nextLevel) {
            // Create next level approval
            const deadline = new Date(Date.now() + nextLevel.timeLimitHours * 60 * 60 * 1000);
            await prisma_1.prisma.requestApproval.create({
                data: {
                    module,
                    referenceId,
                    levelId: nextLevel.id,
                    status: 'PENDING',
                    createdById: approval.createdById,
                    comments: comments?.trim()
                        ? `Level ${approval.level.levelNumber} comment: ${comments.trim()}`
                        : null,
                    deadline,
                },
            });
            const commentText = comments?.trim()
                ? ` Previous approver comment: "${comments.trim()}".`
                : '';
            await (0, notification_service_1.notifyRole)(nextLevel.requiredRole, `${module} Approval — Level ${nextLevel.levelNumber}`, `${module} item (#${referenceId}) has passed Level ${approval.level.levelNumber} and now requires Level ${nextLevel.levelNumber} approval.${commentText} Deadline: ${deadline.toLocaleString()}.`);
            await (0, audit_middleware_1.createAuditEntry)(approverId, `APPROVAL_LEVEL_COMPLETE: ${module}#${referenceId} L${approval.level.levelNumber} → L${nextLevel.levelNumber}`, 'APPROVAL');
            return { success: true, message: `Level ${approval.level.levelNumber} approved. Forwarded to Level ${nextLevel.levelNumber}.`, nextLevel: true };
        }
        else {
            // All levels complete — trigger downstream action
            await handleApprovalChainComplete(module, referenceId, approverId);
            await (0, audit_middleware_1.createAuditEntry)(approverId, `APPROVAL_CHAIN_COMPLETE: ${module}#${referenceId}`, 'APPROVAL');
            return { success: true, message: `All approval levels complete for ${module} #${referenceId}.`, nextLevel: false };
        }
    }
    else if (action === 'REJECTED') {
        await handleApprovalRejected(module, referenceId, approverId, comments);
        await (0, audit_middleware_1.createAuditEntry)(approverId, `APPROVAL_CHAIN_REJECTED: ${module}#${referenceId} at L${approval.level.levelNumber}`, 'APPROVAL');
        return { success: true, message: `${module} #${referenceId} rejected at Level ${approval.level.levelNumber}.` };
    }
    else {
        // RETURNED
        if (approval.createdById) {
            await (0, notification_service_1.notifyUser)(approval.createdById, `${module} Returned for Revision`, `Your ${module} item (#${referenceId}) has been returned at Level ${approval.level.levelNumber}. Reason: ${comments || 'No reason provided.'}`);
        }
        await (0, audit_middleware_1.createAuditEntry)(approverId, `APPROVAL_RETURNED: ${module}#${referenceId} at L${approval.level.levelNumber}`, 'APPROVAL');
        return { success: true, message: `${module} #${referenceId} returned for revision.` };
    }
}
// ─── Handle Chain Complete ──────────────────────────────────────────────────
async function handleApprovalChainComplete(module, referenceId, approverId) {
    if (isModule(module, 'Quotations')) {
        // Update quotation status to APPROVED
        await prisma_1.prisma.quotation.update({
            where: { id: referenceId },
            data: { status: 'APPROVED' },
        }).catch(() => {
            logger_1.logger.warn(`Could not update quotation ${referenceId} status`);
        });
        // Notify the vendor that their quotation was approved
        const quotation = await prisma_1.prisma.quotation.findUnique({
            where: { id: referenceId },
            include: { rfq: true },
        });
        if (quotation) {
            await (0, notification_service_1.notifyVendor)(quotation.vendorId, 'QUOTATION_APPROVED', 'Quotation Approved', `Your quotation for RFQ #${quotation.rfq.rfqNumber} has been approved.`, { rfqId: quotation.rfqId, quotationId: quotation.id });
        }
    }
    // ── PurchaseOrders Module ─────────────────────────────────────────────────
    if (isModule(module, 'PurchaseOrders')) {
        // Update PO status to APPROVED
        await prisma_1.prisma.purchaseOrder.update({
            where: { id: referenceId },
            data: { status: 'APPROVED' },
        }).catch(() => {
            logger_1.logger.warn(`Could not update PO ${referenceId} status`);
        });
        const po = await prisma_1.prisma.purchaseOrder.findUnique({
            where: { id: referenceId },
            include: { vendor: true, rfq: true },
        });
        if (po) {
            // Notify the clerk to send PO to vendor
            await (0, notification_service_1.notifyRole)('purchase_clerk', 'PO Approved — Ready to Send', `PO #${po.poNumber} for ${po.vendor.name} (RFQ #${po.rfq.rfqNumber}) has been fully approved. You can now send it to the vendor.`);
            // Notify the vendor
            await (0, notification_service_1.notifyVendor)(po.vendorId, 'PO_APPROVED', 'Purchase Order Approved', `Purchase Order #${po.poNumber} has been approved and will be sent to you shortly.`, { poId: po.id, poNumber: po.poNumber });
        }
        logger_1.logger.info(`PO #${referenceId} approval chain complete — status set to APPROVED`);
    }
    // ── AccountsPayable Module ────────────────────────────────────────────────
    if (isModule(module, 'AccountsPayable')) {
        // Update invoice status to APPROVED
        await prisma_1.prisma.invoice.update({
            where: { id: referenceId },
            data: { status: 'APPROVED' },
        }).catch(() => {
            logger_1.logger.warn(`Could not update invoice ${referenceId} status`);
        });
        const invoice = await prisma_1.prisma.invoice.findUnique({
            where: { id: referenceId },
            include: { vendor: true, purchaseOrder: true },
        });
        if (invoice) {
            // Notify finance team to process payment
            await (0, notification_service_1.notifyRole)('finance_approver', 'Invoice Approved — Ready for Payment', `Invoice #${invoice.invoiceNumber} for ${invoice.vendor.name} (PO #${invoice.purchaseOrder.poNumber}) has been approved. Amount: ${invoice.amount}. Ready for payment processing.`);
            // Notify vendor
            await (0, notification_service_1.notifyVendor)(invoice.vendorId, 'INVOICE_APPROVED', 'Invoice Approved', `Your invoice #${invoice.invoiceNumber} has been approved for payment.`, { invoiceId: invoice.id, invoiceNumber: invoice.invoiceNumber });
            // ── Auto-Post to ERP (Document gets posted in SYSPRO) ─────────────
            try {
                const { getERPConnector, getActiveERPName } = await Promise.resolve().then(() => __importStar(require('../erp')));
                const erp = getERPConnector();
                if (erp.isEnabled()) {
                    const erpResult = await erp.postApprovedInvoice({
                        invoiceNumber: invoice.invoiceNumber,
                        poNumber: invoice.purchaseOrder.poNumber,
                        erpPoId: invoice.purchaseOrder.erpPoId || '',
                        vendorCode: invoice.vendor.email.split('@')[0],
                        amount: Number(invoice.amount),
                        currency: invoice.currency,
                    });
                    if (erpResult.success) {
                        await prisma_1.prisma.invoice.update({
                            where: { id: referenceId },
                            data: {
                                postedToErpAt: new Date(),
                                erpPostRef: erpResult.erpRef || `${getActiveERPName()}-${Date.now()}`,
                            },
                        });
                        logger_1.logger.info(`Invoice ${invoice.invoiceNumber} auto-posted to ${getActiveERPName()}: ${erpResult.erpRef}`);
                    }
                    else {
                        logger_1.logger.warn(`Auto-post to ERP failed for ${invoice.invoiceNumber}: ${erpResult.error}`);
                    }
                }
            }
            catch (erpErr) {
                logger_1.logger.warn(`ERP auto-post error for invoice ${referenceId}: ${String(erpErr)}`);
            }
        }
        logger_1.logger.info(`Invoice #${referenceId} approval chain complete — status set to APPROVED`);
    }
    // ── Payments Module ──────────────────────────────────────────────────────
    if (isModule(module, 'Payments')) {
        await prisma_1.prisma.$executeRaw `
      UPDATE "payments"
      SET "status" = 'APPROVED', "updated_at" = ${new Date()}
      WHERE "id" = ${referenceId}
    `.catch(() => {
            logger_1.logger.warn(`Could not update payment ${referenceId} status`);
        });
        const payments = await prisma_1.prisma.$queryRaw `
      SELECT "payment_number" AS "paymentNumber", "vendor_name" AS "vendorName", "amount"
      FROM "payments"
      WHERE "id" = ${referenceId}
    `;
        const payment = payments[0];
        if (payment) {
            await (0, notification_service_1.notifyRole)('finance_approver', 'Payment Approved — Ready for Processing', `Payment #${payment.paymentNumber} for ${payment.vendorName} has been approved. Amount: ${payment.amount}.`);
        }
        logger_1.logger.info(`Payment #${referenceId} approval chain complete — status set to APPROVED`);
    }
    // ── SalesOrders Module ───────────────────────────────────────────────────
    if (isModule(module, 'SalesOrders')) {
        await prisma_1.prisma.$executeRaw `
      UPDATE "sales_orders"
      SET "status" = 'APPROVED', "updated_at" = ${new Date()}
      WHERE "id" = ${referenceId}
    `.catch(() => {
            logger_1.logger.warn(`Could not update sales order ${referenceId} status`);
        });
        const salesOrders = await prisma_1.prisma.$queryRaw `
      SELECT "so_number" AS "soNumber", "customer_name" AS "customerName", "amount"
      FROM "sales_orders"
      WHERE "id" = ${referenceId}
    `;
        const salesOrder = salesOrders[0];
        if (salesOrder) {
            await (0, notification_service_1.notifyRole)('sales_manager', 'Sales Order Approved', `Sales Order #${salesOrder.soNumber} for ${salesOrder.customerName} has been approved. Amount: ${salesOrder.amount}.`);
        }
        logger_1.logger.info(`Sales order #${referenceId} approval chain complete — status set to APPROVED`);
    }
    // Notify purchase clerks that the chain is complete
    await (0, notification_service_1.notifyRole)('purchase_clerk', `${module} Approval Complete`, `${module} #${referenceId} has passed all approval levels and is ready for the next step.`);
    // Broadcast SSE
    sse_service_1.sseService.broadcast(sse_service_1.SSE_EVENTS.APPROVAL_CHAIN_COMPLETE, {
        module,
        referenceId,
        approvedBy: approverId,
    });
}
// ─── Handle Rejection ───────────────────────────────────────────────────────
async function handleApprovalRejected(module, referenceId, _rejectedBy, comments) {
    if (isModule(module, 'Quotations')) {
        await prisma_1.prisma.quotation.update({
            where: { id: referenceId },
            data: { status: 'REJECTED' },
        }).catch(() => {
            logger_1.logger.warn(`Could not update quotation ${referenceId} status`);
        });
        const quotation = await prisma_1.prisma.quotation.findUnique({
            where: { id: referenceId },
            include: { rfq: true },
        });
        if (quotation) {
            await (0, notification_service_1.notifyVendor)(quotation.vendorId, 'QUOTATION_REJECTED', 'Quotation Rejected', `Your quotation for RFQ #${quotation.rfq.rfqNumber} was not approved. ${comments || ''}`, { rfqId: quotation.rfqId, quotationId: quotation.id });
        }
    }
    // ── PurchaseOrders Rejection ───────────────────────────────────────────────
    if (isModule(module, 'PurchaseOrders')) {
        await prisma_1.prisma.purchaseOrder.update({
            where: { id: referenceId },
            data: { status: 'CANCELLED' },
        }).catch(() => {
            logger_1.logger.warn(`Could not update PO ${referenceId} status on rejection`);
        });
        const po = await prisma_1.prisma.purchaseOrder.findUnique({
            where: { id: referenceId },
            include: { vendor: true, rfq: true },
        });
        if (po) {
            await (0, notification_service_1.notifyRole)('purchase_clerk', 'PO Rejected', `PO #${po.poNumber} for ${po.vendor.name} (RFQ #${po.rfq.rfqNumber}) has been rejected. Reason: ${comments || 'No reason provided.'}`);
        }
        logger_1.logger.info(`PO #${referenceId} rejected — status set to CANCELLED`);
    }
    // ── AccountsPayable Rejection ─────────────────────────────────────────────
    if (isModule(module, 'AccountsPayable')) {
        await prisma_1.prisma.invoice.update({
            where: { id: referenceId },
            data: { status: 'REJECTED' },
        }).catch(() => {
            logger_1.logger.warn(`Could not update invoice ${referenceId} status on rejection`);
        });
        const invoice = await prisma_1.prisma.invoice.findUnique({
            where: { id: referenceId },
            include: { vendor: true, purchaseOrder: true },
        });
        if (invoice) {
            await (0, notification_service_1.notifyRole)('finance_approver', 'Invoice Rejected', `Invoice #${invoice.invoiceNumber} for ${invoice.vendor.name} (PO #${invoice.purchaseOrder.poNumber}) has been rejected. Reason: ${comments || 'No reason provided.'}`);
            await (0, notification_service_1.notifyVendor)(invoice.vendorId, 'INVOICE_REJECTED', 'Invoice Rejected', `Your invoice #${invoice.invoiceNumber} has been rejected. ${comments || ''}`, { invoiceId: invoice.id, invoiceNumber: invoice.invoiceNumber });
        }
        logger_1.logger.info(`Invoice #${referenceId} rejected — status set to REJECTED`);
    }
    // ── Payments Rejection ───────────────────────────────────────────────────
    if (isModule(module, 'Payments')) {
        await prisma_1.prisma.$executeRaw `
      UPDATE "payments"
      SET "status" = 'CANCELLED', "updated_at" = ${new Date()}
      WHERE "id" = ${referenceId}
    `.catch(() => {
            logger_1.logger.warn(`Could not update payment ${referenceId} status on rejection`);
        });
        const payments = await prisma_1.prisma.$queryRaw `
      SELECT "payment_number" AS "paymentNumber", "vendor_name" AS "vendorName"
      FROM "payments"
      WHERE "id" = ${referenceId}
    `;
        const payment = payments[0];
        if (payment) {
            await (0, notification_service_1.notifyRole)('finance_approver', 'Payment Rejected', `Payment #${payment.paymentNumber} for ${payment.vendorName} has been rejected. Reason: ${comments || 'No reason provided.'}`);
        }
        logger_1.logger.info(`Payment #${referenceId} rejected — status set to CANCELLED`);
    }
    // ── SalesOrders Rejection ────────────────────────────────────────────────
    if (isModule(module, 'SalesOrders')) {
        await prisma_1.prisma.$executeRaw `
      UPDATE "sales_orders"
      SET "status" = 'REJECTED', "updated_at" = ${new Date()}
      WHERE "id" = ${referenceId}
    `.catch(() => {
            logger_1.logger.warn(`Could not update sales order ${referenceId} status on rejection`);
        });
        const salesOrders = await prisma_1.prisma.$queryRaw `
      SELECT "so_number" AS "soNumber", "customer_name" AS "customerName"
      FROM "sales_orders"
      WHERE "id" = ${referenceId}
    `;
        const salesOrder = salesOrders[0];
        if (salesOrder) {
            await (0, notification_service_1.notifyRole)('sales_manager', 'Sales Order Rejected', `Sales Order #${salesOrder.soNumber} for ${salesOrder.customerName} has been rejected. Reason: ${comments || 'No reason provided.'}`);
        }
        logger_1.logger.info(`Sales order #${referenceId} rejected — status set to REJECTED`);
    }
    // Notify the original creator
    const firstApproval = await prisma_1.prisma.requestApproval.findFirst({
        where: { module, referenceId },
        orderBy: { createdAt: 'asc' },
    });
    if (firstApproval?.createdById) {
        await (0, notification_service_1.notifyUser)(firstApproval.createdById, `${module} Rejected`, `${module} #${referenceId} has been rejected. ${comments || ''}`);
    }
}
// ─── Check Expired Approvals (called by scheduler) ─────────────────────────
/**
 * Auto-forward expired approvals to the next level.
 * If no next level exists, mark as AUTO_EXPIRED.
 */
async function checkExpiredApprovals() {
    const now = new Date();
    const expired = await prisma_1.prisma.requestApproval.findMany({
        where: {
            status: 'PENDING',
            deadline: { lt: now },
        },
        include: { level: true },
    });
    if (expired.length === 0)
        return 0;
    let forwarded = 0;
    for (const approval of expired) {
        const { module, referenceId } = approval;
        // Find next level
        const allLevels = await prisma_1.prisma.approvalLevel.findMany({
            where: { module: { in: moduleAliases(module) } },
            orderBy: { levelNumber: 'asc' },
        });
        const documentValue = await getDocumentValue(module, referenceId);
        let levels = filterLevelsByValue(allLevels, documentValue);
        let currentIdx = levels.findIndex((l) => l.id === approval.levelId);
        if (currentIdx === -1) {
            levels = allLevels;
            currentIdx = allLevels.findIndex((l) => l.id === approval.levelId);
        }
        const nextLevel = currentIdx === -1 ? undefined : levels[currentIdx + 1];
        // Mark current as auto-forwarded
        await prisma_1.prisma.requestApproval.update({
            where: { id: approval.id },
            data: {
                status: 'AUTO_FORWARDED',
                actionAt: now,
                comments: `Auto-forwarded: approver did not act within ${approval.level.timeLimitHours}h deadline.`,
            },
        });
        if (nextLevel) {
            const deadline = new Date(now.getTime() + nextLevel.timeLimitHours * 60 * 60 * 1000);
            await prisma_1.prisma.requestApproval.create({
                data: {
                    module,
                    referenceId,
                    levelId: nextLevel.id,
                    status: 'PENDING',
                    createdById: approval.createdById,
                    deadline,
                },
            });
            await (0, notification_service_1.notifyRole)(nextLevel.requiredRole, `${module} Auto-Forwarded — Level ${nextLevel.levelNumber}`, `${module} #${referenceId} was auto-forwarded from Level ${approval.level.levelNumber} (deadline expired). Now at Level ${nextLevel.levelNumber}.`);
            sse_service_1.sseService.broadcast(sse_service_1.SSE_EVENTS.APPROVAL_AUTO_FORWARDED, {
                module,
                referenceId,
                fromLevel: approval.level.levelNumber,
                toLevel: nextLevel.levelNumber,
            });
            forwarded++;
        }
        else {
            // Last level expired — mark as auto-expired, notify
            await (0, notification_service_1.notifyRole)('Super Admin', `${module} Approval Expired`, `${module} #${referenceId} expired at the final approval level (Level ${approval.level.levelNumber}). Manual intervention required.`);
        }
        await (0, audit_middleware_1.createAuditEntry)(null, `APPROVAL_AUTO_FORWARDED: ${module}#${referenceId} from L${approval.level.levelNumber}`, 'APPROVAL');
    }
    if (forwarded > 0) {
        logger_1.logger.info(`Scheduler: auto-forwarded ${forwarded} expired approval(s)`);
    }
    return forwarded;
}
// ─── Get Approval Chain Status ──────────────────────────────────────────────
async function getApprovalChainStatus(module, referenceId) {
    const allLevels = await prisma_1.prisma.approvalLevel.findMany({
        where: { module: { in: moduleAliases(module) } },
        orderBy: { levelNumber: 'asc' },
    });
    const documentValue = await getDocumentValue(module, referenceId);
    const routedLevels = filterLevelsByValue(allLevels, documentValue);
    const approvals = await prisma_1.prisma.requestApproval.findMany({
        where: { module: { in: moduleAliases(module) }, referenceId },
        include: {
            level: true,
            approver: { select: { id: true, fullName: true } },
        },
        orderBy: { createdAt: 'asc' },
    });
    const levels = routedLevels.map((level) => {
        const approval = approvals.find((a) => a.levelId === level.id);
        return {
            levelNumber: level.levelNumber,
            requiredRole: level.requiredRole,
            timeLimitHours: level.timeLimitHours,
            status: approval?.status || 'NOT_STARTED',
            approverId: approval?.approverId || null,
            approverName: approval?.approver?.fullName || null,
            comments: approval?.comments || null,
            actionAt: approval?.actionAt || null,
            deadline: approval?.deadline || null,
            createdAt: approval?.createdAt || level.createdAt,
        };
    });
    const pendingLevel = levels.find((l) => l.status === 'PENDING');
    const currentLevel = pendingLevel ? pendingLevel.levelNumber : routedLevels.length;
    const isComplete = approvals.length > 0 && approvals.every((a) => a.status === 'APPROVED' || a.status === 'AUTO_FORWARDED');
    const isRejected = approvals.some((a) => a.status === 'REJECTED');
    return {
        levels,
        currentLevel,
        totalLevels: routedLevels.length,
        isComplete: isComplete && approvals.some((a) => a.status === 'APPROVED'),
        isRejected,
    };
}
//# sourceMappingURL=approval-workflow.service.js.map