// ============================================================
// controllers/quotation.controller.ts — Internal quotation management
// ============================================================
import { Response } from 'express';
import { prisma } from '../utils/prisma';
import { AuthRequest } from '../types';
import { sendSuccess, sendError, parsePagination } from '../utils/response';
import { validate, updateQuotationStatusSchema } from '../validators';
import { createAuditEntry } from '../middleware/audit.middleware';
import { sseService, SSE_EVENTS } from '../services/sse.service';
import { initiateApproval } from '../services/approval-workflow.service';
import { notifyVendor } from '../services/notification.service';

const QUOTATION_APPROVAL_MODULES = ['Quotations', 'Quotation', 'QUOTATION', 'Quotation Approval'];

// ─── List All Quotations ────────────────────────────────────────────────────
export async function listQuotations(req: AuthRequest, res: Response): Promise<void> {
  const { page, limit, skip } = parsePagination(req.query as Record<string, unknown>);
  const status = (req.query.status as string) || '';
  const search = (req.query.search as string) || '';
  const rfqId = req.query.rfqId ? parseInt(req.query.rfqId as string) : undefined;

  const where: Record<string, unknown> = {};
  if (status && status !== 'ALL') where.status = status;
  if (rfqId) where.rfqId = rfqId;
  if (search) {
    where.OR = [
      { vendor: { name: { contains: search, mode: 'insensitive' } } },
      { rfq: { rfqNumber: { contains: search, mode: 'insensitive' } } },
      { rfq: { title: { contains: search, mode: 'insensitive' } } },
    ];
  }

  const [quotations, total] = await Promise.all([
    prisma.quotation.findMany({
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
    prisma.quotation.count({ where }),
  ]);

  sendSuccess(res, { quotations, total, page, limit, pages: Math.ceil(total / limit) });
}

// ─── Get Single Quotation ───────────────────────────────────────────────────
export async function getQuotation(req: AuthRequest, res: Response): Promise<void> {
  const quotationId = parseInt(req.params.id);

  const quotation = await prisma.quotation.findUnique({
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
    sendError(res, 'Quotation not found', 'NOT_FOUND', 404);
    return;
  }

  sendSuccess(res, quotation);
}

// ─── Update Quotation Status ────────────────────────────────────────────────
export async function updateQuotationStatus(req: AuthRequest, res: Response): Promise<void> {
  const quotationId = parseInt(req.params.id);
  const parsed = validate(updateQuotationStatusSchema, req.body);
  if (!parsed.ok) { sendError(res, parsed.errors, 'VALIDATION_ERROR'); return; }

  const data = parsed.data;

  const validData = parsed.data;

  const quotation = await prisma.quotation.findUnique({
    where: { id: quotationId },
    include: { rfq: true, vendor: true },
  });

  if (!quotation) {
    sendError(res, 'Quotation not found', 'NOT_FOUND', 404);
    return;
  }

  const updated = await prisma.quotation.update({
    where: { id: quotationId },
    data: { status: validData.status },
    include: { vendor: { select: { id: true, name: true } }, rfq: { select: { rfqNumber: true } } },
  });

  // Notify the vendor about the status change
  await notifyVendor(
    quotation.vendorId,
    'QUOTATION_STATUS_CHANGED',
    `Quotation Status: ${validData.status}`,
    `Your quotation for RFQ #${quotation.rfq.rfqNumber} has been updated to "${validData.status}".`,
    { rfqId: quotation.rfqId, quotationId: quotation.id, newStatus: validData.status }
  );

  // Broadcast SSE to internal users
  sseService.broadcast(SSE_EVENTS.QUOTATION_STATUS_CHANGED, {
    quotationId,
    vendorName: updated.vendor.name,
    rfqNumber: updated.rfq.rfqNumber,
    newStatus: validData.status,
  });

  await createAuditEntry(req.user!.id, `QUOTATION_STATUS: Q#${quotationId} → ${validData.status}`, 'QUOTATION');
  sendSuccess(res, updated, `Quotation status updated to ${validData.status}`);
}

// ─── Send Quotation to Approval Queue ───────────────────────────────────────
export async function sendQuotationToApproval(req: AuthRequest, res: Response): Promise<void> {
  const quotationId = parseInt(req.params.id);

  const quotation = await prisma.quotation.findUnique({
    where: { id: quotationId },
    include: { rfq: true },
  });

  if (!quotation) {
    sendError(res, 'Quotation not found', 'NOT_FOUND', 404);
    return;
  }

  // Check if already in approval
  const existingApproval = await prisma.requestApproval.findFirst({
    where: { module: { in: QUOTATION_APPROVAL_MODULES }, referenceId: quotationId, status: 'PENDING' },
  });

  if (existingApproval) {
    sendError(res, 'Quotation is already in the approval queue', 'DUPLICATE');
    return;
  }

  await initiateApproval('Quotations', quotationId, req.user!.id);

  await prisma.quotation.update({
    where: { id: quotationId },
    data: { status: 'UNDER_REVIEW' },
  });

  await createAuditEntry(req.user!.id, `QUOTATION_SENT_TO_APPROVAL: Q#${quotationId}`, 'QUOTATION');
  sendSuccess(res, null, 'Quotation sent to approval queue');
}
