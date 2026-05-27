import { Request, Response } from 'express';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import { v4 as uuidv4 } from 'uuid';
import { parse } from 'csv-parse/sync';
import { prisma } from '../utils/prisma';
import { AuthRequest } from '../types';
import { sendSuccess, sendError, parsePagination } from '../utils/response';
import {
  validate,
  createVendorSchema,
  updateVendorSchema,
  approveVendorSchema,
  rejectVendorSchema,
  bulkVendorRowSchema,
} from '../validators';
import { createAuditEntry } from '../middleware/audit.middleware';
import { sseService, SSE_EVENTS } from '../services/sse.service';
import { emitWebhook, WEBHOOK_EVENTS } from '../services/webhook.service';
import {
  sendVendorRejection,
  sendVendorOnboardingInvitation,
} from '../services/email.service';
import {
  issueVendorPasswordSetup,
  isPasswordSetupTokenValid,
} from '../services/vendor-password.service';
import {
  onboardingInvitationSchema,
  vendorPasswordSetupSchema,
  vendorChangePasswordSchema,
} from '../validators';
import { generateVendorToken } from '../middleware/auth.middleware';
import { loginSchema } from '../validators';

const VENDOR_PORTAL = process.env.VENDOR_PORTAL_URL || 'http://localhost:5174';
const BACKEND_PUBLIC_URL =
  process.env.BACKEND_PUBLIC_URL || `http://localhost:${process.env.PORT || 3000}`;
const INVITE_EXPIRY_DAYS = 7;

function formatInviteCode(token: string): string {
  return `HLX-${token.replace(/-/g, '').slice(0, 6).toUpperCase()}`;
}

function getInvitationExpiry(createdAt: Date): Date {
  const d = new Date(createdAt);
  d.setDate(d.getDate() + INVITE_EXPIRY_DAYS);
  return d;
}

function mapInvitationStatus(vendor: {
  hasAcceptedInvitation: boolean;
  status: string;
  createdAt: Date;
}): 'pending' | 'in_queue' | 'approved' | 'expired' | 'declined' {
  if (vendor.status === 'REJECTED') return 'declined';
  if (vendor.status === 'ACTIVE' || vendor.status === 'APPROVED') return 'approved';
  if (vendor.hasAcceptedInvitation && vendor.status === 'PENDING_APPROVAL') return 'in_queue';
  if (new Date() > getInvitationExpiry(vendor.createdAt)) return 'expired';
  return 'pending';
}

function mapVendorToInvitation(vendor: {
  id: number;
  name: string;
  email: string;
  createdAt: Date;
  invitationToken: string | null;
  hasAcceptedInvitation: boolean;
  status: string;
}) {
  const expiresAt = getInvitationExpiry(vendor.createdAt);
  return {
    id: vendor.id,
    companyName: vendor.name,
    contactEmail: vendor.email,
    sentAt: vendor.createdAt.toISOString().slice(0, 10),
    expiresAt: expiresAt.toISOString().slice(0, 10),
    status: mapInvitationStatus(vendor),
    inviteCode: vendor.invitationToken ? formatInviteCode(vendor.invitationToken) : '—',
  };
}

