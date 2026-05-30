"use strict";
var __createBinding = (this && this.__createBinding) || (Object.create ? (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    var desc = Object.getOwnPropertyDescriptor(m, k);
    if (!desc || ("get" in desc ? !m.__esModule : desc.writable || desc.configurable)) {
      desc = { enumerable: true, get: function() { return m[k]; } };
    }
    Object.defineProperty(o, k2, desc);
}) : (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    o[k2] = m[k];
}));
var __setModuleDefault = (this && this.__setModuleDefault) || (Object.create ? (function(o, v) {
    Object.defineProperty(o, "default", { enumerable: true, value: v });
}) : function(o, v) {
    o["default"] = v;
});
var __importStar = (this && this.__importStar) || (function () {
    var ownKeys = function(o) {
        ownKeys = Object.getOwnPropertyNames || function (o) {
            var ar = [];
            for (var k in o) if (Object.prototype.hasOwnProperty.call(o, k)) ar[ar.length] = k;
            return ar;
        };
        return ownKeys(o);
    };
    return function (mod) {
        if (mod && mod.__esModule) return mod;
        var result = {};
        if (mod != null) for (var k = ownKeys(mod), i = 0; i < k.length; i++) if (k[i] !== "default") __createBinding(result, mod, k[i]);
        __setModuleDefault(result, mod);
        return result;
    };
})();
Object.defineProperty(exports, "__esModule", { value: true });
exports.vendorListRFQs = vendorListRFQs;
exports.vendorListQuotations = vendorListQuotations;
exports.vendorGetRFQ = vendorGetRFQ;
exports.submitQuotation = submitQuotation;
exports.updateQuotation = updateQuotation;
exports.vendorGetERPData = vendorGetERPData;
exports.vendorGetNotifications = vendorGetNotifications;
exports.vendorMarkNotificationRead = vendorMarkNotificationRead;
exports.vendorMarkAllNotificationsRead = vendorMarkAllNotificationsRead;
exports.vendorDeleteAllNotifications = vendorDeleteAllNotifications;
exports.vendorGetProfile = vendorGetProfile;
exports.vendorUpdateBanking = vendorUpdateBanking;
exports.vendorUploadDocument = vendorUploadDocument;
const prisma_1 = require("../utils/prisma");
const response_1 = require("../utils/response");
const validators_1 = require("../validators");
const audit_middleware_1 = require("../middleware/audit.middleware");
const sse_service_1 = require("../services/sse.service");
const webhook_service_1 = require("../services/webhook.service");
const erp_1 = require("../erp");
const approval_workflow_service_1 = require("../services/approval-workflow.service");
const notification_service_1 = require("../services/notification.service");
// ─── List RFQs for Vendor ─────────────────────────────────────────────────
async function vendorListRFQs(req, res) {
    const vendorId = req.vendor.id;
    const { page, limit, skip } = (0, response_1.parsePagination)(req.query);
    const inviteWhere = {
        vendorId,
        status: { not: 'DECLINED' },
        rfq: { status: { in: ['SENT', 'QUOTATIONS_RECEIVED', 'CLOSED', 'CANCELLED'] } },
    };
    const [invites, total] = await Promise.all([
        prisma_1.prisma.rFQVendor.findMany({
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
        prisma_1.prisma.rFQVendor.count({ where: inviteWhere }),
    ]);
    const rfqIds = invites.map((inv) => inv.rfqId);
    const submittedQuotations = rfqIds.length > 0
        ? await prisma_1.prisma.quotation.findMany({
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
    (0, response_1.sendSuccess)(res, { rfqs, total, page, limit });
}
// ─── List vendor's submitted quotations (history) ─────────────────────────
async function vendorListQuotations(req, res) {
    const vendorId = req.vendor.id;
    const quotations = await prisma_1.prisma.quotation.findMany({
        where: { vendorId },
        orderBy: { submittedAt: 'desc' },
        include: {
            rfq: { select: { id: true, rfqNumber: true, title: true, status: true, closingDate: true } },
            items: true,
        },
    });
    const rfqIds = [...new Set(quotations.map((q) => q.rfqId))];
    const rfqItems = rfqIds.length > 0
        ? await prisma_1.prisma.rFQItem.findMany({ where: { rfqId: { in: rfqIds } } })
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
    (0, response_1.sendSuccess)(res, { quotations: result, total: result.length });
}
// ─── Get RFQ Details (Vendor View) ────────────────────────────────────────
async function vendorGetRFQ(req, res) {
    const vendorId = req.vendor.id;
    const rfqId = parseInt(req.params.rfqId);
    const invite = await prisma_1.prisma.rFQVendor.findUnique({
        where: { rfqId_vendorId: { rfqId, vendorId } },
    });
    if (!invite || invite.status === 'DECLINED') {
        (0, response_1.sendError)(res, 'Access denied to this RFQ', 'FORBIDDEN', 403);
        return;
    }
    const rfq = await prisma_1.prisma.rFQ.findUnique({
        where: { id: rfqId },
        include: { items: true },
    });
    if (!rfq) {
        (0, response_1.sendError)(res, 'RFQ not found', 'NOT_FOUND', 404);
        return;
    }
    // Include vendor's own quotation if exists
    const myQuotation = await prisma_1.prisma.quotation.findFirst({
        where: { rfqId, vendorId },
        include: { items: true },
    });
    (0, response_1.sendSuccess)(res, { rfq, myQuotation, inviteStatus: invite.status });
}
// ─── Submit Quotation ─────────────────────────────────────────────────────
async function submitQuotation(req, res) {
    const parsed = (0, validators_1.validate)(validators_1.submitQuotationSchema, req.body);
    if (!parsed.ok) {
        (0, response_1.sendError)(res, parsed.errors, 'VALIDATION_ERROR');
        return;
    }
    const data = parsed.data;
    const vendorId = req.vendor.id;
    const rfqId = parseInt(req.params.rfqId);
    const invite = await prisma_1.prisma.rFQVendor.findUnique({
        where: { rfqId_vendorId: { rfqId, vendorId } },
    });
    if (!invite) {
        (0, response_1.sendError)(res, 'Not invited to this RFQ', 'FORBIDDEN', 403);
        return;
    }
    const rfq = await prisma_1.prisma.rFQ.findUnique({ where: { id: rfqId } });
    if (!rfq || !['SENT', 'QUOTATIONS_RECEIVED'].includes(rfq.status)) {
        (0, response_1.sendError)(res, 'RFQ is not accepting quotations', 'INVALID_STATUS');
        return;
    }
    // Check for existing quotation
    const existing = await prisma_1.prisma.quotation.findFirst({ where: { rfqId, vendorId } });
    if (existing) {
        (0, response_1.sendError)(res, 'Quotation already submitted. Use PUT to update.', 'DUPLICATE');
        return;
    }
    const quotation = await prisma_1.prisma.quotation.create({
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
    await prisma_1.prisma.rFQVendor.update({
        where: { rfqId_vendorId: { rfqId, vendorId } },
        data: { status: 'QUOTATION_SUBMITTED', quotationSubmittedAt: new Date() },
    });
    // Update RFQ status if not already
    if (rfq.status === 'SENT') {
        await prisma_1.prisma.rFQ.update({ where: { id: rfqId }, data: { status: 'QUOTATIONS_RECEIVED' } });
    }
    const vendorName = quotation.vendor.name;
    const priceLabel = Number(data.totalPrice).toLocaleString('en-IN');
    // Persisted notifications + SSE for procurement team
    const adminMsg = `${vendorName} submitted a quotation (₹${priceLabel}) for RFQ ${rfq.rfqNumber} — "${rfq.title}".`;
    await Promise.all([
        (0, notification_service_1.notifyRole)('purchase_clerk', `Quotation received: ${rfq.rfqNumber}`, adminMsg),
        (0, notification_service_1.notifyRole)('admin', `Quotation received: ${rfq.rfqNumber}`, adminMsg),
    ]);
    const clerks = await prisma_1.prisma.userRole.findMany({
        where: { role: { roleName: { in: ['purchase_clerk', 'admin'] } } },
    });
    clerks.forEach((ur) => {
        sse_service_1.sseService.sendToUser(ur.userId, sse_service_1.SSE_EVENTS.QUOTATION_RECEIVED, {
            rfqId,
            rfqNumber: rfq.rfqNumber,
            vendorName,
            quotationId: quotation.id,
        });
    });
    // Create vendor notification confirming submission
    await (0, notification_service_1.notifyVendor)(vendorId, 'QUOTATION_SUBMITTED', 'Quotation Submitted', `Your quotation for RFQ #${rfq.rfqNumber} has been submitted successfully and is now under review.`, { rfqId, quotationId: quotation.id });
    // Initiate approval workflow for this quotation
    await (0, approval_workflow_service_1.initiateApproval)('Quotations', quotation.id, null);
    await (0, audit_middleware_1.createAuditEntry)(null, `QUOTATION_SUBMITTED: RFQ#${rfqId} by Vendor#${vendorId}`, 'QUOTATION');
    await (0, webhook_service_1.emitWebhook)(webhook_service_1.WEBHOOK_EVENTS.QUOTATION_SUBMITTED, quotation);
    (0, response_1.sendSuccess)(res, quotation, 'Quotation submitted successfully', 201);
}
// ─── Update Quotation ─────────────────────────────────────────────────────
async function updateQuotation(req, res) {
    const parsed = (0, validators_1.validate)(validators_1.submitQuotationSchema, req.body);
    if (!parsed.ok) {
        (0, response_1.sendError)(res, parsed.errors, 'VALIDATION_ERROR');
        return;
    }
    const data = parsed.data;
    const vendorId = req.vendor.id;
    const rfqId = parseInt(req.params.rfqId);
    const existing = await prisma_1.prisma.quotation.findFirst({ where: { rfqId, vendorId } });
    if (!existing) {
        (0, response_1.sendError)(res, 'No quotation found to update', 'NOT_FOUND', 404);
        return;
    }
    const updated = await prisma_1.prisma.quotation.update({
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
    (0, response_1.sendSuccess)(res, updated, 'Quotation updated');
}
// ─── Get Vendor POs & Invoices from ERP ──────────────────────────────────
async function vendorGetERPData(req, res) {
    const vendorId = req.vendor.id;
    const vendor = await prisma_1.prisma.vendor.findUnique({ where: { id: vendorId } });
    if (!vendor) {
        (0, response_1.sendError)(res, 'Vendor not found', 'NOT_FOUND', 404);
        return;
    }
    const erp = (0, erp_1.getERPConnector)();
    const erpName = (0, erp_1.getActiveERPName)();
    if (!erp.isEnabled()) {
        (0, response_1.sendSuccess)(res, { erpEnabled: false, invoices: [], documents: [] });
        return;
    }
    const vendorCode = vendor.email.split('@')[0]; // Use email prefix as vendor code
    const [invoices, documents] = await Promise.all([
        erp.getInvoices(vendorCode),
        erp.getDocuments(vendorCode),
    ]);
    (0, response_1.sendSuccess)(res, { erpEnabled: true, erpName, invoices, documents });
}
// ─── Vendor Notifications ─────────────────────────────────────────────────
async function vendorGetNotifications(req, res) {
    const vendorId = req.vendor.id;
    const { page, limit, skip } = (0, response_1.parsePagination)(req.query);
    const [notifications, total, unreadCount] = await Promise.all([
        prisma_1.prisma.vendorNotification.findMany({
            where: { vendorId },
            skip,
            take: limit,
            orderBy: { createdAt: 'desc' },
        }),
        prisma_1.prisma.vendorNotification.count({ where: { vendorId } }),
        prisma_1.prisma.vendorNotification.count({ where: { vendorId, isRead: false } }),
    ]);
    (0, response_1.sendSuccess)(res, { notifications, total, unreadCount, page, limit });
}
async function vendorMarkNotificationRead(req, res) {
    const notificationId = parseInt(req.params.notificationId);
    const vendorId = req.vendor.id;
    const row = await prisma_1.prisma.vendorNotification.findFirst({
        where: { id: notificationId, vendorId },
    });
    if (!row) {
        (0, response_1.sendError)(res, 'Notification not found', 'NOT_FOUND', 404);
        return;
    }
    await (0, notification_service_1.markVendorNotificationRead)(notificationId);
    (0, response_1.sendSuccess)(res, null, 'Notification marked as read');
}
async function vendorMarkAllNotificationsRead(req, res) {
    const vendorId = req.vendor.id;
    await (0, notification_service_1.markAllVendorNotificationsRead)(vendorId);
    (0, response_1.sendSuccess)(res, null, 'All notifications marked as read');
}
async function vendorDeleteAllNotifications(req, res) {
    const vendorId = req.vendor.id;
    await (0, notification_service_1.deleteAllVendorNotifications)(vendorId);
    (0, response_1.sendSuccess)(res, null, 'All notifications deleted');
}
// ─── Vendor Profile (self) ────────────────────────────────────────────────
async function vendorGetProfile(req, res) {
    const vendorId = req.vendor.id;
    const vendor = await prisma_1.prisma.vendor.findUnique({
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
        (0, response_1.sendError)(res, 'Vendor not found', 'NOT_FOUND', 404);
        return;
    }
    // Compute performance from quotations + orders
    const [quotationStats, orderStats] = await Promise.all([
        prisma_1.prisma.quotation.groupBy({
            by: ['status'],
            where: { vendorId },
            _count: { id: true },
        }),
        prisma_1.prisma.purchaseOrder.groupBy({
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
            status: doc.status.toLowerCase(),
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
    (0, response_1.sendSuccess)(res, profile);
}
// ─── Update Banking Details ───────────────────────────────────────────────
async function vendorUpdateBanking(req, res) {
    const vendorId = req.vendor.id;
    const { bankName, bankBranch, bankAccountNumber, bankIfscCode } = req.body;
    await prisma_1.prisma.vendor.update({
        where: { id: vendorId },
        data: {
            bankName: bankName?.trim() || null,
            bankBranch: bankBranch?.trim() || null,
            bankAccountNumber: bankAccountNumber?.trim() || null,
            bankIfscCode: bankIfscCode?.trim() || null,
        },
    });
    const vendor = await prisma_1.prisma.vendor.findUnique({ where: { id: vendorId }, select: { name: true } });
    // Notify admin/clerks that vendor updated banking details
    await (0, notification_service_1.notifyProcurementTeam)('Vendor Banking Details Updated', `${vendor?.name || 'A vendor'} updated their banking information. Please review.`);
    // SSE push to admin dashboard
    sse_service_1.sseService.broadcast(sse_service_1.SSE_EVENTS.NOTIFICATION, {
        vendorId,
        vendorName: vendor?.name,
        field: 'banking',
    });
    (0, response_1.sendSuccess)(res, null, 'Banking details updated');
}
// ─── Upload Document (Authenticated Vendor) ───────────────────────────────
async function vendorUploadDocument(req, res) {
    const vendorId = req.vendor.id;
    const file = req.file;
    const documentType = req.body.documentType?.trim() || 'Other';
    if (!file || file.size === 0) {
        (0, response_1.sendError)(res, 'Please choose a file to upload', 'NO_FILE', 400);
        return;
    }
    // Check Cloudinary config
    if (!process.env.CLOUDINARY_CLOUD_NAME || !process.env.CLOUDINARY_API_KEY || !process.env.CLOUDINARY_API_SECRET) {
        (0, response_1.sendError)(res, 'Document storage is not configured. Contact admin.', 'STORAGE_NOT_CONFIGURED', 503);
        return;
    }
    const allowedTypes = new Set([
        'application/pdf',
        'image/jpeg', 'image/png', 'image/webp',
        'application/msword', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
        'application/vnd.ms-excel', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    ]);
    if (!allowedTypes.has(file.mimetype)) {
        (0, response_1.sendError)(res, 'File type not supported. Use PDF, JPG, PNG, DOCX, XLS, or XLSX.', 'INVALID_FILE', 400);
        return;
    }
    // Dynamic import to avoid circular deps
    const { uploadBufferToCloudinary } = await Promise.resolve().then(() => __importStar(require('../services/cloudinary.service')));
    const { v4: uuidv4 } = await Promise.resolve().then(() => __importStar(require('uuid')));
    const path = await Promise.resolve().then(() => __importStar(require('path')));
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
    }
    catch (err) {
        (0, response_1.sendError)(res, err instanceof Error ? err.message : 'Upload failed', 'UPLOAD_FAILED', 502);
        return;
    }
    const doc = await prisma_1.prisma.vendorDocument.create({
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
    const vendor = await prisma_1.prisma.vendor.findUnique({ where: { id: vendorId }, select: { name: true } });
    // Notify admin to review/verify the document
    await (0, notification_service_1.notifyProcurementTeam)('New Vendor Document Uploaded', `${vendor?.name || 'A vendor'} uploaded "${documentType}" — please verify in Onboarding Queue.`);
    sse_service_1.sseService.broadcast(sse_service_1.SSE_EVENTS.NOTIFICATION, {
        vendorId,
        vendorName: vendor?.name,
        field: 'document',
        documentType,
    });
    (0, response_1.sendSuccess)(res, {
        id: doc.id,
        name: doc.originalName,
        type: doc.documentType,
        status: 'pending',
        uploadedAt: doc.uploadedAt,
    }, 'Document uploaded — pending admin verification');
}
//# sourceMappingURL=vendor-portal.controller.js.map