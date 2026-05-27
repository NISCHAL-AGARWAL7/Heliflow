"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.vendorLogin = vendorLogin;
exports.vendorMagicLogin = vendorMagicLogin;
exports.acceptInvitation = acceptInvitation;
exports.declineInvitation = declineInvitation;
exports.getApprovalQueue = getApprovalQueue;
exports.approveVendor = approveVendor;
exports.validatePasswordSetupToken = validatePasswordSetupToken;
exports.completePasswordSetup = completePasswordSetup;
exports.vendorChangePassword = vendorChangePassword;
exports.resendPasswordSetup = resendPasswordSetup;
exports.rejectVendor = rejectVendor;
exports.listOnboardingInvitations = listOnboardingInvitations;
exports.sendOnboardingInvitation = sendOnboardingInvitation;
exports.resendOnboardingInvitation = resendOnboardingInvitation;
exports.deleteOnboardingInvitation = deleteOnboardingInvitation;
exports.simulateOnboardingAccept = simulateOnboardingAccept;
exports.updateVendor = updateVendor;
exports.deleteVendor = deleteVendor;
exports.createVendor = createVendor;
exports.listVendors = listVendors;
exports.bulkImportVendors = bulkImportVendors;
const bcryptjs_1 = __importDefault(require("bcryptjs"));
const jsonwebtoken_1 = __importDefault(require("jsonwebtoken"));
const uuid_1 = require("uuid");
const sync_1 = require("csv-parse/sync");
const prisma_1 = require("../utils/prisma");
const response_1 = require("../utils/response");
const validators_1 = require("../validators");
const audit_middleware_1 = require("../middleware/audit.middleware");
const sse_service_1 = require("../services/sse.service");
const webhook_service_1 = require("../services/webhook.service");
const email_service_1 = require("../services/email.service");
const vendor_password_service_1 = require("../services/vendor-password.service");
const validators_2 = require("../validators");
const auth_middleware_1 = require("../middleware/auth.middleware");
const validators_3 = require("../validators");
const VENDOR_PORTAL = process.env.VENDOR_PORTAL_URL || 'http://localhost:5174';
const BACKEND_PUBLIC_URL = process.env.BACKEND_PUBLIC_URL || `http://localhost:${process.env.PORT || 3000}`;
const INVITE_EXPIRY_DAYS = 7;
function formatInviteCode(token) {
    return `HLX-${token.replace(/-/g, '').slice(0, 6).toUpperCase()}`;
}
function getInvitationExpiry(createdAt) {
    const d = new Date(createdAt);
    d.setDate(d.getDate() + INVITE_EXPIRY_DAYS);
    return d;
}
function mapInvitationStatus(vendor) {
    if (vendor.status === 'REJECTED')
        return 'declined';
    if (vendor.status === 'ACTIVE' || vendor.status === 'APPROVED')
        return 'approved';
    if (vendor.hasAcceptedInvitation && vendor.status === 'PENDING_APPROVAL')
        return 'in_queue';
    if (new Date() > getInvitationExpiry(vendor.createdAt))
        return 'expired';
    return 'pending';
}
function mapVendorToInvitation(vendor) {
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
async function vendorLogin(req, res) {
    const { data, errors } = (0, validators_1.validate)(validators_3.loginSchema, req.body);
    if (errors) {
        (0, response_1.sendError)(res, errors, 'VALIDATION_ERROR');
        return;
    }
    const loginEmail = data.username.trim().toLowerCase();
    const vendor = await prisma_1.prisma.vendor.findUnique({ where: { email: loginEmail } });
    if (!vendor || !vendor.isActive || !vendor.passwordHash) {
        (0, response_1.sendError)(res, 'Invalid credentials or account not activated', 'INVALID_CREDENTIALS', 401);
        return;
    }
    const valid = await bcryptjs_1.default.compare(data.password, vendor.passwordHash);
    if (!valid) {
        (0, response_1.sendError)(res, 'Invalid credentials', 'INVALID_CREDENTIALS', 401);
        return;
    }
    const token = (0, auth_middleware_1.generateVendorToken)(vendor.id);
    await prisma_1.prisma.vendor.update({ where: { id: vendor.id }, data: { lastLoginAt: new Date() } });
    (0, response_1.sendSuccess)(res, {
        token,
        vendor: { id: vendor.id, name: vendor.name, email: vendor.email },
    }, 'Vendor login successful');
}
// ─── Magic link login (from RFQ email) ───────────────────────────────────────
async function vendorMagicLogin(req, res) {
    const token = (req.body?.token || req.query?.token);
    if (!token?.trim()) {
        (0, response_1.sendError)(res, 'Magic link token required', 'INVALID_TOKEN', 400);
        return;
    }
    try {
        const payload = jsonwebtoken_1.default.verify(token, process.env.VENDOR_JWT_SECRET);
        if (payload.type !== 'vendor') {
            (0, response_1.sendError)(res, 'Invalid token', 'INVALID_TOKEN', 401);
            return;
        }
        const vendor = await prisma_1.prisma.vendor.findUnique({ where: { id: payload.sub } });
        if (!vendor || !vendor.isActive) {
            (0, response_1.sendError)(res, 'Invalid or expired link', 'LINK_EXPIRED', 401);
            return;
        }
        const sessionToken = (0, auth_middleware_1.generateVendorToken)(vendor.id, payload.rfqId);
        await prisma_1.prisma.vendor.update({ where: { id: vendor.id }, data: { lastLoginAt: new Date() } });
        (0, response_1.sendSuccess)(res, {
            token: sessionToken,
            vendor: { id: vendor.id, name: vendor.name, email: vendor.email },
            rfqId: payload.rfqId ?? null,
        });
    }
    catch {
        (0, response_1.sendError)(res, 'Invalid or expired magic link', 'LINK_EXPIRED', 401);
    }
}
// ─── Accept Invitation ────────────────────────────────────────────────────────
async function acceptInvitation(req, res) {
    const { token, rfq: rfqId } = req.query;
    if (!token) {
        (0, response_1.sendError)(res, 'Invalid invitation link', 'INVALID_TOKEN', 400);
        return;
    }
    const vendor = await prisma_1.prisma.vendor.findUnique({ where: { invitationToken: token } });
    if (!vendor) {
        (0, response_1.sendError)(res, 'Invalid or expired invitation', 'INVALID_TOKEN', 404);
        return;
    }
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
    await prisma_1.prisma.vendor.update({
        where: { id: vendor.id },
        data: { hasAcceptedInvitation: true, invitationAcceptedAt: new Date() },
    });
    if (rfqId) {
        await prisma_1.prisma.rFQVendor.updateMany({
            where: { vendorId: vendor.id, rfqId: parseInt(rfqId) },
            data: { status: 'ACCEPTED', acceptedAt: new Date() },
        });
    }
    await (0, audit_middleware_1.createAuditEntry)(null, `VENDOR_ACCEPTED_INVITATION: ${vendor.email}`, 'VENDOR');
    // Notify procurement clerk via SSE
    const clerks = await prisma_1.prisma.userRole.findMany({
        where: { role: { roleName: 'purchase_clerk' } },
        include: { user: true },
    });
    clerks.forEach((ur) => {
        sse_service_1.sseService.sendToUser(ur.userId, sse_service_1.SSE_EVENTS.NOTIFICATION, {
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
async function declineInvitation(req, res) {
    const { token, rfq: rfqId } = req.query;
    const vendor = await prisma_1.prisma.vendor.findUnique({ where: { invitationToken: token } });
    if (!vendor) {
        (0, response_1.sendError)(res, 'Invalid invitation', 'INVALID_TOKEN', 404);
        return;
    }
    if (rfqId) {
        await prisma_1.prisma.rFQVendor.updateMany({
            where: { vendorId: vendor.id, rfqId: parseInt(rfqId) },
            data: { status: 'DECLINED' },
        });
    }
    else {
        await prisma_1.prisma.vendor.update({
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
async function getApprovalQueue(req, res) {
    const { page, limit, skip } = (0, response_1.parsePagination)(req.query);
    const [vendors, total] = await Promise.all([
        prisma_1.prisma.vendor.findMany({
            where: { status: 'PENDING_APPROVAL', hasAcceptedInvitation: true },
            skip,
            take: limit,
            orderBy: { createdAt: 'asc' },
            include: { creator: { select: { fullName: true, email: true } } },
        }),
        prisma_1.prisma.vendor.count({ where: { status: 'PENDING_APPROVAL', hasAcceptedInvitation: true } }),
    ]);
    (0, response_1.sendSuccess)(res, { vendors, total, page, limit });
}
// ─── Approve Vendor ─────────────────────────────────────────────────────────
async function approveVendor(req, res) {
    const vendorId = parseInt(req.params.vendorId);
    const vendor = await prisma_1.prisma.vendor.findUnique({ where: { id: vendorId } });
    if (!vendor) {
        (0, response_1.sendError)(res, 'Vendor not found', 'NOT_FOUND', 404);
        return;
    }
    if (vendor.status === 'ACTIVE' || vendor.status === 'APPROVED') {
        (0, response_1.sendSuccess)(res, vendor, 'Vendor is already active');
        return;
    }
    const updated = await prisma_1.prisma.vendor.update({
        where: { id: vendorId },
        data: {
            status: 'ACTIVE',
            isActive: true,
            invitationToken: null,
            hasAcceptedInvitation: true,
        },
    });
    await (0, audit_middleware_1.createAuditEntry)(req.user.id, `VENDOR_APPROVED: ${vendor.email}`, 'VENDOR');
    await (0, webhook_service_1.emitWebhook)(webhook_service_1.WEBHOOK_EVENTS.VENDOR_APPROVED, { vendorId, email: vendor.email });
    sse_service_1.sseService.sendToUser(req.user.id, sse_service_1.SSE_EVENTS.VENDOR_APPROVED, {
        vendorId,
        vendorName: vendor.name,
    });
    const setupResult = await (0, vendor_password_service_1.issueVendorPasswordSetup)(vendorId);
    const baseMsg = `${vendor.name} approved and added to Vendors.`;
    const msg = setupResult.ok
        ? `${baseMsg} Password setup link emailed to ${setupResult.email}.`
        : `${baseMsg} Could not email password setup link: ${setupResult.error || 'unknown error'}. Resend from Vendors page.`;
    if (setupResult.ok) {
        await (0, audit_middleware_1.createAuditEntry)(req.user.id, `VENDOR_PASSWORD_SETUP_EMAILED: ${vendor.email}`, 'VENDOR');
    }
    (0, response_1.sendSuccess)(res, { ...updated, passwordSetupEmailSent: setupResult.ok }, msg);
}
// ─── Validate password setup token (public) ───────────────────────────────────
async function validatePasswordSetupToken(req, res) {
    const token = req.query.token?.trim();
    if (!token) {
        (0, response_1.sendError)(res, 'Setup link is invalid or missing', 'INVALID_TOKEN', 400);
        return;
    }
    const vendor = await prisma_1.prisma.vendor.findUnique({ where: { passwordSetupToken: token } });
    if (!vendor || !(0, vendor_password_service_1.isPasswordSetupTokenValid)(vendor)) {
        (0, response_1.sendError)(res, 'This setup link is invalid or has expired', 'INVALID_TOKEN', 400);
        return;
    }
    (0, response_1.sendSuccess)(res, {
        valid: true,
        email: vendor.email,
        vendorName: vendor.name,
        hasExistingPassword: !!vendor.passwordHash,
    });
}
// ─── Complete password setup via email link (public) ─────────────────────────
async function completePasswordSetup(req, res) {
    const { data, errors } = (0, validators_1.validate)(validators_2.vendorPasswordSetupSchema, req.body);
    if (errors) {
        (0, response_1.sendError)(res, errors, 'VALIDATION_ERROR');
        return;
    }
    const vendor = await prisma_1.prisma.vendor.findUnique({ where: { passwordSetupToken: data.token } });
    if (!vendor || !(0, vendor_password_service_1.isPasswordSetupTokenValid)(vendor)) {
        (0, response_1.sendError)(res, 'This setup link is invalid or has expired', 'INVALID_TOKEN', 400);
        return;
    }
    if (!vendor.isActive) {
        (0, response_1.sendError)(res, 'Vendor account is not active', 'NOT_ACTIVE');
        return;
    }
    const passwordHash = await bcryptjs_1.default.hash(data.password, 12);
    await prisma_1.prisma.vendor.update({
        where: { id: vendor.id },
        data: {
            passwordHash,
            passwordSetupToken: null,
            passwordSetupTokenExpiresAt: null,
        },
    });
    const token = (0, auth_middleware_1.generateVendorToken)(vendor.id);
    await prisma_1.prisma.vendor.update({ where: { id: vendor.id }, data: { lastLoginAt: new Date() } });
    (0, response_1.sendSuccess)(res, {
        token,
        vendor: { id: vendor.id, name: vendor.name, email: vendor.email },
    }, 'Password set successfully. You are now signed in.');
}
// ─── Vendor change password (authenticated) ─────────────────────────────────
async function vendorChangePassword(req, res) {
    const { data, errors } = (0, validators_1.validate)(validators_2.vendorChangePasswordSchema, req.body);
    if (errors) {
        (0, response_1.sendError)(res, errors, 'VALIDATION_ERROR');
        return;
    }
    const vendor = await prisma_1.prisma.vendor.findUnique({ where: { id: req.vendor.id } });
    if (!vendor || !vendor.passwordHash) {
        (0, response_1.sendError)(res, 'No password on file. Use the setup link from your approval email.', 'NO_PASSWORD');
        return;
    }
    const valid = await bcryptjs_1.default.compare(data.currentPassword, vendor.passwordHash);
    if (!valid) {
        (0, response_1.sendError)(res, 'Current password is incorrect', 'INVALID_CREDENTIALS', 401);
        return;
    }
    const passwordHash = await bcryptjs_1.default.hash(data.newPassword, 12);
    await prisma_1.prisma.vendor.update({
        where: { id: vendor.id },
        data: { passwordHash },
    });
    await (0, audit_middleware_1.createAuditEntry)(null, `VENDOR_PASSWORD_CHANGED: ${vendor.email}`, 'VENDOR');
    (0, response_1.sendSuccess)(res, null, 'Password updated successfully');
}
// ─── Resend password setup email (admin) ─────────────────────────────────────
async function resendPasswordSetup(req, res) {
    const vendorId = parseInt(req.params.vendorId);
    const result = await (0, vendor_password_service_1.issueVendorPasswordSetup)(vendorId);
    if (!result.ok) {
        (0, response_1.sendError)(res, result.error || 'Failed to send setup email', 'EMAIL_ERROR', 400);
        return;
    }
    await (0, audit_middleware_1.createAuditEntry)(req.user.id, `VENDOR_PASSWORD_SETUP_RESENT: ${result.email}`, 'VENDOR');
    (0, response_1.sendSuccess)(res, { emailSent: true }, `Password setup link emailed to ${result.email}`);
}
// ─── Reject Vendor ──────────────────────────────────────────────────────────
async function rejectVendor(req, res) {
    const { data, errors } = (0, validators_1.validate)(validators_1.rejectVendorSchema, req.body);
    if (errors) {
        (0, response_1.sendError)(res, errors, 'VALIDATION_ERROR');
        return;
    }
    const vendorId = parseInt(req.params.vendorId);
    const vendor = await prisma_1.prisma.vendor.findUnique({ where: { id: vendorId } });
    if (!vendor) {
        (0, response_1.sendError)(res, 'Vendor not found', 'NOT_FOUND', 404);
        return;
    }
    await prisma_1.prisma.vendor.update({
        where: { id: vendorId },
        data: { status: 'REJECTED', isActive: false },
    });
    await (0, email_service_1.sendVendorRejection)({ vendorEmail: vendor.email, vendorName: vendor.name, reason: data.reason });
    await (0, audit_middleware_1.createAuditEntry)(req.user.id, `VENDOR_REJECTED: ${vendor.email}`, 'VENDOR');
    await (0, webhook_service_1.emitWebhook)(webhook_service_1.WEBHOOK_EVENTS.VENDOR_REJECTED, { vendorId, reason: data.reason });
    (0, response_1.sendSuccess)(res, null, 'Vendor rejected');
}
// ─── Onboarding invitations (New Onboarding page) ───────────────────────────
async function listOnboardingInvitations(req, res) {
    const vendors = await prisma_1.prisma.vendor.findMany({
        where: {
            status: 'PENDING_APPROVAL',
            invitationToken: { not: null },
        },
        orderBy: { createdAt: 'desc' },
        take: 100,
    });
    (0, response_1.sendSuccess)(res, {
        invitations: vendors.map(mapVendorToInvitation),
        total: vendors.length,
    });
}
async function sendOnboardingInvitation(req, res) {
    const { data, errors } = (0, validators_1.validate)(validators_2.onboardingInvitationSchema, req.body);
    if (errors) {
        (0, response_1.sendError)(res, errors, 'VALIDATION_ERROR');
        return;
    }
    const email = data.contactEmail.toLowerCase().trim();
    const existing = await prisma_1.prisma.vendor.findUnique({ where: { email } });
    if (existing) {
        (0, response_1.sendError)(res, 'A vendor with this email already exists', 'DUPLICATE_EMAIL');
        return;
    }
    const invitationToken = (0, uuid_1.v4)();
    const vendor = await prisma_1.prisma.vendor.create({
        data: {
            name: data.companyName.trim(),
            email,
            createdBy: req.user.id,
            invitationToken,
            status: 'PENDING_APPROVAL',
            hasAcceptedInvitation: false,
        },
    });
    const inviteCode = formatInviteCode(invitationToken);
    const acceptLink = `${BACKEND_PUBLIC_URL}/api/vendors/accept-invitation?token=${invitationToken}`;
    const declineLink = `${BACKEND_PUBLIC_URL}/api/vendors/decline-invitation?token=${invitationToken}`;
    const emailResult = await (0, email_service_1.sendVendorOnboardingInvitation)({
        vendorEmail: email,
        vendorName: vendor.name,
        contactPerson: data.contactPerson,
        inviteCode,
        acceptLink,
        declineLink,
        notes: data.notes,
    });
    await (0, audit_middleware_1.createAuditEntry)(req.user.id, `ONBOARDING_INVITE_SENT: ${email}`, 'VENDOR');
    const msg = emailResult.ok
        ? `Invitation email sent to ${email} with Accept / Decline options.`
        : `Vendor record created but email failed: ${emailResult.error}. Check SMTP settings.`;
    (0, response_1.sendSuccess)(res, { invitation: mapVendorToInvitation(vendor), emailSent: emailResult.ok }, msg, 201);
}
async function resendOnboardingInvitation(req, res) {
    const vendorId = parseInt(req.params.vendorId);
    const vendor = await prisma_1.prisma.vendor.findUnique({ where: { id: vendorId } });
    if (!vendor || !vendor.invitationToken) {
        (0, response_1.sendError)(res, 'Invitation not found', 'NOT_FOUND', 404);
        return;
    }
    if (vendor.hasAcceptedInvitation) {
        (0, response_1.sendError)(res, 'Vendor already accepted — cannot resend invitation', 'ALREADY_ACCEPTED');
        return;
    }
    const acceptLink = `${BACKEND_PUBLIC_URL}/api/vendors/accept-invitation?token=${vendor.invitationToken}`;
    const declineLink = `${BACKEND_PUBLIC_URL}/api/vendors/decline-invitation?token=${vendor.invitationToken}`;
    const emailResult = await (0, email_service_1.sendVendorOnboardingInvitation)({
        vendorEmail: vendor.email,
        vendorName: vendor.name,
        inviteCode: formatInviteCode(vendor.invitationToken),
        acceptLink,
        declineLink,
    });
    const msg = emailResult.ok
        ? `Invitation resent to ${vendor.email}`
        : `Resend failed: ${emailResult.error}`;
    (0, response_1.sendSuccess)(res, { emailSent: emailResult.ok }, msg);
}
async function deleteOnboardingInvitation(req, res) {
    const vendorId = parseInt(req.params.vendorId);
    const vendor = await prisma_1.prisma.vendor.findUnique({ where: { id: vendorId } });
    if (!vendor) {
        (0, response_1.sendError)(res, 'Invitation not found', 'NOT_FOUND', 404);
        return;
    }
    if (vendor.isActive || vendor.status === 'ACTIVE') {
        (0, response_1.sendError)(res, 'Cannot delete an active vendor', 'FORBIDDEN', 403);
        return;
    }
    await prisma_1.prisma.vendor.delete({ where: { id: vendorId } });
    await (0, audit_middleware_1.createAuditEntry)(req.user.id, `ONBOARDING_INVITE_DELETED: ${vendor.email}`, 'VENDOR');
    (0, response_1.sendSuccess)(res, null, 'Invitation removed');
}
/** Dev/admin: mark invitation accepted without email link click */
async function simulateOnboardingAccept(req, res) {
    const vendorId = parseInt(req.params.vendorId);
    const vendor = await prisma_1.prisma.vendor.findUnique({ where: { id: vendorId } });
    if (!vendor) {
        (0, response_1.sendError)(res, 'Invitation not found', 'NOT_FOUND', 404);
        return;
    }
    const updated = await prisma_1.prisma.vendor.update({
        where: { id: vendorId },
        data: { hasAcceptedInvitation: true, invitationAcceptedAt: new Date() },
    });
    await (0, audit_middleware_1.createAuditEntry)(req.user.id, `ONBOARDING_INVITE_SIMULATED_ACCEPT: ${vendor.email}`, 'VENDOR');
    (0, response_1.sendSuccess)(res, { invitation: mapVendorToInvitation(updated) }, `${vendor.name} marked as accepted — now in Onboarding Queue for approval.`);
}
function sanitizeVendorRecord(vendor) {
    const { passwordHash, passwordSetupToken, passwordSetupTokenExpiresAt, ...rest } = vendor;
    return {
        ...rest,
        hasPortalCredentials: !!passwordHash,
        passwordSetupPending: Boolean(rest.isActive) &&
            !passwordHash &&
            !!passwordSetupToken &&
            !!passwordSetupTokenExpiresAt &&
            new Date() < new Date(passwordSetupTokenExpiresAt),
    };
}
// ─── Update Vendor (admin/clerk) ─────────────────────────────────────────────
async function updateVendor(req, res) {
    const vendorId = parseInt(req.params.vendorId, 10);
    if (Number.isNaN(vendorId)) {
        (0, response_1.sendError)(res, 'Invalid vendor id', 'VALIDATION_ERROR', 400);
        return;
    }
    const { data, errors } = (0, validators_1.validate)(validators_1.updateVendorSchema, req.body);
    if (errors) {
        (0, response_1.sendError)(res, errors, 'VALIDATION_ERROR');
        return;
    }
    const vendor = await prisma_1.prisma.vendor.findUnique({ where: { id: vendorId } });
    if (!vendor) {
        (0, response_1.sendError)(res, 'Vendor not found', 'NOT_FOUND', 404);
        return;
    }
    if (data.email && data.email !== vendor.email) {
        const exists = await prisma_1.prisma.vendor.findUnique({ where: { email: data.email } });
        if (exists && exists.id !== vendorId) {
            (0, response_1.sendError)(res, 'Vendor with this email already exists', 'DUPLICATE_EMAIL');
            return;
        }
    }
    const nextActive = data.isActive !== undefined ? data.isActive : vendor.isActive;
    const updated = await prisma_1.prisma.vendor.update({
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
    await (0, audit_middleware_1.createAuditEntry)(req.user.id, `VENDOR_UPDATED: #${vendorId} (${updated.email}) active=${nextActive}`, 'VENDOR');
    (0, response_1.sendSuccess)(res, sanitizeVendorRecord(updated), 'Vendor updated');
}
// ─── Delete Vendor (admin/clerk) ─────────────────────────────────────────────
async function deleteVendor(req, res) {
    const vendorId = parseInt(req.params.vendorId, 10);
    if (Number.isNaN(vendorId)) {
        (0, response_1.sendError)(res, 'Invalid vendor id', 'VALIDATION_ERROR', 400);
        return;
    }
    const vendor = await prisma_1.prisma.vendor.findUnique({
        where: { id: vendorId },
        include: {
            _count: { select: { purchaseOrders: true, invoices: true } },
        },
    });
    if (!vendor) {
        (0, response_1.sendError)(res, 'Vendor not found', 'NOT_FOUND', 404);
        return;
    }
    const { purchaseOrders, invoices } = vendor._count;
    if (purchaseOrders > 0 || invoices > 0) {
        (0, response_1.sendError)(res, 'Cannot delete — this vendor has purchase orders or invoices. Use the Active toggle to deactivate instead.', 'VENDOR_IN_USE', 409);
        return;
    }
    try {
        await prisma_1.prisma.$transaction(async (tx) => {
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
        });
    }
    catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        (0, response_1.sendError)(res, `Delete failed: ${msg}`, 'DELETE_FAILED', 500);
        return;
    }
    await (0, audit_middleware_1.createAuditEntry)(req.user.id, `VENDOR_DELETED: ${vendor.email}`, 'VENDOR');
    (0, response_1.sendSuccess)(res, null, 'Vendor deleted');
}
// ─── Create Vendor (by clerk) ────────────────────────────────────────────────
async function createVendor(req, res) {
    const { data, errors } = (0, validators_1.validate)(validators_1.createVendorSchema, req.body);
    if (errors) {
        (0, response_1.sendError)(res, errors, 'VALIDATION_ERROR');
        return;
    }
    const exists = await prisma_1.prisma.vendor.findUnique({ where: { email: data.email } });
    if (exists) {
        (0, response_1.sendError)(res, 'Vendor with this email already exists', 'DUPLICATE_EMAIL');
        return;
    }
    const invitationToken = (0, uuid_1.v4)();
    const vendor = await prisma_1.prisma.vendor.create({
        data: {
            name: data.name,
            email: data.email,
            createdBy: req.user.id,
            invitationToken,
            status: 'PENDING_APPROVAL',
        },
    });
    (0, response_1.sendSuccess)(res, vendor, 'Vendor created', 201);
}
// ─── List All Vendors ────────────────────────────────────────────────────────
async function listVendors(req, res) {
    const { page, limit, skip } = (0, response_1.parsePagination)(req.query);
    const { status, search } = req.query;
    const where = {};
    if (status)
        where.status = status;
    if (search)
        where.OR = [
            { name: { contains: search, mode: 'insensitive' } },
            { email: { contains: search, mode: 'insensitive' } },
        ];
    const [vendors, total] = await Promise.all([
        prisma_1.prisma.vendor.findMany({
            where,
            skip,
            take: limit,
            orderBy: { createdAt: 'desc' },
            include: { performance: true, _count: { select: { quotations: true } } },
        }),
        prisma_1.prisma.vendor.count({ where }),
    ]);
    const safeVendors = vendors.map(({ passwordHash, passwordSetupToken, passwordSetupTokenExpiresAt, ...rest }) => ({
        ...rest,
        hasPortalCredentials: !!passwordHash,
        passwordSetupPending: rest.isActive &&
            !passwordHash &&
            !!passwordSetupToken &&
            !!passwordSetupTokenExpiresAt &&
            new Date() < passwordSetupTokenExpiresAt,
    }));
    (0, response_1.sendSuccess)(res, { vendors: safeVendors, total, page, limit });
}
// ─── Bulk Import Vendors from CSV ────────────────────────────────────────────
async function bulkImportVendors(req, res) {
    if (!req.file) {
        (0, response_1.sendError)(res, 'CSV file required', 'NO_FILE');
        return;
    }
    let rows;
    try {
        rows = (0, sync_1.parse)(req.file.buffer, { columns: true, trim: true, skip_empty_lines: true });
    }
    catch {
        (0, response_1.sendError)(res, 'Invalid CSV format', 'INVALID_CSV');
        return;
    }
    const results = { created: 0, skipped: 0, errors: [] };
    for (const row of rows) {
        const { data, errors } = (0, validators_1.validate)(validators_1.bulkVendorRowSchema, row);
        if (errors) {
            results.errors.push(`Row (${row.email}): ${errors}`);
            continue;
        }
        const exists = await prisma_1.prisma.vendor.findUnique({ where: { email: data.email } });
        if (exists) {
            results.skipped++;
            continue;
        }
        try {
            await prisma_1.prisma.vendor.create({
                data: {
                    name: data.name,
                    email: data.email,
                    createdBy: req.user.id,
                    invitationToken: (0, uuid_1.v4)(),
                    status: 'PENDING_APPROVAL',
                },
            });
            results.created++;
        }
        catch {
            results.errors.push(`Failed to create vendor: ${data.email}`);
        }
    }
    await (0, audit_middleware_1.createAuditEntry)(req.user.id, `BULK_VENDOR_IMPORT: ${results.created} created`, 'VENDOR');
    (0, response_1.sendSuccess)(res, results, `Import complete: ${results.created} created, ${results.skipped} skipped`);
}
//# sourceMappingURL=vendor.controller.js.map