import { Response } from 'express';
import { prisma } from '../utils/prisma';
import { AuthRequest } from '../types';
import { sendSuccess, sendError, parsePagination } from '../utils/response';
import { createAuditEntry } from '../middleware/audit.middleware';
import {
  processApprovalAction,
  getApprovalChainStatus,
} from '../services/approval-workflow.service';

const APPROVAL_MODULE_ALIASES: Record<string, string[]> = {
  Quotations: ['Quotations', 'Quotation', 'QUOTATION', 'Quotation Approval'],
  Quotation: ['Quotations', 'Quotation', 'QUOTATION', 'Quotation Approval'],
  QUOTATION: ['Quotations', 'Quotation', 'QUOTATION', 'Quotation Approval'],
  'Quotation Approval': ['Quotations', 'Quotation', 'QUOTATION', 'Quotation Approval'],
  PurchaseOrders: ['PurchaseOrders', 'PurchaseOrder', 'Purchase Orders', 'PO Approval'],
  PurchaseOrder: ['PurchaseOrders', 'PurchaseOrder', 'Purchase Orders', 'PO Approval'],
  'Purchase Orders': ['PurchaseOrders', 'PurchaseOrder', 'Purchase Orders', 'PO Approval'],
  'PO Approval': ['PurchaseOrders', 'PurchaseOrder', 'Purchase Orders', 'PO Approval'],
};

function approvalModuleAliases(module: string): string[] {
  return APPROVAL_MODULE_ALIASES[module] || [module];
}

// ─── List Approval Requests ─────────────────────────────────────────────────
export async function listApprovals(req: AuthRequest, res: Response): Promise<void> {
  const { page, limit, skip } = parsePagination(req.query as Record<string, unknown>);
  const status = (req.query.status as string) || '';
  const search = (req.query.search as string) || '';
  const module = (req.query.module as string) || '';

  const where: any = {};
  if (status && status !== 'ALL') {
    where.status = status;
  }
  if (module) {
    where.module = { in: approvalModuleAliases(module) };
  }
  if (!req.user!.roles.includes('Super Admin')) {
    where.level = { requiredRole: { in: req.user!.roles } };
  }

  const [approvals, total] = await Promise.all([
    prisma.requestApproval.findMany({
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
    prisma.requestApproval.count({ where }),
  ]);

  const moduleAliases = [...new Set(approvals.flatMap((a) => approvalModuleAliases(a.module)))];
  const levels =
    moduleAliases.length > 0
      ? await prisma.approvalLevel.findMany({
          where: { module: { in: moduleAliases } },
          select: { module: true },
        })
      : [];

  const enriched = approvals.map((a) => ({
    ...a,
    totalLevels: levels.filter((level) => approvalModuleAliases(a.module).includes(level.module)).length,
  }));

  sendSuccess(res, { approvals: enriched, total, page, limit });
}

// ─── Approve Request ────────────────────────────────────────────────────────
export async function approveRequest(req: AuthRequest, res: Response): Promise<void> {
  const approvalId = parseInt(req.params.id);
  const comments = req.body.comments ?? req.body.comment;

  // Verify user has the required role
  const approval = await prisma.requestApproval.findUnique({
    where: { id: approvalId },
    include: { level: true },
  });

  if (!approval) { sendError(res, 'Approval request not found', 'NOT_FOUND', 404); return; }
  if (approval.status !== 'PENDING') {
    sendError(res, 'Only pending requests can be approved', 'INVALID_STATUS');
    return;
  }

  const hasRole = req.user!.roles.includes(approval.level.requiredRole) || req.user!.roles.includes('Super Admin');
  if (!hasRole) {
    sendError(res, `Requires role: ${approval.level.requiredRole}`, 'FORBIDDEN', 403);
    return;
  }

  const result = await processApprovalAction(approvalId, 'APPROVED', req.user!.id, comments);

  if (!result.success) {
    sendError(res, result.message, 'PROCESSING_ERROR');
    return;
  }

  sendSuccess(res, { message: result.message, nextLevel: result.nextLevel }, result.message);
}

// ─── Reject Request ─────────────────────────────────────────────────────────
export async function rejectRequest(req: AuthRequest, res: Response): Promise<void> {
  const approvalId = parseInt(req.params.id);
  const comments = req.body.comments ?? req.body.comment;

  if (!comments?.trim()) {
    sendError(res, 'Comments are required when rejecting', 'VALIDATION_ERROR');
    return;
  }

  const approval = await prisma.requestApproval.findUnique({
    where: { id: approvalId },
    include: { level: true },
  });

  if (!approval) { sendError(res, 'Approval request not found', 'NOT_FOUND', 404); return; }
  if (approval.status !== 'PENDING') {
    sendError(res, 'Only pending requests can be rejected', 'INVALID_STATUS');
    return;
  }

  const result = await processApprovalAction(approvalId, 'REJECTED', req.user!.id, comments);

  if (!result.success) {
    sendError(res, result.message, 'PROCESSING_ERROR');
    return;
  }

  await createAuditEntry(req.user!.id, `APPROVAL_REJECTED: ${approval.module}#${approval.referenceId}`, 'APPROVAL');
  sendSuccess(res, { message: result.message }, result.message);
}

// ─── Return Request ─────────────────────────────────────────────────────────
export async function returnRequest(req: AuthRequest, res: Response): Promise<void> {
  const approvalId = parseInt(req.params.id);
  const comments = req.body.comments ?? req.body.comment;

  if (!comments?.trim()) {
    sendError(res, 'Comments are required when returning', 'VALIDATION_ERROR');
    return;
  }

  const approval = await prisma.requestApproval.findUnique({
    where: { id: approvalId },
  });

  if (!approval) { sendError(res, 'Approval request not found', 'NOT_FOUND', 404); return; }
  if (approval.status !== 'PENDING') {
    sendError(res, 'Only pending requests can be returned', 'INVALID_STATUS');
    return;
  }

  const result = await processApprovalAction(approvalId, 'RETURNED', req.user!.id, comments);

  if (!result.success) {
    sendError(res, result.message, 'PROCESSING_ERROR');
    return;
  }

  sendSuccess(res, { message: result.message }, result.message);
}

// ─── Get Approval Chain ────────────────────────────────────────────────────
export async function getApprovalChain(req: AuthRequest, res: Response): Promise<void> {
  const { module, referenceId } = req.params;

  const chain = await getApprovalChainStatus(module, parseInt(referenceId));
  sendSuccess(res, chain);
}
