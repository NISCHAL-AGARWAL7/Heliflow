import { Response } from 'express';
import { prisma } from '../utils/prisma';
import { AuthRequest } from '../types';
import { sendSuccess, sendError, generateRFQNumber, parsePagination } from '../utils/response';
import { validate, createRFQSchema, updateRFQSchema, addVendorsSchema, selectQuotationSchema } from '../validators';
import { createAuditEntry } from '../middleware/audit.middleware';
import { sseService, SSE_EVENTS } from '../services/sse.service';
import { emitWebhook, WEBHOOK_EVENTS } from '../services/webhook.service';
import {
  sendExistingVendorRFQInvite,
  sendNewVendorInvitation,
} from '../services/email.service';
import { generateVendorToken } from '../middleware/auth.middleware';
import { notifyVendor } from '../services/notification.service';

const BACKEND_PUBLIC_URL =
  process.env.BACKEND_PUBLIC_URL || `http://localhost:${process.env.PORT || 3000}`;
const VENDOR_PORTAL = process.env.VENDOR_PORTAL_URL || 'http://localhost:5174';

// ─── Create RFQ ─────────────────────────────────────────────────────────────
export async function createRFQ(req: AuthRequest, res: Response): Promise<void> {
  const parsed = validate(createRFQSchema, req.body);
  if (!parsed.ok) { sendError(res, parsed.errors, 'VALIDATION_ERROR'); return; }

  const data = parsed.data;

  const rfqNumber = generateRFQNumber();

  const rfq = await prisma.rFQ.create({
    data: {
      rfqNumber,
      title: data.title,
      description: data.description,
      priority: data.priority || 'Medium',
      department: data.department || null,
      closingDate: data.closingDate ? new Date(data.closingDate) : null,
      currency: data.currency || 'INR',
      createdBy: req.user!.id,
      status: 'DRAFT',
      items: {
        create: data.items.map((item) => ({
          itemName: item.itemName,
          description: item.description,
          quantity: item.quantity,
          unit: item.unit,
          expectedDate: item.expectedDate ? new Date(item.expectedDate) : null,
        })),
      },
      vendors: data.vendorIds?.length
        ? {
            create: data.vendorIds.map((vid) => ({ vendorId: vid })),
          }
        : undefined,
    },
    include: { items: true, vendors: { include: { vendor: true } } },
  });

  await createAuditEntry(req.user!.id, `RFQ_CREATED: ${rfqNumber}`, 'RFQ');
  await emitWebhook(WEBHOOK_EVENTS.RFQ_CREATED, rfq);

  sendSuccess(res, rfq, 'RFQ created successfully', 201);
}

// ─── List RFQs ──────────────────────────────────────────────────────────────
export async function listRFQs(req: AuthRequest, res: Response): Promise<void> {
  const { page, limit, skip } = parsePagination(req.query as Record<string, unknown>);
  const { status, from, to, search } = req.query as Record<string, string>;

  const where: Record<string, unknown> = {};
  if (status) where.status = status;
  if (from || to) {
    where.createdAt = {};
    if (from) (where.createdAt as Record<string, Date>).gte = new Date(from);
    if (to) (where.createdAt as Record<string, Date>).lte = new Date(to);
  }
  if (search) where.OR = [
    { title: { contains: search, mode: 'insensitive' } },
    { rfqNumber: { contains: search, mode: 'insensitive' } },
  ];

  const [rfqs, total] = await Promise.all([
    prisma.rFQ.findMany({
      where,
      skip,
      take: limit,
      orderBy: { createdAt: 'desc' },
      include: {
        creator: { select: { id: true, fullName: true, email: true } },
        _count: { select: { items: true, vendors: true, quotations: true } },
      },
    }),
    prisma.rFQ.count({ where }),
  ]);

  sendSuccess(res, { rfqs, total, page, limit, pages: Math.ceil(total / limit) });
}

// ─── Get RFQ ────────────────────────────────────────────────────────────────
export async function getRFQ(req: AuthRequest, res: Response): Promise<void> {
  const rfq = await prisma.rFQ.findUnique({
    where: { id: parseInt(req.params.id) },
    include: {
      items: true,
      vendors: { include: { vendor: true } },
      quotations: { include: { vendor: true, items: true } },
      purchaseOrders: true,
      creator: { select: { id: true, fullName: true, email: true } },
      selectedQuotation: { include: { vendor: true } },
    },
  });

  if (!rfq) { sendError(res, 'RFQ not found', 'NOT_FOUND', 404); return; }
  sendSuccess(res, rfq);
}

