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
  notifyProcurementTeam,
  markVendorNotificationRead,
  markAllVendorNotificationsRead,
  deleteAllVendorNotifications,
} from '../services/notification.service';

// ─── List RFQs for Vendor ─────────────────────────────────────────────────
export async function vendorListRFQs(req: AuthRequest, res: Response): Promise<void> {
  const vendorId = req.vendor!.id;
  const { page, limit, skip } = parsePagination(req.query as Record<string, unknown>);

  const inviteWhere = {
    vendorId,
    status: { not: 'DECLINED' },
    rfq: { status: { in: ['SENT', 'QUOTATIONS_RECEIVED', 'CLOSED', 'CANCELLED'] } },
  };

  const [invites, total] = await Promise.all([
    prisma.rFQVendor.findMany({
      where: inviteWhere,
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
    }),
    prisma.rFQVendor.count({ where: inviteWhere }),
  ]);

  const rfqIds = invites.map((inv) => inv.rfqId);
  const submittedQuotations =
    rfqIds.length > 0
      ? await prisma.quotation.findMany({
          where: { vendorId, rfqId: { in: rfqIds } },
          select: { rfqId: true },
        })
      : [];
  const submittedRfqIds = new Set(submittedQuotations.map((q) => q.rfqId));

  const rfqs = invites.map((inv) => ({
    ...inv.rfq,
    inviteStatus: inv.status,
    invitationSentAt: inv.invitationSentAt,
    hasSubmittedQuotation: submittedRfqIds.has(inv.rfqId),
  }));

  sendSuccess(res, { rfqs, total, page, limit });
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
  const parsed = validate(submitQuotationSchema, req.body);
  if (!parsed.ok) { sendError(res, parsed.errors, 'VALIDATION_ERROR'); return; }

  const data = parsed.data;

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
  const parsed = validate(submitQuotationSchema, req.body);
  if (!parsed.ok) { sendError(res, parsed.errors, 'VALIDATION_ERROR'); return; }

  const data = parsed.data;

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

export async function vendorDeleteAllNotifications(req: AuthRequest, res: Response): Promise<void> {
  const vendorId = req.vendor!.id;
  await deleteAllVendorNotifications(vendorId);
  sendSuccess(res, null, 'All notifications deleted');
}

// ─── Vendor Profile (self) ────────────────────────────────────────────────
export async function vendorGetProfile(req: AuthRequest, res: Response): Promise<void> {
  const vendorId = req.vendor!.id;

  const vendor = await prisma.vendor.findUnique({
    where: { id: vendorId },
    include: {
      performance: true,
      documents: {
        orderBy: { createdAt: 'desc' },
        select: {
          id: true,
          documentType: true,
          originalName: true,
          status: true,
          uploadedAt: true,
          verifiedAt: true,
          rejectionReason: true,
        },
      },
    },
  });

  if (!vendor) {
    sendError(res, 'Vendor not found', 'NOT_FOUND', 404);
    return;
  }

  // Compute performance from quotations + orders
  const [quotationStats, orderStats] = await Promise.all([
    prisma.quotation.groupBy({
      by: ['status'],
      where: { vendorId },
      _count: { id: true },
    }),
    prisma.purchaseOrder.groupBy({
      by: ['status'],
      where: { vendorId },
      _count: { id: true },
    }),
  ]);

  const totalQuotations = quotationStats.reduce((sum, s) => sum + s._count.id, 0);
  const acceptedQuotations = quotationStats
    .filter((s) => s.status === 'ACCEPTED' || s.status === 'APPROVED')
    .reduce((sum, s) => sum + s._count.id, 0);
  const winRate = totalQuotations > 0 ? Math.round((acceptedQuotations / totalQuotations) * 100) : 0;

  const totalOrders = orderStats.reduce((sum, s) => sum + s._count.id, 0);
  const deliveredOrders = orderStats
    .filter((s) => s.status === 'DELIVERED')
    .reduce((sum, s) => sum + s._count.id, 0);

  const profile = {
    company: {
      name: vendor.name,
      email: vendor.email,
      phone: vendor.phone,
      address: vendor.address,
      location: vendor.location,
      website: vendor.website,
      category: vendor.category,
      contactPerson: vendor.contactPerson,
      gstNumber: vendor.gstNumber,
      panNumber: vendor.panNumber,
      status: vendor.status,
      isActive: vendor.isActive,
      createdAt: vendor.createdAt,
    },
    banking: {
      bankName: vendor.bankName,
      bankBranch: vendor.bankBranch,
      bankAccountNumber: vendor.bankAccountNumber ? `●●●●●●●●${vendor.bankAccountNumber.slice(-4)}` : null,
      bankIfscCode: vendor.bankIfscCode,
    },
    documents: vendor.documents.map((doc) => ({
      id: doc.id,
      name: doc.originalName,
      type: doc.documentType,
      status: doc.status.toLowerCase() as 'pending' | 'verified' | 'rejected',
      uploadedAt: doc.uploadedAt,
      verifiedAt: doc.verifiedAt,
      rejectionReason: doc.rejectionReason,
    })),
    performance: {
      avgQuality: vendor.performance?.avgQuality ?? 0,
      avgDelivery: vendor.performance?.avgDelivery ?? 0,
      avgPriceScore: vendor.performance?.avgPriceScore ?? 0,
      overallScore: vendor.performance?.overallScore ?? 0,
      quotationWinRate: winRate,
      totalQuotations,
      totalOrders,
      deliveredOrders,
    },
  };

  sendSuccess(res, profile);
}

// ─── Update Banking Details ───────────────────────────────────────────────
export async function vendorUpdateBanking(req: AuthRequest, res: Response): Promise<void> {
  const vendorId = req.vendor!.id;
  const { bankName, bankBranch, bankAccountNumber, bankIfscCode } = req.body as Record<string, string>;

  await prisma.vendor.update({
    where: { id: vendorId },
    data: {
      bankName: bankName?.trim() || null,
      bankBranch: bankBranch?.trim() || null,
      bankAccountNumber: bankAccountNumber?.trim() || null,
      bankIfscCode: bankIfscCode?.trim() || null,
    },
  });

  const vendor = await prisma.vendor.findUnique({ where: { id: vendorId }, select: { name: true } });

  // Notify admin/clerks that vendor updated banking details
  await notifyProcurementTeam(
    'Vendor Banking Details Updated',
    `${vendor?.name || 'A vendor'} updated their banking information. Please review.`
  );

  // SSE push to admin dashboard
  sseService.broadcast(SSE_EVENTS.NOTIFICATION, {
    vendorId,
    vendorName: vendor?.name,
    field: 'banking',
  });

  sendSuccess(res, null, 'Banking details updated');
}

// ─── Upload Document (Authenticated Vendor) ───────────────────────────────
export async function vendorUploadDocument(req: AuthRequest, res: Response): Promise<void> {
  const vendorId = req.vendor!.id;
  const file = (req as AuthRequest & { file?: Express.Multer.File }).file;
  const documentType = (req.body.documentType as string)?.trim() || 'Other';

  if (!file || file.size === 0) {
    sendError(res, 'Please choose a file to upload', 'NO_FILE', 400);
    return;
  }

  // Check Cloudinary config
  if (!process.env.CLOUDINARY_CLOUD_NAME || !process.env.CLOUDINARY_API_KEY || !process.env.CLOUDINARY_API_SECRET) {
    sendError(res, 'Document storage is not configured. Contact admin.', 'STORAGE_NOT_CONFIGURED', 503);
    return;
  }

  const allowedTypes = new Set([
    'application/pdf',
    'image/jpeg', 'image/png', 'image/webp',
    'application/msword', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    'application/vnd.ms-excel', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  ]);

  if (!allowedTypes.has(file.mimetype)) {
    sendError(res, 'File type not supported. Use PDF, JPG, PNG, DOCX, XLS, or XLSX.', 'INVALID_FILE', 400);
    return;
  }

  // Dynamic import to avoid circular deps
  const { uploadBufferToCloudinary } = await import('../services/cloudinary.service');
  const { v4: uuidv4 } = await import('uuid');
  const path = await import('path');

  const ext = path.extname(file.originalname).toLowerCase() || '.bin';
  const publicId = `${Date.now()}-${uuidv4()}`;
  const fileName = `${publicId}${ext}`;

  let uploadResult;
  try {
    uploadResult = await uploadBufferToCloudinary({
      buffer: file.buffer,
      mimeType: file.mimetype,
      folder: `heliflow/vendor-documents/${vendorId}`,
      publicId,
    });
  } catch (err) {
    sendError(res, err instanceof Error ? err.message : 'Upload failed', 'UPLOAD_FAILED', 502);
    return;
  }

  const doc = await prisma.vendorDocument.create({
    data: {
      vendorId,
      documentType,
      originalName: file.originalname,
      fileName,
      storagePath: uploadResult.publicId,
      publicUrl: uploadResult.publicUrl,
      mimeType: file.mimetype,
      fileSize: uploadResult.bytes || file.size,
      status: 'PENDING',
    },
  });

  const vendor = await prisma.vendor.findUnique({ where: { id: vendorId }, select: { name: true } });

  // Notify admin to review/verify the document
  await notifyProcurementTeam(
    'New Vendor Document Uploaded',
    `${vendor?.name || 'A vendor'} uploaded "${documentType}" — please verify in Onboarding Queue.`
  );

  sseService.broadcast(SSE_EVENTS.NOTIFICATION, {
    vendorId,
    vendorName: vendor?.name,
    field: 'document',
    documentType,
  });

  sendSuccess(res, {
    id: doc.id,
    name: doc.originalName,
    type: doc.documentType,
    status: 'pending',
    uploadedAt: doc.uploadedAt,
  }, 'Document uploaded — pending admin verification');
}

