import { Request, Response } from 'express';
import path from 'path';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import { Prisma } from '@prisma/client';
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
import { uploadBufferToCloudinary } from '../services/cloudinary.service';

const VENDOR_PORTAL = process.env.VENDOR_PORTAL_URL || 'http://localhost:5174';
const BACKEND_PUBLIC_URL =
  process.env.BACKEND_PUBLIC_URL || `http://localhost:${process.env.PORT || 3000}`;
const INVITE_EXPIRY_DAYS = 7;
const VENDOR_STATUS = {
  INVITED: 'INVITED',
  INVITATION_ACCEPTED: 'INVITATION_ACCEPTED',
  DOCUMENTS_SUBMITTED: 'DOCUMENTS_SUBMITTED',
  PENDING_APPROVAL: 'PENDING_APPROVAL',
  APPROVED: 'APPROVED',
  ACTIVE: 'ACTIVE',
  REJECTED: 'REJECTED',
} as const;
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

type VendorDocumentRow = {
  id: number;
  vendorId: number;
  documentType: string;
  originalName: string;
  fileName: string;
  publicUrl: string;
  mimeType: string;
  fileSize: number;
  status: string;
  uploadedAt: Date;
  verifiedById: number | null;
  verifiedAt: Date | null;
  rejectionReason: string | null;
};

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
  if (vendor.status === VENDOR_STATUS.REJECTED) return 'declined';
  if (vendor.status === VENDOR_STATUS.ACTIVE || vendor.status === VENDOR_STATUS.APPROVED) return 'approved';
  if (
    vendor.hasAcceptedInvitation &&
    [VENDOR_STATUS.PENDING_APPROVAL, VENDOR_STATUS.DOCUMENTS_SUBMITTED].includes(vendor.status as any)
  ) return 'in_queue';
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