// ─── Update RFQ ─────────────────────────────────────────────────────────────
export async function updateRFQ(req: AuthRequest, res: Response): Promise<void> {
  const parsed = validate(updateRFQSchema, req.body);
  if (!parsed.ok) { sendError(res, parsed.errors, 'VALIDATION_ERROR'); return; }

  const data = parsed.data;

  const rfq = await prisma.rFQ.findUnique({ where: { id: parseInt(req.params.id) } });
  if (!rfq) { sendError(res, 'RFQ not found', 'NOT_FOUND', 404); return; }
  if (rfq.status !== 'DRAFT') {
    sendError(res, 'Only DRAFT RFQs can be edited', 'INVALID_STATUS'); return;
  }

  const updated = await prisma.rFQ.update({
    where: { id: rfq.id },
    data: {
      title: data.title,
      description: data.description,
      priority: data.priority,
      department: data.department,
      closingDate: data.closingDate ? new Date(data.closingDate) : undefined,
      currency: data.currency,
      ...(data.items && {
        items: {
          deleteMany: {},
          create: data.items.map((item) => ({
            itemName: item.itemName,
            description: item.description,
            quantity: item.quantity,
            unit: item.unit,
            expectedDate: item.expectedDate ? new Date(item.expectedDate) : null,
          })),
        },
      }),
    },
    include: { items: true },
  });

  await createAuditEntry(req.user!.id, `RFQ_UPDATED: ${rfq.rfqNumber}`, 'RFQ');
  sendSuccess(res, updated, 'RFQ updated');
}

// ─── Delete RFQ ─────────────────────────────────────────────────────────────
export async function deleteRFQ(req: AuthRequest, res: Response): Promise<void> {
  const rfqId = parseInt(req.params.id);

  const rfq = await prisma.rFQ.findUnique({
    where: { id: rfqId },
    include: {
      purchaseOrders: { select: { id: true, poNumber: true } },
      quotations: { select: { id: true } },
    },
  });

  if (!rfq) { sendError(res, 'RFQ not found', 'NOT_FOUND', 404); return; }

  if (rfq.purchaseOrders.length > 0) {
    sendError(
      res,
      'RFQ cannot be deleted because a purchase order has already been created',
      'RFQ_HAS_PURCHASE_ORDER',
      409
    );
    return;
  }

  const quotationIds = rfq.quotations.map((q) => q.id);
  const rfqApprovalModules = ['RFQ', 'RFQs', 'RFQ Approval'];
  const quotationApprovalModules = ['Quotations', 'Quotation', 'QUOTATION', 'Quotation Approval'];

  await prisma.$transaction(
    async (tx) => {
      await tx.requestApproval.deleteMany({
        where: {
          module: { in: rfqApprovalModules },
          referenceId: rfqId,
        },
      });

      if (quotationIds.length > 0) {
        await tx.requestApproval.deleteMany({
          where: {
            module: { in: quotationApprovalModules },
            referenceId: { in: quotationIds },
          },
        });
        await tx.quotationItem.deleteMany({ where: { quotationId: { in: quotationIds } } });
      }

      await tx.rFQ.update({
        where: { id: rfqId },
        data: { selectedQuotationId: null },
      });
      await tx.quotation.deleteMany({ where: { rfqId } });
      await tx.rFQVendor.deleteMany({ where: { rfqId } });
      await tx.rFQItem.deleteMany({ where: { rfqId } });
      await tx.rFQ.delete({ where: { id: rfqId } });
    },
    { maxWait: 10000, timeout: 30000 }
  );

  await createAuditEntry(req.user!.id, `RFQ_DELETED: ${rfq.rfqNumber}`, 'RFQ');
  sendSuccess(res, null, 'RFQ deleted successfully');
}

