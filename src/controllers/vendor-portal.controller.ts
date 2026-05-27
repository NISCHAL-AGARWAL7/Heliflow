import { Response } from 'express';
import { prisma } from '../utils/prisma';
import { AuthRequest } from '../types';
import { sendSuccess, sendError, parsePagination } from '../utils/response';
import { validate, submitQuotationSchema } from '../validators';
import { createAuditEntry } from '../middleware/audit.middleware';
import { sseService, SSE_EVENTS } from '../services/sse.service';
import { emitWebhook, WEBHOOK_EVENTS } from '../services/webhook.service';
import { getERPConnector, getActiveERPName } from '../erp';
import { initiateApproval } from '../services/approval-workflow.service';
import {
  notifyVendor,
  notifyRole,
  markVendorNotificationRead,
  markAllVendorNotificationsRead,
} from '../services/notification.service';

// ─── List RFQs for Vendor ─────────────────────────────────────────────────
export async function vendorListRFQs(req: AuthRequest, res: Response): Promise<void> {
  const vendorId = req.vendor!.id;
  const { page, limit, skip } = parsePagination(req.query as Record<string, unknown>);

  const invites = await prisma.rFQVendor.findMany({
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

  const rfqs = await Promise.all(
    invites.map(async (inv) => {
      const myQuotation = await prisma.quotation.findFirst({
        where: { rfqId: inv.rfqId, vendorId },
        select: { id: true },
      });
      return {
        ...inv.rfq,
        inviteStatus: inv.status,
        invitationSentAt: inv.invitationSentAt,
        hasSubmittedQuotation: !!myQuotation,
      };
    })
  );

  sendSuccess(res, { rfqs, total: rfqs.length, page, limit });
}

// ─── List vendor's submitted quotations (history) ─────────────────────────
export async function vendorListQuotations(req: AuthRequest, res: Response): Promise<void> {
  const vendorId = req.vendor!.id;

  const quotations = await prisma.quotation.findMany({
    where: { vendorId },
    orderBy: { submittedAt: 'desc' },
    include: {
      rfq: { select: { id: true, rfqNumber: true, title: true, status: true, closingDate: true } },
      items: true,
    },
  });

  const rfqIds = [...new Set(quotations.map((q) => q.rfqId))];
  const rfqItems =
    rfqIds.length > 0
      ? await prisma.rFQItem.findMany({ where: { rfqId: { in: rfqIds } } })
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

  sendSuccess(res, { quotations: result, total: result.length });
}

// ─── Get RFQ Details (Vendor View) ────────────────────────────────────────
export async function vendorGetRFQ(req: AuthRequest, res: Response): Promise<void> {
  const vendorId = req.vendor!.id;
  const rfqId = parseInt(req.params.rfqId);

  const invite = await prisma.rFQVendor.findUnique({
    where: { rfqId_vendorId: { rfqId, vendorId } },
  });
  if (!invite || invite.status === 'DECLINED') {
    sendError(res, 'Access denied to this RFQ', 'FORBIDDEN', 403); return;
  }

  const rfq = await prisma.rFQ.findUnique({
    where: { id: rfqId },
    include: { items: true },
  });
  if (!rfq) { sendError(res, 'RFQ not found', 'NOT_FOUND', 404); return; }

  // Include vendor's own quotation if exists
  const myQuotation = await prisma.quotation.findFirst({
    where: { rfqId, vendorId },
    include: { items: true },
  });

  sendSuccess(res, { rfq, myQuotation, inviteStatus: invite.status });
}

// ─── Submit Quotation ─────────────────────────────────────────────────────
export async function submitQuotation(req: AuthRequest, res: Response): Promise<void> {
  const { data, errors } = validate(submitQuotationSchema, req.body);
  if (errors) { sendError(res, errors, 'VALIDATION_ERROR'); return; }

  const vendorId = req.vendor!.id;
  const rfqId = parseInt(req.params.rfqId);

  const invite = await prisma.rFQVendor.findUnique({
    where: { rfqId_vendorId: { rfqId, vendorId } },
  });
  if (!invite) { sendError(res, 'Not invited to this RFQ', 'FORBIDDEN', 403); return; }

  const rfq = await prisma.rFQ.findUnique({ where: { id: rfqId } });
  if (!rfq || !['SENT', 'QUOTATIONS_RECEIVED'].includes(rfq.status)) {
    sendError(res, 'RFQ is not accepting quotations', 'INVALID_STATUS'); return;
  }

  // Check for existing quotation
  const existing = await prisma.quotation.findFirst({ where: { rfqId, vendorId } });
  if (existing) { sendError(res, 'Quotation already submitted. Use PUT to update.', 'DUPLICATE'); return; }

  const quotation = await prisma.quotation.create({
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
  await prisma.rFQVendor.update({
    where: { rfqId_vendorId: { rfqId, vendorId } },
    data: { status: 'QUOTATION_SUBMITTED', quotationSubmittedAt: new Date() },
  });

  // Update RFQ status if not already
  if (rfq.status === 'SENT') {
    await prisma.rFQ.update({ where: { id: rfqId }, data: { status: 'QUOTATIONS_RECEIVED' } });
  }

  const vendorName = quotation.vendor.name;
  const priceLabel = Number(data.totalPrice).toLocaleString('en-IN');

  // Persisted notifications + SSE for procurement team
  const adminMsg = `${vendorName} submitted a quotation (₹${priceLabel}) for RFQ ${rfq.rfqNumber} — "${rfq.title}".`;
  await Promise.all([
    notifyRole('purchase_clerk', `Quotation received: ${rfq.rfqNumber}`, adminMsg),
    notifyRole('admin', `Quotation received: ${rfq.rfqNumber}`, adminMsg),
  ]);

  const clerks = await prisma.userRole.findMany({
    where: { role: { roleName: { in: ['purchase_clerk', 'admin'] } } },
  });
  clerks.forEach((ur) => {
    sseService.sendToUser(ur.userId, SSE_EVENTS.QUOTATION_RECEIVED, {
      rfqId,
      rfqNumber: rfq.rfqNumber,
      vendorName,
      quotationId: quotation.id,
    });
  });

  // Create vendor notification confirming submission
  await notifyVendor(
    vendorId,
    'QUOTATION_SUBMITTED',
    'Quotation Submitted',
    `Your quotation for RFQ #${rfq.rfqNumber} has been submitted successfully and is now under review.`,
    { rfqId, quotationId: quotation.id }
  );

  // Initiate approval workflow for this quotation
  await initiateApproval('Quotations', quotation.id, null);

  await createAuditEntry(null, `QUOTATION_SUBMITTED: RFQ#${rfqId} by Vendor#${vendorId}`, 'QUOTATION');
  await emitWebhook(WEBHOOK_EVENTS.QUOTATION_SUBMITTED, quotation);

  sendSuccess(res, quotation, 'Quotation submitted successfully', 201);
}

// ─── Update Quotation ─────────────────────────────────────────────────────
export async function updateQuotation(req: AuthRequest, res: Response): Promise<void> {
  const { data, errors } = validate(submitQuotationSchema, req.body);
  if (errors) { sendError(res, errors, 'VALIDATION_ERROR'); return; }

  const vendorId = req.vendor!.id;
  const rfqId = parseInt(req.params.rfqId);

  const existing = await prisma.quotation.findFirst({ where: { rfqId, vendorId } });
  if (!existing) { sendError(res, 'No quotation found to update', 'NOT_FOUND', 404); return; }

  const updated = await prisma.quotation.update({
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

  sendSuccess(res, updated, 'Quotation updated');
}

// ─── Get Vendor POs & Invoices from ERP ──────────────────────────────────
export async function vendorGetERPData(req: AuthRequest, res: Response): Promise<void> {
  const vendorId = req.vendor!.id;
  const vendor = await prisma.vendor.findUnique({ where: { id: vendorId } });
  if (!vendor) { sendError(res, 'Vendor not found', 'NOT_FOUND', 404); return; }

  const erp = getERPConnector();
  const erpName = getActiveERPName();

  if (!erp.isEnabled()) {
    sendSuccess(res, { erpEnabled: false, invoices: [], documents: [] });
    return;
  }

  const vendorCode = vendor.email.split('@')[0]; // Use email prefix as vendor code
  const [invoices, documents] = await Promise.all([
    erp.getInvoices(vendorCode),
    erp.getDocuments(vendorCode),
  ]);

  sendSuccess(res, { erpEnabled: true, erpName, invoices, documents });
}

// ─── Vendor Notifications ─────────────────────────────────────────────────
export async function vendorGetNotifications(req: AuthRequest, res: Response): Promise<void> {
  const vendorId = req.vendor!.id;
  const { page, limit, skip } = parsePagination(req.query as Record<string, unknown>);

  const [notifications, total, unreadCount] = await Promise.all([
    prisma.vendorNotification.findMany({
      where: { vendorId },
      skip,
      take: limit,
      orderBy: { createdAt: 'desc' },
    }),
    prisma.vendorNotification.count({ where: { vendorId } }),
    prisma.vendorNotification.count({ where: { vendorId, isRead: false } }),
  ]);

  sendSuccess(res, { notifications, total, unreadCount, page, limit });
}

export async function vendorMarkNotificationRead(req: AuthRequest, res: Response): Promise<void> {
  const notificationId = parseInt(req.params.notificationId);
  const vendorId = req.vendor!.id;

  const row = await prisma.vendorNotification.findFirst({
    where: { id: notificationId, vendorId },
  });
  if (!row) {
    sendError(res, 'Notification not found', 'NOT_FOUND', 404);
    return;
  }

  await markVendorNotificationRead(notificationId);
  sendSuccess(res, null, 'Notification marked as read');
}

export async function vendorMarkAllNotificationsRead(req: AuthRequest, res: Response): Promise<void> {
  const vendorId = req.vendor!.id;
  await markAllVendorNotificationsRead(vendorId);
  sendSuccess(res, null, 'All notifications marked as read');
}