const VENDOR_DOCUMENT_SELECT = Prisma.sql`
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

async function listVendorDocuments(vendorId: number): Promise<VendorDocumentRow[]> {
  return prisma.$queryRaw<VendorDocumentRow[]>`
    SELECT ${VENDOR_DOCUMENT_SELECT}
    FROM "vendor_documents"
    WHERE "vendor_id" = ${vendorId}
    ORDER BY "created_at" DESC
  `;
}

async function listVendorDocumentsByVendorIds(vendorIds: number[]): Promise<Map<number, VendorDocumentRow[]>> {
  const grouped = new Map<number, VendorDocumentRow[]>();
  if (vendorIds.length === 0) return grouped;

  const rows = await prisma.$queryRaw<VendorDocumentRow[]>`
    SELECT ${VENDOR_DOCUMENT_SELECT}
    FROM "vendor_documents"
    WHERE "vendor_id" IN (${Prisma.join(vendorIds)})
    ORDER BY "vendor_id", "created_at" DESC
  `;

  for (const row of rows) {
    const existing = grouped.get(row.vendorId);
    if (existing) {
      existing.push(row);
    } else {
      grouped.set(row.vendorId, [row]);
    }
  }
  return grouped;
}

function summarizeDocuments(docs: VendorDocumentRow[]) {
  const uploaded = new Set(docs.map((d) => d.documentType));
  return {
    required: REQUIRED_ONBOARDING_DOCUMENTS.length,
    uploaded: uploaded.size,
    pending: docs.filter((d) => d.status === 'PENDING').length,
    verified: docs.filter((d) => d.status === 'VERIFIED').length,
    rejected: docs.filter((d) => d.status === 'REJECTED').length,
  };
}

function fieldValue(value: unknown, maxLength: number): string | null {
  const text = String(value || '').trim();
  return text ? text.slice(0, maxLength) : null;
}

function onboardingUploadPage(params: {
  brand: string;
  token: string;
  vendorName: string;
  message?: string;
  error?: string;
}): string {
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
export async function vendorLogin(req: Request, res: Response): Promise<void> {
  const parsed = validate(loginSchema, req.body);
  if (!parsed.ok) { sendError(res, parsed.errors, 'VALIDATION_ERROR'); return; }
  const form = parsed.data;

  const loginEmail = form.username.trim().toLowerCase();
  const vendor = await prisma.vendor.findUnique({ where: { email: loginEmail } });

  if (!vendor || !vendor.isActive || !vendor.passwordHash) {
    sendError(res, 'Invalid credentials or account not activated', 'INVALID_CREDENTIALS', 401);
    return;
  }

  const valid = await bcrypt.compare(form.password, vendor.passwordHash);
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
    const payload = jwt.verify(token, process.env.VENDOR_JWT_SECRET!) as unknown as {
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

  await prisma.vendor.update({
    where: { id: vendor.id },
    data: {
      hasAcceptedInvitation: true,
      invitationAcceptedAt: new Date(),
      status: VENDOR_STATUS.INVITATION_ACCEPTED,
    },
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
  res.status(200).send(onboardingUploadPage({
    brand,
    token,
    vendorName: vendor.name,
    message: 'Invitation accepted. Please upload compliance documents for review.',
  }));
}

// ─── Public onboarding document upload via invitation token ─────────────────
export async function uploadOnboardingDocuments(req: Request, res: Response): Promise<void> {
  const token = (req.query.token as string)?.trim();
  if (!token) { sendError(res, 'Invalid invitation link', 'INVALID_TOKEN', 400); return; }

  const vendor = await prisma.vendor.findUnique({ where: { invitationToken: token } });
  if (!vendor) { sendError(res, 'Invalid or expired invitation', 'INVALID_TOKEN', 404); return; }

  const files = ((req as Request & { files?: Express.Multer.File[] }).files || [])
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
  await prisma.$executeRaw`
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
    if (!ALLOWED_DOCUMENT_MIME_TYPES.has(file.mimetype)) continue;

    const ext = path.extname(file.originalname).toLowerCase() || '.bin';
    const publicId = `${Date.now()}-${uuidv4()}`;
    const fileName = `${publicId}${ext}`;
    let uploadResult;
    try {
      uploadResult = await uploadBufferToCloudinary({
        buffer: file.buffer,
        mimeType: file.mimetype,
        folder: `heliflow/vendor-documents/${vendor.id}`,
        publicId,
      });
    } catch (err) {
      res.setHeader('Content-Type', 'text/html; charset=utf-8');
      res.status(502).send(onboardingUploadPage({
        brand: process.env.COMPANY_NAME || 'Heliflow',
        token,
        vendorName: vendor.name,
        error: err instanceof Error ? err.message : 'Cloudinary upload failed. Please try again later.',
      }));
      return;
    }

    await prisma.$executeRaw`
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

  await prisma.vendor.update({
    where: { id: vendor.id },
    data: {
      hasAcceptedInvitation: true,
      invitationAcceptedAt: vendor.invitationAcceptedAt || new Date(),
      status: VENDOR_STATUS.PENDING_APPROVAL,
    },
  });
  await createAuditEntry(null, `VENDOR_ONBOARDING_DOCUMENTS_UPLOADED: ${vendor.email} (${saved})`, 'VENDOR');

  res.setHeader('Content-Type', 'text/html; charset=utf-8');
  res.status(200).send(onboardingUploadPage({
    brand: process.env.COMPANY_NAME || 'Heliflow',
    token,
    vendorName: vendor.name,
    message: `${saved} document${saved === 1 ? '' : 's'} submitted for procurement review.`,
  }));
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
export async function getApprovalQueue(req: AuthRequest, res: Response): Promise<void> {
  const { page, limit, skip } = parsePagination(req.query as Record<string, unknown>);

  const [vendors, total] = await Promise.all([
    prisma.vendor.findMany({
      where: { status: VENDOR_STATUS.PENDING_APPROVAL, hasAcceptedInvitation: true },
      skip,
      take: limit,
      orderBy: { createdAt: 'asc' },
      include: { creator: { select: { fullName: true, email: true } } },
    }),
    prisma.vendor.count({ where: { status: VENDOR_STATUS.PENDING_APPROVAL, hasAcceptedInvitation: true } }),
  ]);

  const documentsByVendor = await listVendorDocumentsByVendorIds(vendors.map((v) => v.id));
  const enriched = vendors.map((vendor) => {
    const documents = documentsByVendor.get(vendor.id) ?? [];
    return { ...vendor, documents, documentSummary: summarizeDocuments(documents) };
  });

  sendSuccess(res, { vendors: enriched, total, page, limit });
}

export async function listPendingVendorDocuments(req: AuthRequest, res: Response): Promise<void> {
  const rows = await prisma.$queryRaw<Array<VendorDocumentRow & { vendorName: string; vendorEmail: string; vendorStatus: string }>>`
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

  sendSuccess(res, { documents: rows, total: rows.length });
}

