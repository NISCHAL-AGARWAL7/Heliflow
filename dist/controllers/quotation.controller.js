"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.listQuotations = listQuotations;
exports.getQuotation = getQuotation;
exports.updateQuotationStatus = updateQuotationStatus;
exports.sendQuotationToApproval = sendQuotationToApproval;
const prisma_1 = require("../utils/prisma");
const response_1 = require("../utils/response");
const validators_1 = require("../validators");
const audit_middleware_1 = require("../middleware/audit.middleware");
const sse_service_1 = require("../services/sse.service");
const approval_workflow_service_1 = require("../services/approval-workflow.service");
const notification_service_1 = require("../services/notification.service");
const QUOTATION_APPROVAL_MODULES = ['Quotations', 'Quotation', 'QUOTATION', 'Quotation Approval'];
// ─── List All Quotations ────────────────────────────────────────────────────
async function listQuotations(req, res) {
    const { page, limit, skip } = (0, response_1.parsePagination)(req.query);
    const status = req.query.status || '';
    const search = req.query.search || '';
    const rfqId = req.query.rfqId ? parseInt(req.query.rfqId) : undefined;
    const where = {};
    if (status && status !== 'ALL')
        where.status = status;
    if (rfqId)
        where.rfqId = rfqId;
    if (search) {
        where.OR = [
            { vendor: { name: { contains: search, mode: 'insensitive' } } },
            { rfq: { rfqNumber: { contains: search, mode: 'insensitive' } } },
            { rfq: { title: { contains: search, mode: 'insensitive' } } },
        ];
    }
    const [quotations, total] = await Promise.all([
        prisma_1.prisma.quotation.findMany({
            where,
            skip,
            take: limit,
            orderBy: { submittedAt: 'desc' },
            include: {
                vendor: { select: { id: true, name: true, email: true } },
                rfq: { select: { id: true, rfqNumber: true, title: true, priority: true, department: true } },
                items: true,
            },
        }),
        prisma_1.prisma.quotation.count({ where }),
    ]);
    (0, response_1.sendSuccess)(res, { quotations, total, page, limit, pages: Math.ceil(total / limit) });
}
// ─── Get Single Quotation ───────────────────────────────────────────────────
async function getQuotation(req, res) {
    const quotationId = parseInt(req.params.id);
    const quotation = await prisma_1.prisma.quotation.findUnique({
        where: { id: quotationId },
        include: {
            vendor: { select: { id: true, name: true, email: true } },
            rfq: {
                select: {
                    id: true, rfqNumber: true, title: true, description: true,
                    priority: true, department: true, currency: true, closingDate: true,
                    status: true, items: true,
                },
            },
            items: true,
        },
    });
    if (!quotation) {
        (0, response_1.sendError)(res, 'Quotation not found', 'NOT_FOUND', 404);
        return;
    }
    (0, response_1.sendSuccess)(res, quotation);
}
// ─── Update Quotation Status ────────────────────────────────────────────────
async function updateQuotationStatus(req, res) {
    const quotationId = parseInt(req.params.id);
    const parsed = (0, validators_1.validate)(validators_1.updateQuotationStatusSchema, req.body);
    if (!parsed.ok) {
        (0, response_1.sendError)(res, parsed.errors, 'VALIDATION_ERROR');
        return;
    }
    const data = parsed.data;
    const validData = parsed.data;
    const quotation = await prisma_1.prisma.quotation.findUnique({
        where: { id: quotationId },
        include: { rfq: true, vendor: true },
    });
    if (!quotation) {
        (0, response_1.sendError)(res, 'Quotation not found', 'NOT_FOUND', 404);
        return;
    }
    const updated = await prisma_1.prisma.quotation.update({
        where: { id: quotationId },
        data: { status: validData.status },
        include: { vendor: { select: { id: true, name: true } }, rfq: { select: { rfqNumber: true } } },
    });
    // Notify the vendor about the status change
    await (0, notification_service_1.notifyVendor)(quotation.vendorId, 'QUOTATION_STATUS_CHANGED', `Quotation Status: ${validData.status}`, `Your quotation for RFQ #${quotation.rfq.rfqNumber} has been updated to "${validData.status}".`, { rfqId: quotation.rfqId, quotationId: quotation.id, newStatus: validData.status });
    // Broadcast SSE to internal users
    sse_service_1.sseService.broadcast(sse_service_1.SSE_EVENTS.QUOTATION_STATUS_CHANGED, {
        quotationId,
        vendorName: updated.vendor.name,
        rfqNumber: updated.rfq.rfqNumber,
        newStatus: validData.status,
    });
    await (0, audit_middleware_1.createAuditEntry)(req.user.id, `QUOTATION_STATUS: Q#${quotationId} → ${validData.status}`, 'QUOTATION');
    (0, response_1.sendSuccess)(res, updated, `Quotation status updated to ${validData.status}`);
}
// ─── Send Quotation to Approval Queue ───────────────────────────────────────
async function sendQuotationToApproval(req, res) {
    const quotationId = parseInt(req.params.id);
    const quotation = await prisma_1.prisma.quotation.findUnique({
        where: { id: quotationId },
        include: { rfq: true },
    });
    if (!quotation) {
        (0, response_1.sendError)(res, 'Quotation not found', 'NOT_FOUND', 404);
        return;
    }
    // Check if already in approval
    const existingApproval = await prisma_1.prisma.requestApproval.findFirst({
        where: { module: { in: QUOTATION_APPROVAL_MODULES }, referenceId: quotationId, status: 'PENDING' },
    });
    if (existingApproval) {
        (0, response_1.sendError)(res, 'Quotation is already in the approval queue', 'DUPLICATE');
        return;
    }
    await (0, approval_workflow_service_1.initiateApproval)('Quotations', quotationId, req.user.id);
    await prisma_1.prisma.quotation.update({
        where: { id: quotationId },
        data: { status: 'UNDER_REVIEW' },
    });
    await (0, audit_middleware_1.createAuditEntry)(req.user.id, `QUOTATION_SENT_TO_APPROVAL: Q#${quotationId}`, 'QUOTATION');
    (0, response_1.sendSuccess)(res, null, 'Quotation sent to approval queue');
}
//# sourceMappingURL=quotation.controller.js.map