// ─── Send RFQ to Vendors ────────────────────────────────────────────────────
export async function sendRFQ(req: AuthRequest, res: Response): Promise<void> {
  const rfq = await prisma.rFQ.findUnique({
    where: { id: parseInt(req.params.id) },
    include: { items: true, vendors: { include: { vendor: true } } },
  });

  if (!rfq) { sendError(res, 'RFQ not found', 'NOT_FOUND', 404); return; }
  if (rfq.status !== 'DRAFT') {
    sendError(res, 'RFQ is already sent', 'INVALID_STATUS'); return;
  }
  if (!rfq.vendors.length) {
    sendError(res, 'Add at least one vendor before sending', 'NO_VENDORS'); return;
  }

  const emailFailures: string[] = [];

  const closingLabel = rfq.closingDate
    ? rfq.closingDate.toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' })
    : null;

  // Send emails to each vendor
  for (const rv of rfq.vendors) {
    const vendor = rv.vendor;

    if (vendor.isActive) {
      const magicToken = generateVendorToken(vendor.id, rfq.id);
      const magicLink = `${VENDOR_PORTAL}/auth/magic?token=${encodeURIComponent(magicToken)}&rfq=${rfq.id}`;
      const result = await sendExistingVendorRFQInvite({
        vendorEmail: vendor.email,
        vendorName: vendor.name,
        rfqNumber: rfq.rfqNumber,
        rfqTitle: rfq.title,
        magicLink,
        closingDate: closingLabel,
        itemCount: rfq.items.length,
      });
      if (!result?.ok) emailFailures.push(`${vendor.email}: ${result?.error || 'email failed'}`);
    } else if (vendor.invitationToken) {
      const acceptLink = `${BACKEND_PUBLIC_URL}/api/vendors/accept-invitation?token=${vendor.invitationToken}&rfq=${rfq.id}`;
      const declineLink = `${BACKEND_PUBLIC_URL}/api/vendors/decline-invitation?token=${vendor.invitationToken}&rfq=${rfq.id}`;
      const result = await sendNewVendorInvitation({
        vendorEmail: vendor.email,
        vendorName: vendor.name,
        rfqNumber: rfq.rfqNumber,
        rfqTitle: rfq.title,
        acceptLink,
        declineLink,
      });
      if (!result?.ok) emailFailures.push(`${vendor.email}: ${result?.error || 'email failed'}`);
    } else {
      emailFailures.push(
        `${vendor.email}: vendor not ready — approve in onboarding queue so they can set a portal password`
      );
    }
  }

  // Create vendor portal notifications for each vendor
  for (const rv of rfq.vendors) {
    await notifyVendor(
      rv.vendor.id,
      'RFQ_INVITED',
      `New RFQ: ${rfq.rfqNumber}`,
      `You have been invited to submit a quotation for "${rfq.title}".`,
      { rfqId: rfq.id, rfqNumber: rfq.rfqNumber }
    );
  }

  await prisma.rFQVendor.updateMany({
    where: { rfqId: rfq.id },
    data: { status: 'INVITED', invitationSentAt: new Date() },
  });

  const updated = await prisma.rFQ.update({
    where: { id: rfq.id },
    data: { status: 'SENT' },
  });

  await createAuditEntry(req.user!.id, `RFQ_SENT: ${rfq.rfqNumber}`, 'RFQ');
  await emitWebhook(WEBHOOK_EVENTS.RFQ_SENT, updated);

  const msg =
    emailFailures.length === 0
      ? `RFQ sent to ${rfq.vendors.length} vendor(s). Invitation emails dispatched.`
      : `RFQ sent to ${rfq.vendors.length} vendor(s), but some emails failed: ${emailFailures.join('; ')}`;
  sendSuccess(res, { ...updated, emailFailures }, msg);
}

// ─── Add Vendors to RFQ ──────────────────────────────────────────────────────
export async function addVendors(req: AuthRequest, res: Response): Promise<void> {
  const parsed = validate(addVendorsSchema, req.body);
  if (!parsed.ok) { sendError(res, parsed.errors, 'VALIDATION_ERROR'); return; }

  const data = parsed.data;

  const rfqId = parseInt(req.params.id);

  try {
    await prisma.rFQVendor.createMany({
      data: data.vendorIds.map((vid) => ({ rfqId, vendorId: vid })),
      skipDuplicates: true,
    });
    sendSuccess(res, null, 'Vendors added to RFQ');
  } catch {
    sendError(res, 'Failed to add vendors', 'DB_ERROR');
  }
}

// ─── Remove Vendor from RFQ ─────────────────────────────────────────────────
export async function removeVendor(req: AuthRequest, res: Response): Promise<void> {
  await prisma.rFQVendor.deleteMany({
    where: { rfqId: parseInt(req.params.id), vendorId: parseInt(req.params.vendorId) },
  });
  sendSuccess(res, null, 'Vendor removed from RFQ');
}

