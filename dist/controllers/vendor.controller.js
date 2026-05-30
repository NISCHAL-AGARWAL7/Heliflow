"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.vendorLogin = vendorLogin;
exports.vendorMagicLogin = vendorMagicLogin;
exports.acceptInvitation = acceptInvitation;
exports.uploadOnboardingDocuments = uploadOnboardingDocuments;
exports.declineInvitation = declineInvitation;
exports.getApprovalQueue = getApprovalQueue;
exports.listPendingVendorDocuments = listPendingVendorDocuments;
exports.listVendorOnboardingDocuments = listVendorOnboardingDocuments;
exports.verifyVendorDocument = verifyVendorDocument;
exports.rejectVendorDocument = rejectVendorDocument;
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
const path_1 = __importDefault(require("path"));
const bcryptjs_1 = __importDefault(require("bcryptjs"));
const jsonwebtoken_1 = __importDefault(require("jsonwebtoken"));
const client_1 = require("@prisma/client");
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
const cloudinary_service_1 = require("../services/cloudinary.service");
const VENDOR_PORTAL = process.env.VENDOR_PORTAL_URL || 'http://localhost:5174';
const BACKEND_PUBLIC_URL = process.env.BACKEND_PUBLIC_URL || `http://localhost:${process.env.PORT || 3000}`;
const INVITE_EXPIRY_DAYS = 7;
const VENDOR_STATUS = {
    INVITED: 'INVITED',
    INVITATION_ACCEPTED: 'INVITATION_ACCEPTED',
    DOCUMENTS_SUBMITTED: 'DOCUMENTS_SUBMITTED',
    PENDING_APPROVAL: 'PENDING_APPROVAL',
    APPROVED: 'APPROVED',
    ACTIVE: 'ACTIVE',
    REJECTED: 'REJECTED',
};
const REQUIRED_ONBOARDING_DOCUMENTS = [
    'Vendor Data Excel',
    'GST Registration Certificate',
    'PAN Card',
    'Company Incorporation Certificate',
    'Cancelled Cheque / Bank Letter',
    'MSME Certificate',
    'ISO / Quality Certificate',
    'Other Compliance Document',
];
const ALLOWED_DOCUMENT_MIME_TYPES = new Set([
    'application/pdf',
    'image/jpeg',
    'image/png',
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    'application/vnd.ms-excel',
]);
function formatInviteCode(token) {
    return `HLX-${token.replace(/-/g, '').slice(0, 6).toUpperCase()}`;
}
function getInvitationExpiry(createdAt) {
    const d = new Date(createdAt);
    d.setDate(d.getDate() + INVITE_EXPIRY_DAYS);
    return d;
}
function mapInvitationStatus(vendor) {
    if (vendor.status === VENDOR_STATUS.REJECTED)
        return 'declined';
    if (vendor.status === VENDOR_STATUS.ACTIVE || vendor.status === VENDOR_STATUS.APPROVED)
        return 'approved';
    if (vendor.hasAcceptedInvitation &&
        [VENDOR_STATUS.PENDING_APPROVAL, VENDOR_STATUS.DOCUMENTS_SUBMITTED].includes(vendor.status))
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
const VENDOR_DOCUMENT_SELECT = client_1.Prisma.sql `
  "id",
  "vendor_id" AS "vendorId",
  "document_type" AS "documentType",
  "original_name" AS "originalName",
  "file_name" AS "fileName",
  "public_url" AS "publicUrl",
  "mime_type" AS "mimeType",
  "file_size" AS "fileSize",
  "status",
  "uploaded_at" AS "uploadedAt",
  "verified_by_id" AS "verifiedById",
  "verified_at" AS "verifiedAt",
  "rejection_reason" AS "rejectionReason"
`;
async function listVendorDocuments(vendorId) {
    return prisma_1.prisma.$queryRaw `
    SELECT ${VENDOR_DOCUMENT_SELECT}
    FROM "vendor_documents"
    WHERE "vendor_id" = ${vendorId}
    ORDER BY "created_at" DESC
  `;
}
async function listVendorDocumentsByVendorIds(vendorIds) {
    const grouped = new Map();
    if (vendorIds.length === 0)
        return grouped;
    const rows = await prisma_1.prisma.$queryRaw `
    SELECT ${VENDOR_DOCUMENT_SELECT}
    FROM "vendor_documents"
    WHERE "vendor_id" IN (${client_1.Prisma.join(vendorIds)})
    ORDER BY "vendor_id", "created_at" DESC
  `;
    for (const row of rows) {
        const existing = grouped.get(row.vendorId);
        if (existing) {
            existing.push(row);
        }
        else {
            grouped.set(row.vendorId, [row]);
        }
    }
    return grouped;
}
function summarizeDocuments(docs) {
    const uploaded = new Set(docs.map((d) => d.documentType));
    return {
        required: REQUIRED_ONBOARDING_DOCUMENTS.length,
        uploaded: uploaded.size,
        pending: docs.filter((d) => d.status === 'PENDING').length,
        verified: docs.filter((d) => d.status === 'VERIFIED').length,
        rejected: docs.filter((d) => d.status === 'REJECTED').length,
    };
}
function fieldValue(value, maxLength) {
    const text = String(value || '').trim();
    return text ? text.slice(0, maxLength) : null;
}
function onboardingUploadPage(params) {
    const { brand, token, vendorName, message, error } = params;
    const options = REQUIRED_ONBOARDING_DOCUMENTS
        .map((d) => `<option value="${d}">${d}</option>`)
        .join('');
    const pageStyle = `body{font-family:'72','Segoe UI',Arial,sans-serif;background:#f5f6f7;margin:0;color:#32363a}
.shell{max-width:860px;margin:32px auto;padding:0 16px}.card{background:#fff;border:1px solid #d9e0e7;border-radius:4px;box-shadow:0 2px 8px rgba(34,54,73,.12);overflow:hidden}
.hdr{background:#0a6ed1;color:#fff;padding:18px 24px;font-size:18px;font-weight:700}.body{padding:24px}.sub{color:#6a6d70;margin:4px 0 20px}
.grid{display:grid;grid-template-columns:220px 1fr;gap:12px;align-items:center;margin:12px 0}.grid label{font-size:13px;font-weight:600}
.section{font-size:15px;font-weight:800;margin:22px 0 10px}.two{display:grid;grid-template-columns:1fr 1fr;gap:12px}
select,input,textarea{width:100%;box-sizing:border-box;padding:9px;border:1px solid #89919a;border-radius:4px;background:#fff}textarea{min-height:72px;resize:vertical}.row{border:1px solid #d9e0e7;border-radius:4px;padding:14px;margin-bottom:12px;background:#fafafa}
.btn{background:#0a6ed1;color:#fff;border:0;border-radius:4px;padding:10px 18px;font-weight:700;cursor:pointer}.msg{padding:12px 14px;border-radius:4px;margin-bottom:16px;font-weight:600}.ok{background:#ecfdf3;color:#107e3e}.err{background:#fff1f1;color:#bb0000}`;
    const rows = REQUIRED_ONBOARDING_DOCUMENTS.slice(0, 6).map((doc) => `
    <div class="row">
      <div class="grid"><label>Document Type</label><select name="documentTypes">${options}</select></div>
      <script>document.currentScript.previousElementSibling.querySelector('select').value=${JSON.stringify(doc)}</script>
      <div class="grid"><label>Upload File</label><input name="documents" type="file" accept=".pdf,.jpg,.jpeg,.png,.docx,.xlsx,.xls"/></div>
    </div>
  `).join('');
    return `<!DOCTYPE html><html><head><meta charset="utf-8"/><title>${brand} Onboarding</title><style>${pageStyle}</style></head><body>
<div class="shell"><div class="card"><div class="hdr">${brand} · Supplier Onboarding</div><div class="body">
${message ? `<div class="msg ok">${message}</div>` : ''}${error ? `<div class="msg err">${error}</div>` : ''}
<h2 style="margin:0">Welcome, ${vendorName}</h2><p class="sub">Submit company, bank, Excel, and compliance documents for procurement review.</p>
<form method="post" action="/api/vendors/onboarding-documents?token=${encodeURIComponent(token)}" enctype="multipart/form-data">
<div class="section">Company Details</div>
<div class="two">
  <div class="grid"><label>Company Name</label><input name="companyName" value="${vendorName}" required maxlength="200"/></div>
  <div class="grid"><label>Contact Person</label><input name="contactPerson" maxlength="200"/></div>
</div>
<div class="two">
  <div class="grid"><label>Phone</label><input name="phone" maxlength="30"/></div>
  <div class="grid"><label>Website</label><input name="website" maxlength="200"/></div>
</div>
<div class="grid"><label>Address</label><textarea name="address" maxlength="500"></textarea></div>
<div class="two">
  <div class="grid"><label>GST Number</label><input name="gstNumber" maxlength="30"/></div>
  <div class="grid"><label>PAN Number</label><input name="panNumber" maxlength="20"/></div>
</div>
<div class="section">Bank Details</div>
<div class="two">
  <div class="grid"><label>Bank Name</label><input name="bankName" maxlength="200"/></div>
  <div class="grid"><label>Account Number</label><input name="bankAccountNumber" maxlength="60"/></div>
</div>
<div class="two">
  <div class="grid"><label>IFSC Code</label><input name="bankIfscCode" maxlength="20"/></div>
  <div class="grid"><label>Branch</label><input name="bankBranch" maxlength="200"/></div>
</div>
<div class="grid"><label>Notes</label><textarea name="onboardingNotes"></textarea></div>
<div class="section">Uploads</div>
${rows}
<button class="btn" type="submit">Submit documents for review</button>
</form></div></div></div></body></html>`;
}
// ─── Vendor Login ────────────────────────────────────────────────────────────
async function vendorLogin(req, res) {
    const parsed = (0, validators_1.validate)(validators_3.loginSchema, req.body);
    if (!parsed.ok) {
        (0, response_1.sendError)(res, parsed.errors, 'VALIDATION_ERROR');
        return;
    }
    const form = parsed.data;
    const loginEmail = form.username.trim().toLowerCase();
    const vendor = await prisma_1.prisma.vendor.findUnique({ where: { email: loginEmail } });
    if (!vendor || !vendor.isActive || !vendor.passwordHash) {
        (0, response_1.sendError)(res, 'Invalid credentials or account not activated', 'INVALID_CREDENTIALS', 401);
        return;
    }
    const valid = await bcryptjs_1.default.compare(form.password, vendor.passwordHash);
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
    if (vendor.hasAcceptedInvitation) {
        res.setHeader('Content-Type', 'text/html; charset=utf-8');
        res.status(200).send(onboardingUploadPage({
            brand,
            token,
            vendorName: vendor.name,
            message: 'Invitation already accepted. You can upload or replace documents below.',
        }));
        return;
    }
    await prisma_1.prisma.vendor.update({
        where: { id: vendor.id },
        data: {
            hasAcceptedInvitation: true,
            invitationAcceptedAt: new Date(),
            status: VENDOR_STATUS.INVITATION_ACCEPTED,
        },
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
    res.status(200).send(onboardingUploadPage({
        brand,
        token,
        vendorName: vendor.name,
        message: 'Invitation accepted. Please upload compliance documents for review.',
    }));
}
// ─── Public onboarding document upload via invitation token ─────────────────
async function uploadOnboardingDocuments(req, res) {
    const token = req.query.token?.trim();
    if (!token) {
        (0, response_1.sendError)(res, 'Invalid invitation link', 'INVALID_TOKEN', 400);
        return;
    }
    const vendor = await prisma_1.prisma.vendor.findUnique({ where: { invitationToken: token } });
    if (!vendor) {
        (0, response_1.sendError)(res, 'Invalid or expired invitation', 'INVALID_TOKEN', 404);
        return;
    }
    const files = (req.files || [])
        .filter((file) => file.size > 0);
    const documentTypes = Array.isArray(req.body.documentTypes)
        ? req.body.documentTypes
        : [req.body.documentTypes].filter(Boolean);
    if (files.length === 0) {
        res.setHeader('Content-Type', 'text/html; charset=utf-8');
        res.status(400).send(onboardingUploadPage({
            brand: process.env.COMPANY_NAME || 'Heliflow',
            token,
            vendorName: vendor.name,
            error: 'Please choose at least one document file.',
        }));
        return;
    }
    if (!process.env.CLOUDINARY_CLOUD_NAME || !process.env.CLOUDINARY_API_KEY || !process.env.CLOUDINARY_API_SECRET) {
        res.setHeader('Content-Type', 'text/html; charset=utf-8');
        res.status(503).send(onboardingUploadPage({
            brand: process.env.COMPANY_NAME || 'Heliflow',
            token,
            vendorName: vendor.name,
            error: 'Document upload storage is not configured. Please contact procurement to enable Cloudinary uploads.',
        }));
        return;
    }
    const companyName = fieldValue(req.body.companyName, 200) || vendor.name;
    await prisma_1.prisma.$executeRaw `
    UPDATE "Vendor"
    SET
      "name" = ${companyName},
      "phone" = ${fieldValue(req.body.phone, 30)},
      "contactPerson" = ${fieldValue(req.body.contactPerson, 200)},
      "website" = ${fieldValue(req.body.website, 200)},
      "address" = ${fieldValue(req.body.address, 500)},
      "gst_number" = ${fieldValue(req.body.gstNumber, 30)},
      "pan_number" = ${fieldValue(req.body.panNumber, 20)},
      "bank_name" = ${fieldValue(req.body.bankName, 200)},
      "bank_account_number" = ${fieldValue(req.body.bankAccountNumber, 60)},
      "bank_ifsc_code" = ${fieldValue(req.body.bankIfscCode, 20)},
      "bank_branch" = ${fieldValue(req.body.bankBranch, 200)},
      "onboarding_notes" = ${fieldValue(req.body.onboardingNotes, 5000)}
    WHERE "id" = ${vendor.id}
  `;
    let saved = 0;
    for (let i = 0; i < files.length; i += 1) {
        const file = files[i];
        const documentType = String(documentTypes[i] || REQUIRED_ONBOARDING_DOCUMENTS[0]);
        if (!ALLOWED_DOCUMENT_MIME_TYPES.has(file.mimetype))
            continue;
        const ext = path_1.default.extname(file.originalname).toLowerCase() || '.bin';
        const publicId = `${Date.now()}-${(0, uuid_1.v4)()}`;
        const fileName = `${publicId}${ext}`;
        let uploadResult;
        try {
            uploadResult = await (0, cloudinary_service_1.uploadBufferToCloudinary)({
                buffer: file.buffer,
                mimeType: file.mimetype,
                folder: `heliflow/vendor-documents/${vendor.id}`,
                publicId,
            });
        }
        catch (err) {
            res.setHeader('Content-Type', 'text/html; charset=utf-8');
            res.status(502).send(onboardingUploadPage({
                brand: process.env.COMPANY_NAME || 'Heliflow',
                token,
                vendorName: vendor.name,
                error: err instanceof Error ? err.message : 'Cloudinary upload failed. Please try again later.',
            }));
            return;
        }
        await prisma_1.prisma.$executeRaw `
      INSERT INTO "vendor_documents" (
        "vendor_id", "document_type", "original_name", "file_name", "storage_path",
        "public_url", "mime_type", "file_size", "status", "updated_at"
      )
      VALUES (
        ${vendor.id}, ${documentType}, ${file.originalname}, ${fileName}, ${uploadResult.publicId},
        ${uploadResult.publicUrl}, ${file.mimetype}, ${uploadResult.bytes || file.size}, ${'PENDING'}, ${new Date()}
      )
    `;
        saved += 1;
    }
    if (saved === 0) {
        res.setHeader('Content-Type', 'text/html; charset=utf-8');
        res.status(400).send(onboardingUploadPage({
            brand: process.env.COMPANY_NAME || 'Heliflow',
            token,
            vendorName: vendor.name,
            error: 'No supported files were uploaded. Use PDF, JPG, PNG, DOCX, XLS, or XLSX.',
        }));
        return;
    }
    await prisma_1.prisma.vendor.update({
        where: { id: vendor.id },
        data: {
            hasAcceptedInvitation: true,
            invitationAcceptedAt: vendor.invitationAcceptedAt || new Date(),
            status: VENDOR_STATUS.PENDING_APPROVAL,
        },
    });
    await (0, audit_middleware_1.createAuditEntry)(null, `VENDOR_ONBOARDING_DOCUMENTS_UPLOADED: ${vendor.email} (${saved})`, 'VENDOR');
    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    res.status(200).send(onboardingUploadPage({
        brand: process.env.COMPANY_NAME || 'Heliflow',
        token,
        vendorName: vendor.name,
        message: `${saved} document${saved === 1 ? '' : 's'} submitted for procurement review.`,
    }));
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
            data: { status: VENDOR_STATUS.REJECTED, isActive: false },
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
            where: { status: VENDOR_STATUS.PENDING_APPROVAL, hasAcceptedInvitation: true },
            skip,
            take: limit,
            orderBy: { createdAt: 'asc' },
            include: { creator: { select: { fullName: true, email: true } } },
        }),
        prisma_1.prisma.vendor.count({ where: { status: VENDOR_STATUS.PENDING_APPROVAL, hasAcceptedInvitation: true } }),
    ]);
    const documentsByVendor = await listVendorDocumentsByVendorIds(vendors.map((v) => v.id));
    const enriched = vendors.map((vendor) => {
        const documents = documentsByVendor.get(vendor.id) ?? [];
        return { ...vendor, documents, documentSummary: summarizeDocuments(documents) };
    });
    (0, response_1.sendSuccess)(res, { vendors: enriched, total, page, limit });
}
async function listPendingVendorDocuments(req, res) {
    const rows = await prisma_1.prisma.$queryRaw `
    SELECT
      d."id",
      d."vendor_id" AS "vendorId",
      d."document_type" AS "documentType",
      d."original_name" AS "originalName",
      d."file_name" AS "fileName",
      d."public_url" AS "publicUrl",
      d."mime_type" AS "mimeType",
      d."file_size" AS "fileSize",
      d."status",
      d."uploaded_at" AS "uploadedAt",
      d."verified_by_id" AS "verifiedById",
      d."verified_at" AS "verifiedAt",
      d."rejection_reason" AS "rejectionReason",
      v."name" AS "vendorName",
      v."email" AS "vendorEmail",
      v."status" AS "vendorStatus"
    FROM "vendor_documents" d
    INNER JOIN "Vendor" v ON v."id" = d."vendor_id"
    WHERE d."status" = 'PENDING'
    ORDER BY d."uploaded_at" DESC
    LIMIT 100
  `;
    (0, response_1.sendSuccess)(res, { documents: rows, total: rows.length });
}
async function listVendorOnboardingDocuments(req, res) {
    const vendorId = parseInt(req.params.vendorId);
    const vendor = await prisma_1.prisma.vendor.findUnique({ where: { id: vendorId } });
    if (!vendor) {
        (0, response_1.sendError)(res, 'Vendor not found', 'NOT_FOUND', 404);
        return;
    }
    const documents = await listVendorDocuments(vendorId);
    (0, response_1.sendSuccess)(res, {
        vendor: { id: vendor.id, name: vendor.name, email: vendor.email },
        documents,
        summary: summarizeDocuments(documents),
        requiredDocuments: REQUIRED_ONBOARDING_DOCUMENTS,
    });
}
async function verifyVendorDocument(req, res) {
    const documentId = parseInt(req.params.documentId);
    const rows = await prisma_1.prisma.$queryRaw `
    UPDATE "vendor_documents"
    SET "status" = 'VERIFIED', "verified_by_id" = ${req.user.id}, "verified_at" = ${new Date()},
        "rejection_reason" = NULL, "updated_at" = ${new Date()}
    WHERE "id" = ${documentId}
    RETURNING
      "id", "vendor_id" AS "vendorId", "document_type" AS "documentType",
      "original_name" AS "originalName", "file_name" AS "fileName", "public_url" AS "publicUrl",
      "mime_type" AS "mimeType", "file_size" AS "fileSize", "status",
      "uploaded_at" AS "uploadedAt", "verified_by_id" AS "verifiedById",
      "verified_at" AS "verifiedAt", "rejection_reason" AS "rejectionReason"
  `;
    if (!rows[0]) {
        (0, response_1.sendError)(res, 'Document not found', 'NOT_FOUND', 404);
        return;
    }
    await (0, audit_middleware_1.createAuditEntry)(req.user.id, `VENDOR_DOCUMENT_VERIFIED: #${documentId}`, 'VENDOR');
    (0, response_1.sendSuccess)(res, rows[0], 'Document verified');
}
async function rejectVendorDocument(req, res) {
    const documentId = parseInt(req.params.documentId);
    const reason = String(req.body.reason || '').trim();
    if (reason.length < 5) {
        (0, response_1.sendError)(res, 'Rejection reason must be at least 5 characters', 'VALIDATION_ERROR');
        return;
    }
    const rows = await prisma_1.prisma.$queryRaw `
    UPDATE "vendor_documents"
    SET "status" = 'REJECTED', "rejection_reason" = ${reason}, "verified_by_id" = ${req.user.id},
        "verified_at" = ${new Date()}, "updated_at" = ${new Date()}
    WHERE "id" = ${documentId}
    RETURNING
      "id", "vendor_id" AS "vendorId", "document_type" AS "documentType",
      "original_name" AS "originalName", "file_name" AS "fileName", "public_url" AS "publicUrl",
      "mime_type" AS "mimeType", "file_size" AS "fileSize", "status",
      "uploaded_at" AS "uploadedAt", "verified_by_id" AS "verifiedById",
      "verified_at" AS "verifiedAt", "rejection_reason" AS "rejectionReason"
  `;
    if (!rows[0]) {
        (0, response_1.sendError)(res, 'Document not found', 'NOT_FOUND', 404);
        return;
    }
    await (0, audit_middleware_1.createAuditEntry)(req.user.id, `VENDOR_DOCUMENT_REJECTED: #${documentId}`, 'VENDOR');
    (0, response_1.sendSuccess)(res, rows[0], 'Document rejected');
}
// ─── Approve Vendor ─────────────────────────────────────────────────────────
async function approveVendor(req, res) {
    const vendorId = parseInt(req.params.vendorId);
    const vendor = await prisma_1.prisma.vendor.findUnique({ where: { id: vendorId } });
    if (!vendor) {
        (0, response_1.sendError)(res, 'Vendor not found', 'NOT_FOUND', 404);
        return;
    }
    if (vendor.status === VENDOR_STATUS.ACTIVE || vendor.status === VENDOR_STATUS.APPROVED) {
        (0, response_1.sendSuccess)(res, vendor, 'Vendor is already active');
        return;
    }
    const updated = await prisma_1.prisma.vendor.update({
        where: { id: vendorId },
        data: {
            status: VENDOR_STATUS.APPROVED,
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
    const parsed = (0, validators_1.validate)(validators_2.vendorPasswordSetupSchema, req.body);
    if (!parsed.ok) {
        (0, response_1.sendError)(res, parsed.errors, 'VALIDATION_ERROR');
        return;
    }
    const form = parsed.data;
    const vendor = await prisma_1.prisma.vendor.findUnique({ where: { passwordSetupToken: form.token } });
    if (!vendor || !(0, vendor_password_service_1.isPasswordSetupTokenValid)(vendor)) {
        (0, response_1.sendError)(res, 'This setup link is invalid or has expired', 'INVALID_TOKEN', 400);
        return;
    }
    if (!vendor.isActive) {
        (0, response_1.sendError)(res, 'Vendor account is not active', 'NOT_ACTIVE');
        return;
    }
    const passwordHash = await bcryptjs_1.default.hash(form.password, 12);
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
    const parsed = (0, validators_1.validate)(validators_2.vendorChangePasswordSchema, req.body);
    if (!parsed.ok) {
        (0, response_1.sendError)(res, parsed.errors, 'VALIDATION_ERROR');
        return;
    }
    const form = parsed.data;
    const vendor = await prisma_1.prisma.vendor.findUnique({ where: { id: req.vendor.id } });
    if (!vendor || !vendor.passwordHash) {
        (0, response_1.sendError)(res, 'No password on file. Use the setup link from your approval email.', 'NO_PASSWORD');
        return;
    }
    const valid = await bcryptjs_1.default.compare(form.currentPassword, vendor.passwordHash);
    if (!valid) {
        (0, response_1.sendError)(res, 'Current password is incorrect', 'INVALID_CREDENTIALS', 401);
        return;
    }
    const passwordHash = await bcryptjs_1.default.hash(form.newPassword, 12);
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
    const parsed = (0, validators_1.validate)(validators_1.rejectVendorSchema, req.body);
    if (!parsed.ok) {
        (0, response_1.sendError)(res, parsed.errors, 'VALIDATION_ERROR');
        return;
    }
    const form = parsed.data;
    const vendorId = parseInt(req.params.vendorId);
    const vendor = await prisma_1.prisma.vendor.findUnique({ where: { id: vendorId } });
    if (!vendor) {
        (0, response_1.sendError)(res, 'Vendor not found', 'NOT_FOUND', 404);
        return;
    }
    await prisma_1.prisma.vendor.update({
        where: { id: vendorId },
        data: { status: VENDOR_STATUS.REJECTED, isActive: false },
    });
    await (0, email_service_1.sendVendorRejection)({ vendorEmail: vendor.email, vendorName: vendor.name, reason: form.reason });
    await (0, audit_middleware_1.createAuditEntry)(req.user.id, `VENDOR_REJECTED: ${vendor.email}`, 'VENDOR');
    await (0, webhook_service_1.emitWebhook)(webhook_service_1.WEBHOOK_EVENTS.VENDOR_REJECTED, { vendorId, reason: form.reason });
    (0, response_1.sendSuccess)(res, null, 'Vendor rejected');
}
// ─── Onboarding invitations (New Onboarding page) ───────────────────────────
async function listOnboardingInvitations(req, res) {
    const vendors = await prisma_1.prisma.vendor.findMany({
        where: {
            status: {
                in: [
                    VENDOR_STATUS.INVITED,
                    VENDOR_STATUS.INVITATION_ACCEPTED,
                    VENDOR_STATUS.PENDING_APPROVAL,
                    VENDOR_STATUS.DOCUMENTS_SUBMITTED,
                ],
            },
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
    const parsed = (0, validators_1.validate)(validators_2.onboardingInvitationSchema, req.body);
    if (!parsed.ok) {
        (0, response_1.sendError)(res, parsed.errors, 'VALIDATION_ERROR');
        return;
    }
    const form = parsed.data;
    const email = form.contactEmail.toLowerCase().trim();
    const existing = await prisma_1.prisma.vendor.findUnique({ where: { email } });
    if (existing) {
        (0, response_1.sendError)(res, 'A vendor with this email already exists', 'DUPLICATE_EMAIL');
        return;
    }
    const invitationToken = (0, uuid_1.v4)();
    const vendor = await prisma_1.prisma.vendor.create({
        data: {
            name: form.companyName.trim(),
            email,
            createdBy: req.user.id,
            invitationToken,
            status: VENDOR_STATUS.INVITED,
            hasAcceptedInvitation: false,
        },
    });
    const inviteCode = formatInviteCode(invitationToken);
    const acceptLink = `${BACKEND_PUBLIC_URL}/api/vendors/accept-invitation?token=${invitationToken}`;
    const declineLink = `${BACKEND_PUBLIC_URL}/api/vendors/decline-invitation?token=${invitationToken}`;
    const emailResult = await (0, email_service_1.sendVendorOnboardingInvitation)({
        vendorEmail: email,
        vendorName: vendor.name,
        contactPerson: form.contactPerson,
        inviteCode,
        acceptLink,
        declineLink,
        notes: form.notes,
        items: form.items,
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
    if (vendor.isActive || vendor.status === VENDOR_STATUS.ACTIVE || vendor.status === VENDOR_STATUS.APPROVED) {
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
        data: {
            hasAcceptedInvitation: true,
            invitationAcceptedAt: new Date(),
            status: VENDOR_STATUS.INVITATION_ACCEPTED,
        },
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
    const parsed = (0, validators_1.validate)(validators_1.updateVendorSchema, req.body);
    if (!parsed.ok) {
        (0, response_1.sendError)(res, parsed.errors, 'VALIDATION_ERROR');
        return;
    }
    const form = parsed.data;
    const vendor = await prisma_1.prisma.vendor.findUnique({ where: { id: vendorId } });
    if (!vendor) {
        (0, response_1.sendError)(res, 'Vendor not found', 'NOT_FOUND', 404);
        return;
    }
    if (form.email && form.email !== vendor.email) {
        const exists = await prisma_1.prisma.vendor.findUnique({ where: { email: form.email } });
        if (exists && exists.id !== vendorId) {
            (0, response_1.sendError)(res, 'Vendor with this email already exists', 'DUPLICATE_EMAIL');
            return;
        }
    }
    const nextActive = form.isActive !== undefined ? form.isActive : vendor.isActive;
    const assignments = [];
    if (form.name !== undefined)
        assignments.push(client_1.Prisma.sql `"name" = ${form.name}`);
    if (form.email !== undefined)
        assignments.push(client_1.Prisma.sql `"email" = ${form.email}`);
    if (form.phone !== undefined)
        assignments.push(client_1.Prisma.sql `"phone" = ${form.phone || null}`);
    if (form.contactPerson !== undefined)
        assignments.push(client_1.Prisma.sql `"contactPerson" = ${form.contactPerson || null}`);
    if (form.category !== undefined)
        assignments.push(client_1.Prisma.sql `"category" = ${form.category || null}`);
    if (form.location !== undefined)
        assignments.push(client_1.Prisma.sql `"location" = ${form.location || null}`);
    if (form.website !== undefined)
        assignments.push(client_1.Prisma.sql `"website" = ${form.website || null}`);
    if (form.isActive !== undefined) {
        assignments.push(client_1.Prisma.sql `"isActive" = ${form.isActive}`);
        assignments.push(client_1.Prisma.sql `"status" = ${form.isActive ? 'ACTIVE' : 'INACTIVE'}`);
    }
    const [updatedRow] = await prisma_1.prisma.$queryRaw(client_1.Prisma.sql `
      UPDATE "Vendor"
      SET ${client_1.Prisma.join(assignments, ', ')}
      WHERE "id" = ${vendorId}
      RETURNING *
    `);
    const performance = await prisma_1.prisma.vendorPerformance.findUnique({ where: { vendorId } });
    const updated = { ...updatedRow, performance };
    await (0, audit_middleware_1.createAuditEntry)(req.user.id, `VENDOR_UPDATED: #${vendorId} (${String(updated.email || vendor.email)}) active=${nextActive}`, 'VENDOR');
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
        }, { maxWait: 15000, timeout: 30000 });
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
    const parsed = (0, validators_1.validate)(validators_1.createVendorSchema, req.body);
    if (!parsed.ok) {
        (0, response_1.sendError)(res, parsed.errors, 'VALIDATION_ERROR');
        return;
    }
    const form = parsed.data;
    const exists = await prisma_1.prisma.vendor.findUnique({ where: { email: form.email } });
    if (exists) {
        (0, response_1.sendError)(res, 'Vendor with this email already exists', 'DUPLICATE_EMAIL');
        return;
    }
    const invitationToken = (0, uuid_1.v4)();
    const [vendor] = await prisma_1.prisma.$queryRaw(client_1.Prisma.sql `
      INSERT INTO "Vendor" (
        "name",
        "email",
        "phone",
        "contactPerson",
        "category",
        "location",
        "website",
        "createdBy",
        "invitationToken",
        "status"
      )
      VALUES (
        ${form.name},
        ${form.email},
        ${form.phone || null},
        ${form.contactPerson || null},
        ${form.category || null},
        ${form.location || null},
        ${form.website || null},
        ${req.user.id},
        ${invitationToken},
        ${VENDOR_STATUS.INVITED}
      )
      RETURNING *
    `);
    (0, response_1.sendSuccess)(res, sanitizeVendorRecord({ ...vendor, performance: null }), 'Vendor created', 201);
}
// ─── List All Vendors ────────────────────────────────────────────────────────
async function listVendors(req, res) {
    const { page, limit, skip } = (0, response_1.parsePagination)(req.query);
    const { status, search } = req.query;
    const filters = [];
    if (status)
        filters.push(client_1.Prisma.sql `v."status" = ${status}`);
    if (search) {
        const q = `%${search}%`;
        filters.push(client_1.Prisma.sql `(v."name" ILIKE ${q} OR v."email" ILIKE ${q})`);
    }
    const whereSql = filters.length ? client_1.Prisma.sql `WHERE ${client_1.Prisma.join(filters, ' AND ')}` : client_1.Prisma.empty;
    const [vendors, totalRows] = await Promise.all([
        prisma_1.prisma.$queryRaw(client_1.Prisma.sql `
        SELECT
          v.*,
          CASE
            WHEN vp."id" IS NULL THEN NULL
            ELSE json_build_object(
              'id', vp."id",
              'vendorId', vp."vendorId",
              'avgQuality', vp."avgQuality",
              'avgDelivery', vp."avgDelivery",
              'avgPriceScore', vp."avgPriceScore",
              'overallScore', vp."overallScore"
            )
          END AS "performance",
          COALESCE((
            SELECT COUNT(*)::int
            FROM "Quotation" q
            WHERE q."vendorId" = v."id"
          ), 0) AS "totalOrders",
          v."password_hash" AS "passwordHash",
          v."password_setup_token" AS "passwordSetupToken",
          v."password_setup_token_expires_at" AS "passwordSetupTokenExpiresAt"
        FROM "Vendor" v
        LEFT JOIN "VendorPerformance" vp ON vp."vendorId" = v."id"
        ${whereSql}
        ORDER BY v."createdAt" DESC
        OFFSET ${skip}
        LIMIT ${limit}
      `),
        prisma_1.prisma.$queryRaw(client_1.Prisma.sql `
        SELECT COUNT(*)::int AS "count"
        FROM "Vendor" v
        ${whereSql}
      `),
    ]);
    const total = Number(totalRows[0]?.count || 0);
    const safeVendors = vendors.map(({ passwordHash, passwordSetupToken, passwordSetupTokenExpiresAt, ...rest }) => ({
        ...rest,
        hasPortalCredentials: !!passwordHash,
        passwordSetupPending: Boolean(rest.isActive) &&
            !passwordHash &&
            !!passwordSetupToken &&
            !!passwordSetupTokenExpiresAt &&
            new Date() < new Date(String(passwordSetupTokenExpiresAt)),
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
        const parsed = (0, validators_1.validate)(validators_1.bulkVendorRowSchema, row);
        if (!parsed.ok) {
            results.errors.push(`Row (${row.email}): ${parsed.errors}`);
            continue;
        }
        const form = parsed.data;
        const exists = await prisma_1.prisma.vendor.findUnique({ where: { email: form.email } });
        if (exists) {
            results.skipped++;
            continue;
        }
        try {
            await prisma_1.prisma.vendor.create({
                data: {
                    name: form.name,
                    email: form.email,
                    createdBy: req.user.id,
                    invitationToken: (0, uuid_1.v4)(),
                    status: VENDOR_STATUS.INVITED,
                },
            });
            results.created++;
        }
        catch {
            results.errors.push(`Failed to create vendor: ${form.email}`);
        }
    }
    await (0, audit_middleware_1.createAuditEntry)(req.user.id, `BULK_VENDOR_IMPORT: ${results.created} created`, 'VENDOR');
    (0, response_1.sendSuccess)(res, results, `Import complete: ${results.created} created, ${results.skipped} skipped`);
}
//# sourceMappingURL=vendor.controller.js.map