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

const FRONTEND_URL = process.env.FRONTEND_URL || 'http://localhost:3000';
const VENDOR_PORTAL = process.env.VENDOR_PORTAL_URL || 'http://localhost:5174';

// ─── Create RFQ ─────────────────────────────────────────────────────────────
export async function createRFQ(req: AuthRequest, res: Response): Promise<void> {
  const { data, errors } = validate(createRFQSchema, req.body);
  if (errors) { sendError(res, errors, 'VALIDATION_ERROR'); return; }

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
  const { data, errors } = validate(updateRFQSchema, req.body);
  if (errors) { sendError(res, errors, 'VALIDATION_ERROR'); return; }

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

  // Send emails to each vendor
  for (const rv of rfq.vendors) {
    const vendor = rv.vendor;

    if (vendor.isActive && vendor.passwordHash) {
      // Existing active vendor — send magic link
      const magicToken = generateVendorToken(vendor.id, rfq.id);
      const magicLink = `${VENDOR_PORTAL}/auth/magic?token=${magicToken}&rfq=${rfq.id}`;
      await sendExistingVendorRFQInvite({
        vendorEmail: vendor.email,
        vendorName: vendor.name,
        rfqNumber: rfq.rfqNumber,
        rfqTitle: rfq.title,
        magicLink,
      });
    } else {
      // New vendor — send accept/decline invitation
      const acceptLink = `${FRONTEND_URL}/api/vendors/accept-invitation?token=${vendor.invitationToken}&rfq=${rfq.id}`;
      const declineLink = `${FRONTEND_URL}/api/vendors/decline-invitation?token=${vendor.invitationToken}&rfq=${rfq.id}`;
      await sendNewVendorInvitation({
        vendorEmail: vendor.email,
        vendorName: vendor.name,
        rfqNumber: rfq.rfqNumber,
        rfqTitle: rfq.title,
        acceptLink,
        declineLink,
      });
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

  const updated = await prisma.rFQ.update({
    where: { id: rfq.id },
    data: { status: 'SENT' },
  });

  await createAuditEntry(req.user!.id, `RFQ_SENT: ${rfq.rfqNumber}`, 'RFQ');
  await emitWebhook(WEBHOOK_EVENTS.RFQ_SENT, updated);

  sendSuccess(res, updated, `RFQ sent to ${rfq.vendors.length} vendors`);
}

// ─── Add Vendors to RFQ ──────────────────────────────────────────────────────
export async function addVendors(req: AuthRequest, res: Response): Promise<void> {
  const { data, errors } = validate(addVendorsSchema, req.body);
  if (errors) { sendError(res, errors, 'VALIDATION_ERROR'); return; }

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
  const { data, errors } = validate(selectQuotationSchema, req.body);
  if (errors) { sendError(res, errors, 'VALIDATION_ERROR'); return; }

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
