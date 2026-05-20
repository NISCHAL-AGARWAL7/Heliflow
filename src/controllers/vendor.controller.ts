import { Request, Response } from 'express';
import bcrypt from 'bcryptjs';
import { v4 as uuidv4 } from 'uuid';
import { parse } from 'csv-parse/sync';
import { prisma } from '../utils/prisma';
import { AuthRequest } from '../types';
import { sendSuccess, sendError, generateTempPassword, parsePagination } from '../utils/response';
import { validate, createVendorSchema, approveVendorSchema, rejectVendorSchema, bulkVendorRowSchema } from '../validators';
import { createAuditEntry } from '../middleware/audit.middleware';
import { sseService, SSE_EVENTS } from '../services/sse.service';
import { emitWebhook, WEBHOOK_EVENTS } from '../services/webhook.service';
import {
  sendVendorApprovalCredentials,
  sendVendorRejection,
} from '../services/email.service';
import { generateVendorToken } from '../middleware/auth.middleware';
import { loginSchema } from '../validators';

const VENDOR_PORTAL = process.env.VENDOR_PORTAL_URL || 'http://localhost:5174';

// ─── Vendor Login ────────────────────────────────────────────────────────────
export async function vendorLogin(req: Request, res: Response): Promise<void> {
  const { data, errors } = validate(loginSchema, req.body);
  if (errors) { sendError(res, errors, 'VALIDATION_ERROR'); return; }

  const vendor = await prisma.vendor.findUnique({ where: { email: data.email } });

  if (!vendor || !vendor.isActive || !vendor.passwordHash) {
    sendError(res, 'Invalid credentials or account not activated', 'INVALID_CREDENTIALS', 401);
    return;
  }

  const valid = await bcrypt.compare(data.password, vendor.passwordHash);
  if (!valid) {
    sendError(res, 'Invalid credentials', 'INVALID_CREDENTIALS', 401);
    return;
  }

  const token = generateVendorToken(vendor.id);
  await prisma.vendor.update({ where: { id: vendor.id }, data: { lastLoginAt: new Date() } });

  sendSuccess(res, {
    token,
    vendor: { id: vendor.id, name: vendor.name, email: vendor.email },
  }, 'Vendor login successful');
}

// ─── Accept Invitation ────────────────────────────────────────────────────────
export async function acceptInvitation(req: Request, res: Response): Promise<void> {
  const { token, rfq: rfqId } = req.query as { token: string; rfq: string };
  if (!token) { sendError(res, 'Invalid invitation link', 'INVALID_TOKEN', 400); return; }

  const vendor = await prisma.vendor.findUnique({ where: { invitationToken: token } });
  if (!vendor) { sendError(res, 'Invalid or expired invitation', 'INVALID_TOKEN', 404); return; }

  if (vendor.hasAcceptedInvitation) {
    sendSuccess(res, { status: 'already_accepted' }, 'Invitation already accepted');
    return;
  }

  await prisma.vendor.update({
    where: { id: vendor.id },
    data: { hasAcceptedInvitation: true, invitationAcceptedAt: new Date() },
  });

  if (rfqId) {
    await prisma.rFQVendor.updateMany({
      where: { vendorId: vendor.id, rfqId: parseInt(rfqId) },
      data: { status: 'ACCEPTED', acceptedAt: new Date() },
    });
  }

  await createAuditEntry(null, `VENDOR_ACCEPTED_INVITATION: ${vendor.email}`, 'VENDOR');

  // Notify procurement clerk via SSE
  const clerks = await prisma.userRole.findMany({
    where: { role: { roleName: 'purchase_clerk' } },
    include: { user: true },
  });
  clerks.forEach((ur) => {
    sseService.sendToUser(ur.userId, SSE_EVENTS.NOTIFICATION, {
      title: 'New Vendor Pending Approval',
      message: `${vendor.name} has accepted an invitation and is awaiting approval.`,
      vendorId: vendor.id,
    });
  });

  sendSuccess(res, { status: 'accepted', vendorName: vendor.name }, 'Invitation accepted. Awaiting approval.');
}

// ─── Decline Invitation ───────────────────────────────────────────────────────
export async function declineInvitation(req: Request, res: Response): Promise<void> {
  const { token, rfq: rfqId } = req.query as { token: string; rfq: string };
  const vendor = await prisma.vendor.findUnique({ where: { invitationToken: token } });
  if (!vendor) { sendError(res, 'Invalid invitation', 'INVALID_TOKEN', 404); return; }

  if (rfqId) {
    await prisma.rFQVendor.updateMany({
      where: { vendorId: vendor.id, rfqId: parseInt(rfqId) },
      data: { status: 'DECLINED' },
    });
  }

  sendSuccess(res, { status: 'declined' }, 'You have declined this invitation.');
}

// ─── Vendor Approval Queue ─────────────────────────────────────────────────
export async function getApprovalQueue(req: AuthRequest, res: Response): Promise<void> {
  const { page, limit, skip } = parsePagination(req.query as Record<string, unknown>);

  const [vendors, total] = await Promise.all([
    prisma.vendor.findMany({
      where: { hasAcceptedInvitation: true, status: 'PENDING_APPROVAL' },
      skip,
      take: limit,
      orderBy: { createdAt: 'asc' },
      include: { creator: { select: { fullName: true, email: true } } },
    }),
    prisma.vendor.count({ where: { hasAcceptedInvitation: true, status: 'PENDING_APPROVAL' } }),
  ]);

  sendSuccess(res, { vendors, total, page, limit });
}