// ─── Vendor Login ────────────────────────────────────────────────────────────
export async function vendorLogin(req: Request, res: Response): Promise<void> {
  const { data, errors } = validate(loginSchema, req.body);
  if (errors) { sendError(res, errors, 'VALIDATION_ERROR'); return; }

  const loginEmail = data.username.trim().toLowerCase();
  const vendor = await prisma.vendor.findUnique({ where: { email: loginEmail } });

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

// ─── Magic link login (from RFQ email) ───────────────────────────────────────
export async function vendorMagicLogin(req: Request, res: Response): Promise<void> {
  const token = (req.body?.token || req.query?.token) as string;
  if (!token?.trim()) {
    sendError(res, 'Magic link token required', 'INVALID_TOKEN', 400);
    return;
  }

  try {
    const payload = jwt.verify(token, process.env.VENDOR_JWT_SECRET!) as {
      sub: number;
      type: string;
      rfqId?: number;
    };
    if (payload.type !== 'vendor') {
      sendError(res, 'Invalid token', 'INVALID_TOKEN', 401);
      return;
    }

    const vendor = await prisma.vendor.findUnique({ where: { id: payload.sub } });
    if (!vendor || !vendor.isActive) {
      sendError(res, 'Invalid or expired link', 'LINK_EXPIRED', 401);
      return;
    }

    const sessionToken = generateVendorToken(vendor.id, payload.rfqId);
    await prisma.vendor.update({ where: { id: vendor.id }, data: { lastLoginAt: new Date() } });

    sendSuccess(res, {
      token: sessionToken,
      vendor: { id: vendor.id, name: vendor.name, email: vendor.email },
      rfqId: payload.rfqId ?? null,
    });
  } catch {
    sendError(res, 'Invalid or expired magic link', 'LINK_EXPIRED', 401);
  }
}

// ─── Accept Invitation ────────────────────────────────────────────────────────
export async function acceptInvitation(req: Request, res: Response): Promise<void> {
  const { token, rfq: rfqId } = req.query as { token: string; rfq: string };
  if (!token) { sendError(res, 'Invalid invitation link', 'INVALID_TOKEN', 400); return; }

  const vendor = await prisma.vendor.findUnique({ where: { invitationToken: token } });
  if (!vendor) { sendError(res, 'Invalid or expired invitation', 'INVALID_TOKEN', 404); return; }

  const brand = process.env.COMPANY_NAME || 'Heliflow';
  const pageStyle = `body{font-family:'Segoe UI',Arial,sans-serif;background:#e8edf2;padding:40px 16px;margin:0}
.wrap{max-width:480px;margin:0 auto;background:#fff;border-radius:4px;box-shadow:0 4px 20px rgba(0,45,98,.12);overflow:hidden}
.hdr{background:linear-gradient(135deg,#002d62,#0070c0);color:#fff;padding:24px 28px;font-size:18px;font-weight:600}
.body{padding:28px;color:#32363a;line-height:1.6;font-size:15px}
.body p{margin:0 0 12px}.ok{color:#107e3e;font-weight:600;font-size:17px}`;

  if (vendor.hasAcceptedInvitation) {
    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    res.status(200).send(`<!DOCTYPE html><html><head><meta charset="utf-8"/><title>${brand}</title><style>${pageStyle}</style></head><body>
<div class="wrap"><div class="hdr">${brand}</div><div class="body"><p class="ok">✓ Already accepted</p>
<p>Your invitation for <strong>${vendor.name}</strong> was already accepted. Our team will contact you after approval.</p></div></div></body></html>`);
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

  res.setHeader('Content-Type', 'text/html; charset=utf-8');
  res.status(200).send(`<!DOCTYPE html><html><head><meta charset="utf-8"/><title>${brand} — Accepted</title><style>${pageStyle}</style></head><body>
<div class="wrap"><div class="hdr">${brand} · Invitation Accepted</div><div class="body"><p class="ok">✓ Thank you for accepting</p>
<p>Supplier profile <strong>${vendor.name}</strong> is now with our procurement team for review.</p>
<p>After approval, you will receive a separate email with your vendor portal login credentials.</p></div></div></body></html>`);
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
  } else {
    await prisma.vendor.update({
      where: { id: vendor.id },
      data: { status: 'REJECTED', isActive: false },
    });
  }

  const brand = process.env.COMPANY_NAME || 'Heliflow';
  const pageStyle = `body{font-family:'Segoe UI',Arial,sans-serif;background:#e8edf2;padding:40px 16px;margin:0}
.wrap{max-width:480px;margin:0 auto;background:#fff;border-radius:4px;box-shadow:0 4px 20px rgba(0,45,98,.12);overflow:hidden}
.hdr{background:#6a6d70;color:#fff;padding:24px 28px;font-size:18px;font-weight:600}
.body{padding:28px;color:#32363a;line-height:1.6;font-size:15px}`;

  res.setHeader('Content-Type', 'text/html; charset=utf-8');
  res.status(200).send(`<!DOCTYPE html><html><head><meta charset="utf-8"/><title>${brand}</title><style>${pageStyle}</style></head><body>
<div class="wrap"><div class="hdr">${brand} · Invitation Declined</div><div class="body">
<p>You have declined the supplier onboarding invitation for <strong>${vendor.name}</strong>.</p>
<p>No further action is required. Contact procurement if this was done in error.</p></div></div></body></html>`);
}

// ─── Vendor Approval Queue ─────────────────────────────────────────────────
export async function getApprovalQueue(req: AuthRequest, res: Response): Promise<void> {
  const { page, limit, skip } = parsePagination(req.query as Record<string, unknown>);

  const [vendors, total] = await Promise.all([
    prisma.vendor.findMany({
      where: { status: 'PENDING_APPROVAL', hasAcceptedInvitation: true },
      skip,
      take: limit,
      orderBy: { createdAt: 'asc' },
      include: { creator: { select: { fullName: true, email: true } } },
    }),
    prisma.vendor.count({ where: { status: 'PENDING_APPROVAL', hasAcceptedInvitation: true } }),
  ]);

  sendSuccess(res, { vendors, total, page, limit });
}

// ─── Approve Vendor ─────────────────────────────────────────────────────────
export async function approveVendor(req: AuthRequest, res: Response): Promise<void> {
  const vendorId = parseInt(req.params.vendorId);
  const vendor = await prisma.vendor.findUnique({ where: { id: vendorId } });

  if (!vendor) { sendError(res, 'Vendor not found', 'NOT_FOUND', 404); return; }
  if (vendor.status === 'ACTIVE' || vendor.status === 'APPROVED') {
    sendSuccess(res, vendor, 'Vendor is already active'); return;
  }

  const updated = await prisma.vendor.update({
    where: { id: vendorId },
    data: {
      status: 'ACTIVE',
      isActive: true,
      invitationToken: null,
      hasAcceptedInvitation: true,
    },
  });

  await createAuditEntry(req.user!.id, `VENDOR_APPROVED: ${vendor.email}`, 'VENDOR');
  await emitWebhook(WEBHOOK_EVENTS.VENDOR_APPROVED, { vendorId, email: vendor.email });

  sseService.sendToUser(req.user!.id, SSE_EVENTS.VENDOR_APPROVED, {
    vendorId,
    vendorName: vendor.name,
  });

  const setupResult = await issueVendorPasswordSetup(vendorId);
  const baseMsg = `${vendor.name} approved and added to Vendors.`;
  const msg = setupResult.ok
    ? `${baseMsg} Password setup link emailed to ${setupResult.email}.`
    : `${baseMsg} Could not email password setup link: ${setupResult.error || 'unknown error'}. Resend from Vendors page.`;

  if (setupResult.ok) {
    await createAuditEntry(req.user!.id, `VENDOR_PASSWORD_SETUP_EMAILED: ${vendor.email}`, 'VENDOR');
  }

  sendSuccess(res, { ...updated, passwordSetupEmailSent: setupResult.ok }, msg);
}

// ─── Validate password setup token (public) ───────────────────────────────────
export async function validatePasswordSetupToken(req: Request, res: Response): Promise<void> {
  const token = (req.query.token as string)?.trim();
  if (!token) {
    sendError(res, 'Setup link is invalid or missing', 'INVALID_TOKEN', 400);
    return;
  }

  const vendor = await prisma.vendor.findUnique({ where: { passwordSetupToken: token } });
  if (!vendor || !isPasswordSetupTokenValid(vendor)) {
    sendError(res, 'This setup link is invalid or has expired', 'INVALID_TOKEN', 400);
    return;
  }

  sendSuccess(res, {
    valid: true,
    email: vendor.email,
    vendorName: vendor.name,
    hasExistingPassword: !!vendor.passwordHash,
  });
}

// ─── Complete password setup via email link (public) ─────────────────────────
export async function completePasswordSetup(req: Request, res: Response): Promise<void> {
  const { data, errors } = validate(vendorPasswordSetupSchema, req.body);
  if (errors) { sendError(res, errors, 'VALIDATION_ERROR'); return; }

  const vendor = await prisma.vendor.findUnique({ where: { passwordSetupToken: data.token } });
  if (!vendor || !isPasswordSetupTokenValid(vendor)) {
    sendError(res, 'This setup link is invalid or has expired', 'INVALID_TOKEN', 400);
    return;
  }
  if (!vendor.isActive) {
    sendError(res, 'Vendor account is not active', 'NOT_ACTIVE');
    return;
  }

  const passwordHash = await bcrypt.hash(data.password, 12);
  await prisma.vendor.update({
    where: { id: vendor.id },
    data: {
      passwordHash,
      passwordSetupToken: null,
      passwordSetupTokenExpiresAt: null,
    },
  });

  const token = generateVendorToken(vendor.id);
  await prisma.vendor.update({ where: { id: vendor.id }, data: { lastLoginAt: new Date() } });

  sendSuccess(
    res,
    {
      token,
      vendor: { id: vendor.id, name: vendor.name, email: vendor.email },
    },
    'Password set successfully. You are now signed in.'
  );
}

// ─── Vendor change password (authenticated) ─────────────────────────────────
export async function vendorChangePassword(req: AuthRequest, res: Response): Promise<void> {
  const { data, errors } = validate(vendorChangePasswordSchema, req.body);
  if (errors) { sendError(res, errors, 'VALIDATION_ERROR'); return; }

  const vendor = await prisma.vendor.findUnique({ where: { id: req.vendor!.id } });
  if (!vendor || !vendor.passwordHash) {
    sendError(res, 'No password on file. Use the setup link from your approval email.', 'NO_PASSWORD');
    return;
  }

  const valid = await bcrypt.compare(data.currentPassword, vendor.passwordHash);
  if (!valid) {
    sendError(res, 'Current password is incorrect', 'INVALID_CREDENTIALS', 401);
    return;
  }

  const passwordHash = await bcrypt.hash(data.newPassword, 12);
  await prisma.vendor.update({
    where: { id: vendor.id },
    data: { passwordHash },
  });

  await createAuditEntry(null, `VENDOR_PASSWORD_CHANGED: ${vendor.email}`, 'VENDOR');

  sendSuccess(res, null, 'Password updated successfully');
}

// ─── Resend password setup email (admin) ─────────────────────────────────────
export async function resendPasswordSetup(req: AuthRequest, res: Response): Promise<void> {
  const vendorId = parseInt(req.params.vendorId);
  const result = await issueVendorPasswordSetup(vendorId);

  if (!result.ok) {
    sendError(res, result.error || 'Failed to send setup email', 'EMAIL_ERROR', 400);
    return;
  }

  await createAuditEntry(req.user!.id, `VENDOR_PASSWORD_SETUP_RESENT: ${result.email}`, 'VENDOR');
  sendSuccess(res, { emailSent: true }, `Password setup link emailed to ${result.email}`);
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

// ─── Onboarding invitations (New Onboarding page) ───────────────────────────
export async function listOnboardingInvitations(req: AuthRequest, res: Response): Promise<void> {
  const vendors = await prisma.vendor.findMany({
    where: {
      status: 'PENDING_APPROVAL',
      invitationToken: { not: null },
    },
    orderBy: { createdAt: 'desc' },
    take: 100,
  });

  sendSuccess(res, {
    invitations: vendors.map(mapVendorToInvitation),
    total: vendors.length,
  });
}

export async function sendOnboardingInvitation(req: AuthRequest, res: Response): Promise<void> {
  const { data, errors } = validate(onboardingInvitationSchema, req.body);
  if (errors) { sendError(res, errors, 'VALIDATION_ERROR'); return; }

  const email = data.contactEmail.toLowerCase().trim();
  const existing = await prisma.vendor.findUnique({ where: { email } });
  if (existing) {
    sendError(res, 'A vendor with this email already exists', 'DUPLICATE_EMAIL');
    return;
  }

  const invitationToken = uuidv4();
  const vendor = await prisma.vendor.create({
    data: {
      name: data.companyName.trim(),
      email,
      createdBy: req.user!.id,
      invitationToken,
      status: 'PENDING_APPROVAL',
      hasAcceptedInvitation: false,
    },
  });

  const inviteCode = formatInviteCode(invitationToken);
  const acceptLink = `${BACKEND_PUBLIC_URL}/api/vendors/accept-invitation?token=${invitationToken}`;
  const declineLink = `${BACKEND_PUBLIC_URL}/api/vendors/decline-invitation?token=${invitationToken}`;

  const emailResult = await sendVendorOnboardingInvitation({
    vendorEmail: email,
    vendorName: vendor.name,
    contactPerson: data.contactPerson,
    inviteCode,
    acceptLink,
    declineLink,
    notes: data.notes,
  });

  await createAuditEntry(req.user!.id, `ONBOARDING_INVITE_SENT: ${email}`, 'VENDOR');

  const msg = emailResult.ok
    ? `Invitation email sent to ${email} with Accept / Decline options.`
    : `Vendor record created but email failed: ${emailResult.error}. Check SMTP settings.`;

  sendSuccess(
    res,
    { invitation: mapVendorToInvitation(vendor), emailSent: emailResult.ok },
    msg,
    201
  );
}

export async function resendOnboardingInvitation(req: AuthRequest, res: Response): Promise<void> {
  const vendorId = parseInt(req.params.vendorId);
  const vendor = await prisma.vendor.findUnique({ where: { id: vendorId } });
  if (!vendor || !vendor.invitationToken) {
    sendError(res, 'Invitation not found', 'NOT_FOUND', 404);
    return;
  }
  if (vendor.hasAcceptedInvitation) {
    sendError(res, 'Vendor already accepted — cannot resend invitation', 'ALREADY_ACCEPTED');
    return;
  }
  const acceptLink = `${BACKEND_PUBLIC_URL}/api/vendors/accept-invitation?token=${vendor.invitationToken}`;
  const declineLink = `${BACKEND_PUBLIC_URL}/api/vendors/decline-invitation?token=${vendor.invitationToken}`;

  const emailResult = await sendVendorOnboardingInvitation({
    vendorEmail: vendor.email,
    vendorName: vendor.name,
    inviteCode: formatInviteCode(vendor.invitationToken),
    acceptLink,
    declineLink,
  });

  const msg = emailResult.ok
    ? `Invitation resent to ${vendor.email}`
    : `Resend failed: ${emailResult.error}`;

  sendSuccess(res, { emailSent: emailResult.ok }, msg);
}

export async function deleteOnboardingInvitation(req: AuthRequest, res: Response): Promise<void> {
  const vendorId = parseInt(req.params.vendorId);
  const vendor = await prisma.vendor.findUnique({ where: { id: vendorId } });
  if (!vendor) { sendError(res, 'Invitation not found', 'NOT_FOUND', 404); return; }
  if (vendor.isActive || vendor.status === 'ACTIVE') {
    sendError(res, 'Cannot delete an active vendor', 'FORBIDDEN', 403);
    return;
  }
  await prisma.vendor.delete({ where: { id: vendorId } });
  await createAuditEntry(req.user!.id, `ONBOARDING_INVITE_DELETED: ${vendor.email}`, 'VENDOR');
  sendSuccess(res, null, 'Invitation removed');
}

/** Dev/admin: mark invitation accepted without email link click */
export async function simulateOnboardingAccept(req: AuthRequest, res: Response): Promise<void> {
  const vendorId = parseInt(req.params.vendorId);
  const vendor = await prisma.vendor.findUnique({ where: { id: vendorId } });
  if (!vendor) { sendError(res, 'Invitation not found', 'NOT_FOUND', 404); return; }

  const updated = await prisma.vendor.update({
    where: { id: vendorId },
    data: { hasAcceptedInvitation: true, invitationAcceptedAt: new Date() },
  });

  await createAuditEntry(req.user!.id, `ONBOARDING_INVITE_SIMULATED_ACCEPT: ${vendor.email}`, 'VENDOR');

  sendSuccess(
    res,
    { invitation: mapVendorToInvitation(updated) },
    `${vendor.name} marked as accepted — now in Onboarding Queue for approval.`
  );
}

function sanitizeVendorRecord(
  vendor: Record<string, unknown> & {
    passwordHash?: string | null;
    passwordSetupToken?: string | null;
    passwordSetupTokenExpiresAt?: Date | null;
  }
) {
  const { passwordHash, passwordSetupToken, passwordSetupTokenExpiresAt, ...rest } = vendor;
  return {
    ...rest,
    hasPortalCredentials: !!passwordHash,
    passwordSetupPending:
      Boolean(rest.isActive) &&
      !passwordHash &&
      !!passwordSetupToken &&
      !!passwordSetupTokenExpiresAt &&
      new Date() < new Date(passwordSetupTokenExpiresAt),
  };
}

// ─── Update Vendor (admin/clerk) ─────────────────────────────────────────────
export async function updateVendor(req: AuthRequest, res: Response): Promise<void> {
  const vendorId = parseInt(req.params.vendorId, 10);
  if (Number.isNaN(vendorId)) {
    sendError(res, 'Invalid vendor id', 'VALIDATION_ERROR', 400);
    return;
  }

  const { data, errors } = validate(updateVendorSchema, req.body);
  if (errors) {
    sendError(res, errors, 'VALIDATION_ERROR');
    return;
  }

  const vendor = await prisma.vendor.findUnique({ where: { id: vendorId } });
  if (!vendor) {
    sendError(res, 'Vendor not found', 'NOT_FOUND', 404);
    return;
  }

  if (data.email && data.email !== vendor.email) {
    const exists = await prisma.vendor.findUnique({ where: { email: data.email } });
    if (exists && exists.id !== vendorId) {
      sendError(res, 'Vendor with this email already exists', 'DUPLICATE_EMAIL');
      return;
    }
  }

  const nextActive = data.isActive !== undefined ? data.isActive : vendor.isActive;
  const updated = await prisma.vendor.update({
    where: { id: vendorId },
    data: {
      ...(data.name !== undefined ? { name: data.name } : {}),
      ...(data.email !== undefined ? { email: data.email } : {}),
      ...(data.isActive !== undefined
        ? {
            isActive: data.isActive,
            status: data.isActive ? 'ACTIVE' : 'INACTIVE',
          }
        : {}),
    },
    include: { performance: true },
  });

  await createAuditEntry(
    req.user!.id,
    `VENDOR_UPDATED: #${vendorId} (${updated.email}) active=${nextActive}`,
    'VENDOR'
  );

  sendSuccess(res, sanitizeVendorRecord(updated as typeof updated & Record<string, unknown>), 'Vendor updated');
}

// ─── Delete Vendor (admin/clerk) ─────────────────────────────────────────────
export async function deleteVendor(req: AuthRequest, res: Response): Promise<void> {
  const vendorId = parseInt(req.params.vendorId, 10);
  if (Number.isNaN(vendorId)) {
    sendError(res, 'Invalid vendor id', 'VALIDATION_ERROR', 400);
    return;
  }

  const vendor = await prisma.vendor.findUnique({
    where: { id: vendorId },
    include: {
      _count: { select: { purchaseOrders: true, invoices: true } },
    },
  });
  if (!vendor) {
    sendError(res, 'Vendor not found', 'NOT_FOUND', 404);
    return;
  }

  const { purchaseOrders, invoices } = vendor._count;
  if (purchaseOrders > 0 || invoices > 0) {
    sendError(
      res,
      'Cannot delete — this vendor has purchase orders or invoices. Use the Active toggle to deactivate instead.',
      'VENDOR_IN_USE',
      409
    );
    return;
  }

  try {
    await prisma.$transaction(
      async (tx) => {
        const quotations = await tx.quotation.findMany({
          where: { vendorId },
          select: { id: true },
        });
        const quotationIds = quotations.map((q) => q.id);

        if (quotationIds.length > 0) {
          await tx.rFQ.updateMany({
            where: { selectedQuotationId: { in: quotationIds } },
            data: { selectedQuotationId: null },
          });
          await tx.requestApproval.deleteMany({
            where: {
              referenceId: { in: quotationIds },
              module: { in: ['Quotations', 'Quotation'] },
            },
          });
          await tx.quotationItem.deleteMany({ where: { quotationId: { in: quotationIds } } });
          await tx.quotation.deleteMany({ where: { vendorId } });
        }

        await tx.vendorNotification.deleteMany({ where: { vendorId } });
        await tx.orderFeedback.deleteMany({ where: { vendorId } });
        await tx.vendorsOnPOInfoCopy.deleteMany({ where: { vendorId } });
        await tx.rFQVendor.deleteMany({ where: { vendorId } });
        await tx.vendorPerformance.deleteMany({ where: { vendorId } });
        await tx.vendor.delete({ where: { id: vendorId } });
      },
      { maxWait: 15000, timeout: 30000 }
    );
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    sendError(res, `Delete failed: ${msg}`, 'DELETE_FAILED', 500);
    return;
  }

  await createAuditEntry(req.user!.id, `VENDOR_DELETED: ${vendor.email}`, 'VENDOR');
  sendSuccess(res, null, 'Vendor deleted');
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

  const safeVendors = vendors.map(({ passwordHash, passwordSetupToken, passwordSetupTokenExpiresAt, ...rest }) => ({
    ...rest,
    hasPortalCredentials: !!passwordHash,
    passwordSetupPending:
      rest.isActive &&
      !passwordHash &&
      !!passwordSetupToken &&
      !!passwordSetupTokenExpiresAt &&
      new Date() < passwordSetupTokenExpiresAt,
  }));

  sendSuccess(res, { vendors: safeVendors, total, page, limit });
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