export async function listVendorOnboardingDocuments(req: AuthRequest, res: Response): Promise<void> {
  const vendorId = parseInt(req.params.vendorId);
  const vendor = await prisma.vendor.findUnique({ where: { id: vendorId } });
  if (!vendor) { sendError(res, 'Vendor not found', 'NOT_FOUND', 404); return; }

  const documents = await listVendorDocuments(vendorId);
  sendSuccess(res, {
    vendor: { id: vendor.id, name: vendor.name, email: vendor.email },
    documents,
    summary: summarizeDocuments(documents),
    requiredDocuments: REQUIRED_ONBOARDING_DOCUMENTS,
  });
}

export async function verifyVendorDocument(req: AuthRequest, res: Response): Promise<void> {
  const documentId = parseInt(req.params.documentId);
  const rows = await prisma.$queryRaw<VendorDocumentRow[]>`
    UPDATE "vendor_documents"
    SET "status" = 'VERIFIED', "verified_by_id" = ${req.user!.id}, "verified_at" = ${new Date()},
        "rejection_reason" = NULL, "updated_at" = ${new Date()}
    WHERE "id" = ${documentId}
    RETURNING
      "id", "vendor_id" AS "vendorId", "document_type" AS "documentType",
      "original_name" AS "originalName", "file_name" AS "fileName", "public_url" AS "publicUrl",
      "mime_type" AS "mimeType", "file_size" AS "fileSize", "status",
      "uploaded_at" AS "uploadedAt", "verified_by_id" AS "verifiedById",
      "verified_at" AS "verifiedAt", "rejection_reason" AS "rejectionReason"
  `;
  if (!rows[0]) { sendError(res, 'Document not found', 'NOT_FOUND', 404); return; }
  await createAuditEntry(req.user!.id, `VENDOR_DOCUMENT_VERIFIED: #${documentId}`, 'VENDOR');
  sendSuccess(res, rows[0], 'Document verified');
}

export async function rejectVendorDocument(req: AuthRequest, res: Response): Promise<void> {
  const documentId = parseInt(req.params.documentId);
  const reason = String(req.body.reason || '').trim();
  if (reason.length < 5) {
    sendError(res, 'Rejection reason must be at least 5 characters', 'VALIDATION_ERROR');
    return;
  }

  const rows = await prisma.$queryRaw<VendorDocumentRow[]>`
    UPDATE "vendor_documents"
    SET "status" = 'REJECTED', "rejection_reason" = ${reason}, "verified_by_id" = ${req.user!.id},
        "verified_at" = ${new Date()}, "updated_at" = ${new Date()}
    WHERE "id" = ${documentId}
    RETURNING
      "id", "vendor_id" AS "vendorId", "document_type" AS "documentType",
      "original_name" AS "originalName", "file_name" AS "fileName", "public_url" AS "publicUrl",
      "mime_type" AS "mimeType", "file_size" AS "fileSize", "status",
      "uploaded_at" AS "uploadedAt", "verified_by_id" AS "verifiedById",
      "verified_at" AS "verifiedAt", "rejection_reason" AS "rejectionReason"
  `;
  if (!rows[0]) { sendError(res, 'Document not found', 'NOT_FOUND', 404); return; }
  await createAuditEntry(req.user!.id, `VENDOR_DOCUMENT_REJECTED: #${documentId}`, 'VENDOR');
  sendSuccess(res, rows[0], 'Document rejected');
}