// ─── Approve Vendor ─────────────────────────────────────────────────────────
export async function approveVendor(req: AuthRequest, res: Response): Promise<void> {
  const vendorId = parseInt(req.params.vendorId);
  const vendor = await prisma.vendor.findUnique({ where: { id: vendorId } });

  if (!vendor) { sendError(res, 'Vendor not found', 'NOT_FOUND', 404); return; }
  if (vendor.status === 'ACTIVE') {
    sendSuccess(res, vendor, 'Vendor is already active'); return;
  }

  const tempPassword = generateTempPassword();
  const passwordHash = await bcrypt.hash(tempPassword, 12);

  const updated = await prisma.vendor.update({
    where: { id: vendorId },
    data: { status: 'ACTIVE', isActive: true, passwordHash, invitationToken: null },
  });

  await sendVendorApprovalCredentials({
    vendorEmail: vendor.email,
    vendorName: vendor.name,
    tempPassword,
  });

  await createAuditEntry(req.user!.id, `VENDOR_APPROVED: ${vendor.email}`, 'VENDOR');
  await emitWebhook(WEBHOOK_EVENTS.VENDOR_APPROVED, { vendorId, email: vendor.email });

  sseService.sendToUser(req.user!.id, SSE_EVENTS.VENDOR_APPROVED, {
    vendorId,
    vendorName: vendor.name,
  });

  sendSuccess(res, updated, `Vendor approved. Credentials sent to ${vendor.email}`);
}

// ─── Reject Vendor ──────────────────────────────────────────────────────────
export async function rejectVendor(req: AuthRequest, res: Response): Promise<void> {
  const { data, errors } = validate(rejectVendorSchema, req.body);
  if (errors) { sendError(res, errors, 'VALIDATION_ERROR'); return; }

  const vendorId = parseInt(req.params.vendorId);
  const vendor = await prisma.vendor.findUnique({ where: { id: vendorId } });
  if (!vendor) { sendError(res, 'Vendor not found', 'NOT_FOUND', 404); return; }

  await prisma.vendor.update({
    where: { id: vendorId },
    data: { status: 'REJECTED', isActive: false },
  });

  await sendVendorRejection({ vendorEmail: vendor.email, vendorName: vendor.name, reason: data.reason });
  await createAuditEntry(req.user!.id, `VENDOR_REJECTED: ${vendor.email}`, 'VENDOR');
  await emitWebhook(WEBHOOK_EVENTS.VENDOR_REJECTED, { vendorId, reason: data.reason });

  sendSuccess(res, null, 'Vendor rejected');
}

// ─── Create Vendor (by clerk) ────────────────────────────────────────────────
export async function createVendor(req: AuthRequest, res: Response): Promise<void> {
  const { data, errors } = validate(createVendorSchema, req.body);
  if (errors) { sendError(res, errors, 'VALIDATION_ERROR'); return; }

  const exists = await prisma.vendor.findUnique({ where: { email: data.email } });
  if (exists) { sendError(res, 'Vendor with this email already exists', 'DUPLICATE_EMAIL'); return; }

  const invitationToken = uuidv4();
  const vendor = await prisma.vendor.create({
    data: {
      name: data.name,
      email: data.email,
      createdBy: req.user!.id,
      invitationToken,
      status: 'PENDING_APPROVAL',
    },
  });

  sendSuccess(res, vendor, 'Vendor created', 201);
}

// ─── List All Vendors ────────────────────────────────────────────────────────
export async function listVendors(req: AuthRequest, res: Response): Promise<void> {
  const { page, limit, skip } = parsePagination(req.query as Record<string, unknown>);
  const { status, search } = req.query as { status?: string; search?: string };

  const where: Record<string, unknown> = {};
  if (status) where.status = status;
  if (search) where.OR = [
    { name: { contains: search, mode: 'insensitive' } },
    { email: { contains: search, mode: 'insensitive' } },
  ];

  const [vendors, total] = await Promise.all([
    prisma.vendor.findMany({
      where,
      skip,
      take: limit,
      orderBy: { createdAt: 'desc' },
      include: { performance: true, _count: { select: { quotations: true } } },
    }),
    prisma.vendor.count({ where }),
  ]);

  sendSuccess(res, { vendors, total, page, limit });
}

// ─── Bulk Import Vendors from CSV ────────────────────────────────────────────
export async function bulkImportVendors(req: AuthRequest, res: Response): Promise<void> {
  if (!req.file) { sendError(res, 'CSV file required', 'NO_FILE'); return; }

  let rows: Record<string, string>[];
  try {
    rows = parse(req.file.buffer, { columns: true, trim: true, skip_empty_lines: true });
  } catch {
    sendError(res, 'Invalid CSV format', 'INVALID_CSV'); return;
  }

  const results = { created: 0, skipped: 0, errors: [] as string[] };

  for (const row of rows) {
    const { data, errors } = validate(bulkVendorRowSchema, row);
    if (errors) {
      results.errors.push(`Row (${row.email}): ${errors}`);
      continue;
    }

    const exists = await prisma.vendor.findUnique({ where: { email: data.email } });
    if (exists) {
      results.skipped++;
      continue;
    }

    try {
      await prisma.vendor.create({
        data: {
          name: data.name,
          email: data.email,
          createdBy: req.user!.id,
          invitationToken: uuidv4(),
          status: 'PENDING_APPROVAL',
        },
      });
      results.created++;
    } catch {
      results.errors.push(`Failed to create vendor: ${data.email}`);
    }
  }

  await createAuditEntry(req.user!.id, `BULK_VENDOR_IMPORT: ${results.created} created`, 'VENDOR');
  sendSuccess(res, results, `Import complete: ${results.created} created, ${results.skipped} skipped`);
}
