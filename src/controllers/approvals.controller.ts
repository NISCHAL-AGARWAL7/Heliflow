import { Response } from 'express';
import { prisma } from '../utils/prisma';
import { AuthRequest } from '../types';
import { sendSuccess, sendError, parsePagination } from '../utils/response';
import { createAuditEntry } from '../middleware/audit.middleware';
import {
  processApprovalAction,
  getApprovalChainStatus,
} from '../services/approval-workflow.service';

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
    where.module = module;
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

  // Enrich each approval with total levels info for the progress bar
  const enriched = await Promise.all(
    approvals.map(async (a) => {
      const totalLevels = await prisma.approvalLevel.count({ where: { module: a.module } });
      return {
        ...a,
        totalLevels,
      };
    })
  );

  sendSuccess(res, { approvals: enriched, total, page, limit });
}

// ─── Approve Request ────────────────────────────────────────────────────────
export async function approveRequest(req: AuthRequest, res: Response): Promise<void> {
  const approvalId = parseInt(req.params.id);
  const { comments } = req.body;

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
  const { comments } = req.body;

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
  const { comments } = req.body;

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
