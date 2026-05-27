"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.vendorListRFQs = vendorListRFQs;
exports.vendorListQuotations = vendorListQuotations;
exports.vendorGetRFQ = vendorGetRFQ;
exports.submitQuotation = submitQuotation;
exports.updateQuotation = updateQuotation;
exports.vendorGetERPData = vendorGetERPData;
exports.vendorGetNotifications = vendorGetNotifications;
exports.vendorMarkNotificationRead = vendorMarkNotificationRead;
exports.vendorMarkAllNotificationsRead = vendorMarkAllNotificationsRead;
const prisma_1 = require("../utils/prisma");
const response_1 = require("../utils/response");
const validators_1 = require("../validators");
const audit_middleware_1 = require("../middleware/audit.middleware");
const sse_service_1 = require("../services/sse.service");
const webhook_service_1 = require("../services/webhook.service");
const erp_1 = require("../erp");
const approval_workflow_service_1 = require("../services/approval-workflow.service");
const notification_service_1 = require("../services/notification.service");
// ─── List RFQs for Vendor ─────────────────────────────────────────────────
async function vendorListRFQs(req, res) {
    const vendorId = req.vendor.id;
    const { page, limit, skip } = (0, response_1.parsePagination)(req.query);
    const invites = await prisma_1.prisma.rFQVendor.findMany({
        where: {
            vendorId,
            status: { not: 'DECLINED' },
            rfq: { status: { in: ['SENT', 'QUOTATIONS_RECEIVED', 'CLOSED', 'CANCELLED'] } },
        },
        skip,
        take: limit,
        orderBy: { invitationSentAt: 'desc' },
        include: {
            rfq: {
                include: {
                    items: true,
                    _count: { select: { quotations: true } },
                },
            },
        },
    });
    const rfqs = await Promise.all(invites.map(async (inv) => {
        const myQuotation = await prisma_1.prisma.quotation.findFirst({
            where: { rfqId: inv.rfqId, vendorId },
            select: { id: true },
        });
        return {
            ...inv.rfq,
            inviteStatus: inv.status,
            invitationSentAt: inv.invitationSentAt,
            hasSubmittedQuotation: !!myQuotation,
        };
    }));
    (0, response_1.sendSuccess)(res, { rfqs, total: rfqs.length, page, limit });
}
// ─── List vendor's submitted quotations (history) ─────────────────────────
async function vendorListQuotations(req, res) {
    const vendorId = req.vendor.id;
    const quotations = await prisma_1.prisma.quotation.findMany({
        where: { vendorId },
        orderBy: { submittedAt: 'desc' },
        include: {
            rfq: { select: { id: true, rfqNumber: true, title: true, status: true, closingDate: true } },
            items: true,
        },
    });
    const rfqIds = [...new Set(quotations.map((q) => q.rfqId))];
    const rfqItems = rfqIds.length > 0
        ? await prisma_1.prisma.rFQItem.findMany({ where: { rfqId: { in: rfqIds } } })
        : [];
    const itemById = new Map(rfqItems.map((i) => [i.id, i]));
    const result = quotations.map((q) => ({
        id: q.id,
        rfqId: q.rfqId,
        vendorId: q.vendorId,
        totalPrice: Number(q.totalPrice),
        leadTimeDays: q.leadTimeDays,
        paymentTerms: q.paymentTerms,
        score: q.score,
        status: q.status,
        submittedAt: q.submittedAt,
        rfq: q.rfq,
        items: q.items.map((line) => {
            const rfqItem = itemById.get(line.rfqItemId);
            return {
                id: line.id,
                rfqItemId: line.rfqItemId,
                itemName: rfqItem?.itemName || 'Line item',
                description: rfqItem?.description,
                quantity: rfqItem?.quantity ?? 0,
                unit: rfqItem?.unit || 'Pcs',
                unitPrice: Number(line.unitPrice),
                totalPrice: Number(line.totalPrice),
            };
        }),
    }));
    (0, response_1.sendSuccess)(res, { quotations: result, total: result.length });
}
// ─── Get RFQ Details (Vendor View) ────────────────────────────────────────
async function vendorGetRFQ(req, res) {
    const vendorId = req.vendor.id;
    const rfqId = parseInt(req.params.rfqId);
    const invite = await prisma_1.prisma.rFQVendor.findUnique({
        where: { rfqId_vendorId: { rfqId, vendorId } },
    });
    if (!invite || invite.status === 'DECLINED') {
        (0, response_1.sendError)(res, 'Access denied to this RFQ', 'FORBIDDEN', 403);
        return;
    }
    const rfq = await prisma_1.prisma.rFQ.findUnique({
        where: { id: rfqId },
        include: { items: true },
    });
    if (!rfq) {
        (0, response_1.sendError)(res, 'RFQ not found', 'NOT_FOUND', 404);
        return;
    }
    // Include vendor's own quotation if exists
    const myQuotation = await prisma_1.prisma.quotation.findFirst({
        where: { rfqId, vendorId },
        include: { items: true },
    });
    (0, response_1.sendSuccess)(res, { rfq, myQuotation, inviteStatus: invite.status });
}
// ─── Submit Quotation ─────────────────────────────────────────────────────
async function submitQuotation(req, res) {
    const { data, errors } = (0, validators_1.validate)(validators_1.submitQuotationSchema, req.body);
    if (errors) {
        (0, response_1.sendError)(res, errors, 'VALIDATION_ERROR');
        return;
    }
    const vendorId = req.vendor.id;
    const rfqId = parseInt(req.params.rfqId);
    const invite = await prisma_1.prisma.rFQVendor.findUnique({
        where: { rfqId_vendorId: { rfqId, vendorId } },
    });
    if (!invite) {
        (0, response_1.sendError)(res, 'Not invited to this RFQ', 'FORBIDDEN', 403);
        return;
    }
    const rfq = await prisma_1.prisma.rFQ.findUnique({ where: { id: rfqId } });
    if (!rfq || !['SENT', 'QUOTATIONS_RECEIVED'].includes(rfq.status)) {
        (0, response_1.sendError)(res, 'RFQ is not accepting quotations', 'INVALID_STATUS');
        return;
    }
    // Check for existing quotation
    const existing = await prisma_1.prisma.quotation.findFirst({ where: { rfqId, vendorId } });
    if (existing) {
        (0, response_1.sendError)(res, 'Quotation already submitted. Use PUT to update.', 'DUPLICATE');
        return;
    }
    const quotation = await prisma_1.prisma.quotation.create({
        data: {
            rfqId,
            vendorId,
            totalPrice: data.totalPrice,
            leadTimeDays: data.leadTimeDays,
            paymentTerms: data.paymentTerms,
            status: 'SUBMITTED',
            items: {
                create: data.items.map((item) => ({
                    rfqItemId: item.rfqItemId,
                    unitPrice: item.unitPrice,
                    totalPrice: item.totalPrice,
                })),
            },
        },
        include: { items: true, vendor: { select: { id: true, name: true, email: true } } },
    });
    // Update invite status
    await prisma_1.prisma.rFQVendor.update({
        where: { rfqId_vendorId: { rfqId, vendorId } },
        data: { status: 'QUOTATION_SUBMITTED', quotationSubmittedAt: new Date() },
    });
    // Update RFQ status if not already
    if (rfq.status === 'SENT') {
        await prisma_1.prisma.rFQ.update({ where: { id: rfqId }, data: { status: 'QUOTATIONS_RECEIVED' } });
    }
    const vendorName = quotation.vendor.name;
    const priceLabel = Number(data.totalPrice).toLocaleString('en-IN');
    // Persisted notifications + SSE for procurement team
    const adminMsg = `${vendorName} submitted a quotation (₹${priceLabel}) for RFQ ${rfq.rfqNumber} — "${rfq.title}".`;
    await Promise.all([
        (0, notification_service_1.notifyRole)('purchase_clerk', `Quotation received: ${rfq.rfqNumber}`, adminMsg),
        (0, notification_service_1.notifyRole)('admin', `Quotation received: ${rfq.rfqNumber}`, adminMsg),
    ]);
    const clerks = await prisma_1.prisma.userRole.findMany({
        where: { role: { roleName: { in: ['purchase_clerk', 'admin'] } } },
    });
    clerks.forEach((ur) => {
        sse_service_1.sseService.sendToUser(ur.userId, sse_service_1.SSE_EVENTS.QUOTATION_RECEIVED, {
            rfqId,
            rfqNumber: rfq.rfqNumber,
            vendorName,
            quotationId: quotation.id,
        });
    });
    // Create vendor notification confirming submission
    await (0, notification_service_1.notifyVendor)(vendorId, 'QUOTATION_SUBMITTED', 'Quotation Submitted', `Your quotation for RFQ #${rfq.rfqNumber} has been submitted successfully and is now under review.`, { rfqId, quotationId: quotation.id });
    // Initiate approval workflow for this quotation
    await (0, approval_workflow_service_1.initiateApproval)('Quotations', quotation.id, null);
    await (0, audit_middleware_1.createAuditEntry)(null, `QUOTATION_SUBMITTED: RFQ#${rfqId} by Vendor#${vendorId}`, 'QUOTATION');
    await (0, webhook_service_1.emitWebhook)(webhook_service_1.WEBHOOK_EVENTS.QUOTATION_SUBMITTED, quotation);
    (0, response_1.sendSuccess)(res, quotation, 'Quotation submitted successfully', 201);
}
// ─── Update Quotation ─────────────────────────────────────────────────────
async function updateQuotation(req, res) {
    const { data, errors } = (0, validators_1.validate)(validators_1.submitQuotationSchema, req.body);
    if (errors) {
        (0, response_1.sendError)(res, errors, 'VALIDATION_ERROR');
        return;
    }
    const vendorId = req.vendor.id;
    const rfqId = parseInt(req.params.rfqId);
    const existing = await prisma_1.prisma.quotation.findFirst({ where: { rfqId, vendorId } });
    if (!existing) {
        (0, response_1.sendError)(res, 'No quotation found to update', 'NOT_FOUND', 404);
        return;
    }
    const updated = await prisma_1.prisma.quotation.update({
        where: { id: existing.id },
        data: {
            totalPrice: data.totalPrice,
            leadTimeDays: data.leadTimeDays,
            paymentTerms: data.paymentTerms,
            items: {
                deleteMany: {},
                create: data.items.map((item) => ({
                    rfqItemId: item.rfqItemId,
                    unitPrice: item.unitPrice,
                    totalPrice: item.totalPrice,
                })),
            },
        },
        include: { items: true },
    });
    (0, response_1.sendSuccess)(res, updated, 'Quotation updated');
}
// ─── Get Vendor POs & Invoices from ERP ──────────────────────────────────
async function vendorGetERPData(req, res) {
    const vendorId = req.vendor.id;
    const vendor = await prisma_1.prisma.vendor.findUnique({ where: { id: vendorId } });
    if (!vendor) {
        (0, response_1.sendError)(res, 'Vendor not found', 'NOT_FOUND', 404);
        return;
    }
    const erp = (0, erp_1.getERPConnector)();
    const erpName = (0, erp_1.getActiveERPName)();
    if (!erp.isEnabled()) {
        (0, response_1.sendSuccess)(res, { erpEnabled: false, invoices: [], documents: [] });
        return;
    }
    const vendorCode = vendor.email.split('@')[0]; // Use email prefix as vendor code
    const [invoices, documents] = await Promise.all([
        erp.getInvoices(vendorCode),
        erp.getDocuments(vendorCode),
    ]);
    (0, response_1.sendSuccess)(res, { erpEnabled: true, erpName, invoices, documents });
}
// ─── Vendor Notifications ─────────────────────────────────────────────────
async function vendorGetNotifications(req, res) {
    const vendorId = req.vendor.id;
    const { page, limit, skip } = (0, response_1.parsePagination)(req.query);
    const [notifications, total, unreadCount] = await Promise.all([
        prisma_1.prisma.vendorNotification.findMany({
            where: { vendorId },
            skip,
            take: limit,
            orderBy: { createdAt: 'desc' },
        }),
        prisma_1.prisma.vendorNotification.count({ where: { vendorId } }),
        prisma_1.prisma.vendorNotification.count({ where: { vendorId, isRead: false } }),
    ]);
    (0, response_1.sendSuccess)(res, { notifications, total, unreadCount, page, limit });
}
async function vendorMarkNotificationRead(req, res) {
    const notificationId = parseInt(req.params.notificationId);
    const vendorId = req.vendor.id;
    const row = await prisma_1.prisma.vendorNotification.findFirst({
        where: { id: notificationId, vendorId },
    });
    if (!row) {
        (0, response_1.sendError)(res, 'Notification not found', 'NOT_FOUND', 404);
        return;
    }
    await (0, notification_service_1.markVendorNotificationRead)(notificationId);
    (0, response_1.sendSuccess)(res, null, 'Notification marked as read');
}
async function vendorMarkAllNotificationsRead(req, res) {
    const vendorId = req.vendor.id;
    await (0, notification_service_1.markAllVendorNotificationsRead)(vendorId);
    (0, response_1.sendSuccess)(res, null, 'All notifications marked as read');
}
//# sourceMappingURL=vendor-portal.controller.js.map