// ─── Approve Vendor ─────────────────────────────────────────────────────────
export async function approveVendor(req: AuthRequest, res: Response): Promise<void> {
  const vendorId = parseInt(req.params.vendorId);
  const vendor = await prisma.vendor.findUnique({ where: { id: vendorId } });

  if (!vendor) { sendError(res, 'Vendor not found', 'NOT_FOUND', 404); return; }
  if (vendor.status === VENDOR_STATUS.ACTIVE || vendor.status === VENDOR_STATUS.APPROVED) {
    sendSuccess(res, vendor, 'Vendor is already active'); return;
  }

  const updated = await prisma.vendor.update({
    where: { id: vendorId },
    data: {
      status: VENDOR_STATUS.APPROVED,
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
  const parsed = validate(vendorPasswordSetupSchema, req.body);
  if (!parsed.ok) { sendError(res, parsed.errors, 'VALIDATION_ERROR'); return; }
  const form = parsed.data;

  const vendor = await prisma.vendor.findUnique({ where: { passwordSetupToken: form.token } });
  if (!vendor || !isPasswordSetupTokenValid(vendor)) {
    sendError(res, 'This setup link is invalid or has expired', 'INVALID_TOKEN', 400);
    return;
  }
  if (!vendor.isActive) {
    sendError(res, 'Vendor account is not active', 'NOT_ACTIVE');
    return;
  }

  const passwordHash = await bcrypt.hash(form.password, 12);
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
  const parsed = validate(vendorChangePasswordSchema, req.body);
  if (!parsed.ok) { sendError(res, parsed.errors, 'VALIDATION_ERROR'); return; }
  const form = parsed.data;

  const vendor = await prisma.vendor.findUnique({ where: { id: req.vendor!.id } });
  if (!vendor || !vendor.passwordHash) {
    sendError(res, 'No password on file. Use the setup link from your approval email.', 'NO_PASSWORD');
    return;
  }

  const valid = await bcrypt.compare(form.currentPassword, vendor.passwordHash);
  if (!valid) {
    sendError(res, 'Current password is incorrect', 'INVALID_CREDENTIALS', 401);
    return;
  }

  const passwordHash = await bcrypt.hash(form.newPassword, 12);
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
  const parsed = validate(rejectVendorSchema, req.body);
  if (!parsed.ok) { sendError(res, parsed.errors, 'VALIDATION_ERROR'); return; }
  const form = parsed.data;

  const vendorId = parseInt(req.params.vendorId);
  const vendor = await prisma.vendor.findUnique({ where: { id: vendorId } });
  if (!vendor) { sendError(res, 'Vendor not found', 'NOT_FOUND', 404); return; }

  await prisma.vendor.update({
    where: { id: vendorId },
    data: { status: VENDOR_STATUS.REJECTED, isActive: false },
  });

  await sendVendorRejection({ vendorEmail: vendor.email, vendorName: vendor.name, reason: form.reason });
  await createAuditEntry(req.user!.id, `VENDOR_REJECTED: ${vendor.email}`, 'VENDOR');
  await emitWebhook(WEBHOOK_EVENTS.VENDOR_REJECTED, { vendorId, reason: form.reason });

  sendSuccess(res, null, 'Vendor rejected');
}

// ─── Onboarding invitations (New Onboarding page) ───────────────────────────
export async function listOnboardingInvitations(req: AuthRequest, res: Response): Promise<void> {
  const vendors = await prisma.vendor.findMany({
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

  sendSuccess(res, {
    invitations: vendors.map(mapVendorToInvitation),
    total: vendors.length,
  });
}

export async function sendOnboardingInvitation(req: AuthRequest, res: Response): Promise<void> {
  const parsed = validate(onboardingInvitationSchema, req.body);
  if (!parsed.ok) { sendError(res, parsed.errors, 'VALIDATION_ERROR'); return; }
  const form = parsed.data;

  const email = form.contactEmail.toLowerCase().trim();
  const existing = await prisma.vendor.findUnique({ where: { email } });
  if (existing) {
    sendError(res, 'A vendor with this email already exists', 'DUPLICATE_EMAIL');
    return;
  }

  const invitationToken = uuidv4();
  const vendor = await prisma.vendor.create({
    data: {
      name: form.companyName.trim(),
      email,
      createdBy: req.user!.id,
      invitationToken,
      status: VENDOR_STATUS.INVITED,
      hasAcceptedInvitation: false,
    },
  });

  const inviteCode = formatInviteCode(invitationToken);
  const acceptLink = `${BACKEND_PUBLIC_URL}/api/vendors/accept-invitation?token=${invitationToken}`;
  const declineLink = `${BACKEND_PUBLIC_URL}/api/vendors/decline-invitation?token=${invitationToken}`;

  const emailResult = await sendVendorOnboardingInvitation({
    vendorEmail: email,
    vendorName: vendor.name,
    contactPerson: form.contactPerson,
    inviteCode,
    acceptLink,
    declineLink,
    notes: form.notes,
    items: form.items,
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
  if (vendor.isActive || vendor.status === VENDOR_STATUS.ACTIVE || vendor.status === VENDOR_STATUS.APPROVED) {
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
    data: {
      hasAcceptedInvitation: true,
      invitationAcceptedAt: new Date(),
      status: VENDOR_STATUS.INVITATION_ACCEPTED,
    },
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

  const parsed = validate(updateVendorSchema, req.body);
  if (!parsed.ok) {
    sendError(res, parsed.errors, 'VALIDATION_ERROR');
    return;
  }
  const form = parsed.data;

  const vendor = await prisma.vendor.findUnique({ where: { id: vendorId } });
  if (!vendor) {
    sendError(res, 'Vendor not found', 'NOT_FOUND', 404);
    return;
  }

  if (form.email && form.email !== vendor.email) {
    const exists = await prisma.vendor.findUnique({ where: { email: form.email } });
    if (exists && exists.id !== vendorId) {
      sendError(res, 'Vendor with this email already exists', 'DUPLICATE_EMAIL');
      return;
    }
  }

  const nextActive = form.isActive !== undefined ? form.isActive : vendor.isActive;
  const assignments: Prisma.Sql[] = [];
  if (form.name !== undefined) assignments.push(Prisma.sql`"name" = ${form.name}`);
  if (form.email !== undefined) assignments.push(Prisma.sql`"email" = ${form.email}`);
  if (form.phone !== undefined) assignments.push(Prisma.sql`"phone" = ${form.phone || null}`);
  if (form.contactPerson !== undefined) assignments.push(Prisma.sql`"contactPerson" = ${form.contactPerson || null}`);
  if (form.category !== undefined) assignments.push(Prisma.sql`"category" = ${form.category || null}`);
  if (form.location !== undefined) assignments.push(Prisma.sql`"location" = ${form.location || null}`);
  if (form.website !== undefined) assignments.push(Prisma.sql`"website" = ${form.website || null}`);
  if (form.isActive !== undefined) {
    assignments.push(Prisma.sql`"isActive" = ${form.isActive}`);
    assignments.push(Prisma.sql`"status" = ${form.isActive ? 'ACTIVE' : 'INACTIVE'}`);
  }

  const [updatedRow] = await prisma.$queryRaw<Array<Record<string, unknown>>>(
    Prisma.sql`
      UPDATE "Vendor"
      SET ${Prisma.join(assignments, ', ')}
      WHERE "id" = ${vendorId}
      RETURNING *
    `
  );
  const performance = await prisma.vendorPerformance.findUnique({ where: { vendorId } });
  const updated: Record<string, unknown> = { ...updatedRow, performance };

  await createAuditEntry(
    req.user!.id,
    `VENDOR_UPDATED: #${vendorId} (${String(updated.email || vendor.email)}) active=${nextActive}`,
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
  const parsed = validate(createVendorSchema, req.body);
  if (!parsed.ok) { sendError(res, parsed.errors, 'VALIDATION_ERROR'); return; }
  const form = parsed.data;

  const exists = await prisma.vendor.findUnique({ where: { email: form.email } });
  if (exists) { sendError(res, 'Vendor with this email already exists', 'DUPLICATE_EMAIL'); return; }

  const invitationToken = uuidv4();
  const [vendor] = await prisma.$queryRaw<Array<Record<string, unknown>>>(
    Prisma.sql`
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
        ${req.user!.id},
        ${invitationToken},
        ${VENDOR_STATUS.INVITED}
      )
      RETURNING *
    `
  );

  sendSuccess(res, sanitizeVendorRecord({ ...vendor, performance: null }), 'Vendor created', 201);
}

// ─── List All Vendors ────────────────────────────────────────────────────────
export async function listVendors(req: AuthRequest, res: Response): Promise<void> {
  const { page, limit, skip } = parsePagination(req.query as Record<string, unknown>);
  const { status, search } = req.query as { status?: string; search?: string };

  const filters: Prisma.Sql[] = [];
  if (status) filters.push(Prisma.sql`v."status" = ${status}`);
  if (search) {
    const q = `%${search}%`;
    filters.push(Prisma.sql`(v."name" ILIKE ${q} OR v."email" ILIKE ${q})`);
  }
  const whereSql = filters.length ? Prisma.sql`WHERE ${Prisma.join(filters, ' AND ')}` : Prisma.empty;

  const [vendors, totalRows] = await Promise.all([
    prisma.$queryRaw<Array<Record<string, unknown>>>(
      Prisma.sql`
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
      `
    ),
    prisma.$queryRaw<Array<{ count: number }>>(
      Prisma.sql`
        SELECT COUNT(*)::int AS "count"
        FROM "Vendor" v
        ${whereSql}
      `
    ),
  ]);

  const total = Number(totalRows[0]?.count || 0);
  const safeVendors = vendors.map(({ passwordHash, passwordSetupToken, passwordSetupTokenExpiresAt, ...rest }) => ({
    ...rest,
    hasPortalCredentials: !!passwordHash,
    passwordSetupPending:
      Boolean(rest.isActive) &&
      !passwordHash &&
      !!passwordSetupToken &&
      !!passwordSetupTokenExpiresAt &&
      new Date() < new Date(String(passwordSetupTokenExpiresAt)),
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
    const parsed = validate(bulkVendorRowSchema, row);
    if (!parsed.ok) {
      results.errors.push(`Row (${row.email}): ${parsed.errors}`);
      continue;
    }
    const form = parsed.data;

    const exists = await prisma.vendor.findUnique({ where: { email: form.email } });
    if (exists) {
      results.skipped++;
      continue;
    }

    try {
      await prisma.vendor.create({
        data: {
          name: form.name,
          email: form.email,
          createdBy: req.user!.id,
          invitationToken: uuidv4(),
          status: VENDOR_STATUS.INVITED,
        },
      });
      results.created++;
    } catch {
      results.errors.push(`Failed to create vendor: ${form.email}`);
    }
  }

  await createAuditEntry(req.user!.id, `BULK_VENDOR_IMPORT: ${results.created} created`, 'VENDOR');
  sendSuccess(res, results, `Import complete: ${results.created} created, ${results.skipped} skipped`);
}