// ─── Select Winning Quotation ────────────────────────────────────────────────
export async function selectQuotation(req: AuthRequest, res: Response): Promise<void> {
  const parsed = validate(selectQuotationSchema, req.body);
  if (!parsed.ok) { sendError(res, parsed.errors, 'VALIDATION_ERROR'); return; }

  const data = parsed.data;

  const rfqId = parseInt(req.params.rfqId);
  const quotation = await prisma.quotation.findFirst({
    where: { id: data.quotationId, rfqId },
  });
  if (!quotation) { sendError(res, 'Quotation not found for this RFQ', 'NOT_FOUND', 404); return; }

  const rfq = await prisma.rFQ.update({
    where: { id: rfqId },
    data: { selectedQuotationId: data.quotationId, status: 'UNDER_EVALUATION' },
  });

  await createAuditEntry(req.user!.id, `QUOTATION_SELECTED: Q#${data.quotationId}`, 'RFQ');
  await emitWebhook(WEBHOOK_EVENTS.QUOTATION_SELECTED, { rfq, quotationId: data.quotationId });
  sendSuccess(res, rfq, 'Quotation selected');
}

// ─── Approve RFQ ─────────────────────────────────────────────────────────────
export async function approveRFQ(req: AuthRequest, res: Response): Promise<void> {
  const rfq = await prisma.rFQ.findUnique({ where: { id: parseInt(req.params.rfqId) } });
  if (!rfq) { sendError(res, 'RFQ not found', 'NOT_FOUND', 404); return; }
  if (rfq.status !== 'UNDER_EVALUATION') {
    sendError(res, 'RFQ must be in UNDER_EVALUATION status', 'INVALID_STATUS'); return;
  }

  const updated = await prisma.rFQ.update({
    where: { id: rfq.id },
    data: { approvedById: req.user!.id, approvedAt: new Date() },
  });

  await createAuditEntry(req.user!.id, `RFQ_APPROVED: ${rfq.rfqNumber}`, 'RFQ');
  await emitWebhook(WEBHOOK_EVENTS.RFQ_APPROVED, updated);
  sendSuccess(res, updated, 'RFQ approved');
}

// ─── List Quotations for RFQ ─────────────────────────────────────────────────
export async function listQuotations(req: AuthRequest, res: Response): Promise<void> {
  const quotations = await prisma.quotation.findMany({
    where: { rfqId: parseInt(req.params.rfqId) },
    include: {
      vendor: { select: { id: true, name: true, email: true, performance: true } },
      items: true,
    },
    orderBy: { totalPrice: 'asc' },
  });
  sendSuccess(res, quotations);
}

// ─── Compare Quotations ────────────────────────────────────────────────────
export async function compareQuotations(req: AuthRequest, res: Response): Promise<void> {
  const rfqId = parseInt(req.params.rfqId);
  const rfq = await prisma.rFQ.findUnique({
    where: { id: rfqId },
    include: { items: true },
  });
  if (!rfq) { sendError(res, 'RFQ not found', 'NOT_FOUND', 404); return; }

  const quotations = await prisma.quotation.findMany({
    where: { rfqId, status: 'SUBMITTED' },
    include: {
      vendor: { select: { id: true, name: true, email: true, performance: true } },
      items: { include: { quotation: false } },
    },
    orderBy: { totalPrice: 'asc' },
  });

  // Build side-by-side comparison
  const comparison = {
    rfq: { id: rfq.id, rfqNumber: rfq.rfqNumber, title: rfq.title, items: rfq.items },
    quotations: quotations.map((q) => ({
      id: q.id,
      vendor: q.vendor,
      totalPrice: q.totalPrice,
      leadTimeDays: q.leadTimeDays,
      paymentTerms: q.paymentTerms,
      score: q.score,
      items: q.items,
    })),
    summary: {
      lowestPrice: quotations[0]?.totalPrice || null,
      highestPrice: quotations[quotations.length - 1]?.totalPrice || null,
      averagePrice: quotations.length
        ? quotations.reduce((sum, q) => sum + Number(q.totalPrice), 0) / quotations.length
        : null,
      count: quotations.length,
    },
  };

  sendSuccess(res, comparison);
}
