"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.listApprovals = listApprovals;
exports.approveRequest = approveRequest;
exports.rejectRequest = rejectRequest;
exports.returnRequest = returnRequest;
exports.getApprovalChain = getApprovalChain;
const prisma_1 = require("../utils/prisma");
const response_1 = require("../utils/response");
const audit_middleware_1 = require("../middleware/audit.middleware");
const approval_workflow_service_1 = require("../services/approval-workflow.service");
const APPROVAL_MODULE_ALIASES = {
    Quotations: ['Quotations', 'Quotation', 'QUOTATION', 'Quotation Approval'],
    Quotation: ['Quotations', 'Quotation', 'QUOTATION', 'Quotation Approval'],
    QUOTATION: ['Quotations', 'Quotation', 'QUOTATION', 'Quotation Approval'],
    'Quotation Approval': ['Quotations', 'Quotation', 'QUOTATION', 'Quotation Approval'],
    PurchaseOrders: ['PurchaseOrders', 'PurchaseOrder', 'Purchase Orders', 'PO Approval'],
    PurchaseOrder: ['PurchaseOrders', 'PurchaseOrder', 'Purchase Orders', 'PO Approval'],
    'Purchase Orders': ['PurchaseOrders', 'PurchaseOrder', 'Purchase Orders', 'PO Approval'],
    'PO Approval': ['PurchaseOrders', 'PurchaseOrder', 'Purchase Orders', 'PO Approval'],
};
function approvalModuleAliases(module) {
    return APPROVAL_MODULE_ALIASES[module] || [module];
}
// ─── List Approval Requests ─────────────────────────────────────────────────
async function listApprovals(req, res) {
    const { page, limit, skip } = (0, response_1.parsePagination)(req.query);
    const status = req.query.status || '';
    const search = req.query.search || '';
    const module = req.query.module || '';
    const where = {};
    if (status && status !== 'ALL') {
        where.status = status;
    }
    if (module) {
        where.module = { in: approvalModuleAliases(module) };
    }
    if (!req.user.roles.includes('Super Admin')) {
        where.level = { requiredRole: { in: req.user.roles } };
    }
    const [approvals, total] = await Promise.all([
        prisma_1.prisma.requestApproval.findMany({
            where,
            skip,
            take: limit,
            orderBy: { id: 'desc' },
            include: {
                level: true,
                approver: {
                    select: { id: true, fullName: true, username: true, email: true },
                },
                createdBy: {
                    select: { id: true, fullName: true, username: true, email: true },
                },
            },
        }),
        prisma_1.prisma.requestApproval.count({ where }),
    ]);
    const moduleAliases = [...new Set(approvals.flatMap((a) => approvalModuleAliases(a.module)))];
    const levels = moduleAliases.length > 0
        ? await prisma_1.prisma.approvalLevel.findMany({
            where: { module: { in: moduleAliases } },
            select: { module: true },
        })
        : [];
    const enriched = approvals.map((a) => ({
        ...a,
        totalLevels: levels.filter((level) => approvalModuleAliases(a.module).includes(level.module)).length,
    }));
    (0, response_1.sendSuccess)(res, { approvals: enriched, total, page, limit });
}
// ─── Approve Request ────────────────────────────────────────────────────────
async function approveRequest(req, res) {
    const approvalId = parseInt(req.params.id);
    const comments = req.body.comments ?? req.body.comment;
    // Verify user has the required role
    const approval = await prisma_1.prisma.requestApproval.findUnique({
        where: { id: approvalId },
        include: { level: true },
    });
    if (!approval) {
        (0, response_1.sendError)(res, 'Approval request not found', 'NOT_FOUND', 404);
        return;
    }
    if (approval.status !== 'PENDING') {
        (0, response_1.sendError)(res, 'Only pending requests can be approved', 'INVALID_STATUS');
        return;
    }
    const hasRole = req.user.roles.includes(approval.level.requiredRole) || req.user.roles.includes('Super Admin');
    if (!hasRole) {
        (0, response_1.sendError)(res, `Requires role: ${approval.level.requiredRole}`, 'FORBIDDEN', 403);
        return;
    }
    const result = await (0, approval_workflow_service_1.processApprovalAction)(approvalId, 'APPROVED', req.user.id, comments);
    if (!result.success) {
        (0, response_1.sendError)(res, result.message, 'PROCESSING_ERROR');
        return;
    }
    (0, response_1.sendSuccess)(res, { message: result.message, nextLevel: result.nextLevel }, result.message);
}
// ─── Reject Request ─────────────────────────────────────────────────────────
async function rejectRequest(req, res) {
    const approvalId = parseInt(req.params.id);
    const comments = req.body.comments ?? req.body.comment;
    if (!comments?.trim()) {
        (0, response_1.sendError)(res, 'Comments are required when rejecting', 'VALIDATION_ERROR');
        return;
    }
    const approval = await prisma_1.prisma.requestApproval.findUnique({
        where: { id: approvalId },
        include: { level: true },
    });
    if (!approval) {
        (0, response_1.sendError)(res, 'Approval request not found', 'NOT_FOUND', 404);
        return;
    }
    if (approval.status !== 'PENDING') {
        (0, response_1.sendError)(res, 'Only pending requests can be rejected', 'INVALID_STATUS');
        return;
    }
    const result = await (0, approval_workflow_service_1.processApprovalAction)(approvalId, 'REJECTED', req.user.id, comments);
    if (!result.success) {
        (0, response_1.sendError)(res, result.message, 'PROCESSING_ERROR');
        return;
    }
    await (0, audit_middleware_1.createAuditEntry)(req.user.id, `APPROVAL_REJECTED: ${approval.module}#${approval.referenceId}`, 'APPROVAL');
    (0, response_1.sendSuccess)(res, { message: result.message }, result.message);
}
// ─── Return Request ─────────────────────────────────────────────────────────
async function returnRequest(req, res) {
    const approvalId = parseInt(req.params.id);
    const comments = req.body.comments ?? req.body.comment;
    if (!comments?.trim()) {
        (0, response_1.sendError)(res, 'Comments are required when returning', 'VALIDATION_ERROR');
        return;
    }
    const approval = await prisma_1.prisma.requestApproval.findUnique({
        where: { id: approvalId },
    });
    if (!approval) {
        (0, response_1.sendError)(res, 'Approval request not found', 'NOT_FOUND', 404);
        return;
    }
    if (approval.status !== 'PENDING') {
        (0, response_1.sendError)(res, 'Only pending requests can be returned', 'INVALID_STATUS');
        return;
    }
    const result = await (0, approval_workflow_service_1.processApprovalAction)(approvalId, 'RETURNED', req.user.id, comments);
    if (!result.success) {
        (0, response_1.sendError)(res, result.message, 'PROCESSING_ERROR');
        return;
    }
    (0, response_1.sendSuccess)(res, { message: result.message }, result.message);
}
// ─── Get Approval Chain ────────────────────────────────────────────────────
async function getApprovalChain(req, res) {
    const { module, referenceId } = req.params;
    const chain = await (0, approval_workflow_service_1.getApprovalChainStatus)(module, parseInt(referenceId));
    (0, response_1.sendSuccess)(res, chain);
}
//# sourceMappingURL=approvals.controller.js.map