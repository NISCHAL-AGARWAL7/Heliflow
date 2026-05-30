"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.createRFQ = createRFQ;
exports.listRFQs = listRFQs;
exports.getRFQ = getRFQ;
exports.updateRFQ = updateRFQ;
exports.deleteRFQ = deleteRFQ;
exports.sendRFQ = sendRFQ;
exports.addVendors = addVendors;
exports.removeVendor = removeVendor;
exports.selectQuotation = selectQuotation;
exports.approveRFQ = approveRFQ;
exports.listQuotations = listQuotations;
exports.compareQuotations = compareQuotations;
const prisma_1 = require("../utils/prisma");
const response_1 = require("../utils/response");
const validators_1 = require("../validators");
const audit_middleware_1 = require("../middleware/audit.middleware");
const webhook_service_1 = require("../services/webhook.service");
const email_service_1 = require("../services/email.service");
const auth_middleware_1 = require("../middleware/auth.middleware");
const notification_service_1 = require("../services/notification.service");
const BACKEND_PUBLIC_URL = process.env.BACKEND_PUBLIC_URL || `http://localhost:${process.env.PORT || 3000}`;
const VENDOR_PORTAL = process.env.VENDOR_PORTAL_URL || 'http://localhost:5174';
// ─── Create RFQ ─────────────────────────────────────────────────────────────
async function createRFQ(req, res) {
    const parsed = (0, validators_1.validate)(validators_1.createRFQSchema, req.body);
    if (!parsed.ok) {
        (0, response_1.sendError)(res, parsed.errors, 'VALIDATION_ERROR');
        return;
    }
    const data = parsed.data;
    const rfqNumber = (0, response_1.generateRFQNumber)();
    const rfq = await prisma_1.prisma.rFQ.create({
        data: {
            rfqNumber,
            title: data.title,
            description: data.description,
            priority: data.priority || 'Medium',
            department: data.department || null,
            closingDate: data.closingDate ? new Date(data.closingDate) : null,
            currency: data.currency || 'INR',
            createdBy: req.user.id,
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
    await (0, audit_middleware_1.createAuditEntry)(req.user.id, `RFQ_CREATED: ${rfqNumber}`, 'RFQ');
    await (0, webhook_service_1.emitWebhook)(webhook_service_1.WEBHOOK_EVENTS.RFQ_CREATED, rfq);
    (0, response_1.sendSuccess)(res, rfq, 'RFQ created successfully', 201);
}
// ─── List RFQs ──────────────────────────────────────────────────────────────
async function listRFQs(req, res) {
    const { page, limit, skip } = (0, response_1.parsePagination)(req.query);
    const { status, from, to, search } = req.query;
    const where = {};
    if (status)
        where.status = status;
    if (from || to) {
        where.createdAt = {};
        if (from)
            where.createdAt.gte = new Date(from);
        if (to)
            where.createdAt.lte = new Date(to);
    }
    if (search)
        where.OR = [
            { title: { contains: search, mode: 'insensitive' } },
            { rfqNumber: { contains: search, mode: 'insensitive' } },
        ];
    const [rfqs, total] = await Promise.all([
        prisma_1.prisma.rFQ.findMany({
            where,
            skip,
            take: limit,
            orderBy: { createdAt: 'desc' },
            include: {
                creator: { select: { id: true, fullName: true, email: true } },
                _count: { select: { items: true, vendors: true, quotations: true } },
            },
        }),
        prisma_1.prisma.rFQ.count({ where }),
    ]);
    (0, response_1.sendSuccess)(res, { rfqs, total, page, limit, pages: Math.ceil(total / limit) });
}
// ─── Get RFQ ────────────────────────────────────────────────────────────────
async function getRFQ(req, res) {
    const rfq = await prisma_1.prisma.rFQ.findUnique({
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
    if (!rfq) {
        (0, response_1.sendError)(res, 'RFQ not found', 'NOT_FOUND', 404);
        return;
    }
    (0, response_1.sendSuccess)(res, rfq);
}
// ─── Update RFQ ─────────────────────────────────────────────────────────────
async function updateRFQ(req, res) {
    const parsed = (0, validators_1.validate)(validators_1.updateRFQSchema, req.body);
    if (!parsed.ok) {
        (0, response_1.sendError)(res, parsed.errors, 'VALIDATION_ERROR');
        return;
    }
    const data = parsed.data;
    const rfq = await prisma_1.prisma.rFQ.findUnique({ where: { id: parseInt(req.params.id) } });
    if (!rfq) {
        (0, response_1.sendError)(res, 'RFQ not found', 'NOT_FOUND', 404);
        return;
    }
    if (rfq.status !== 'DRAFT') {
        (0, response_1.sendError)(res, 'Only DRAFT RFQs can be edited', 'INVALID_STATUS');
        return;
    }
    const updated = await prisma_1.prisma.rFQ.update({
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
    await (0, audit_middleware_1.createAuditEntry)(req.user.id, `RFQ_UPDATED: ${rfq.rfqNumber}`, 'RFQ');
    (0, response_1.sendSuccess)(res, updated, 'RFQ updated');
}
// ─── Delete RFQ ─────────────────────────────────────────────────────────────
async function deleteRFQ(req, res) {
    const rfqId = parseInt(req.params.id);
    const rfq = await prisma_1.prisma.rFQ.findUnique({
        where: { id: rfqId },
        include: {
            purchaseOrders: { select: { id: true, poNumber: true } },
            quotations: { select: { id: true } },
        },
    });
    if (!rfq) {
        (0, response_1.sendError)(res, 'RFQ not found', 'NOT_FOUND', 404);
        return;
    }
    if (rfq.purchaseOrders.length > 0) {
        (0, response_1.sendError)(res, 'RFQ cannot be deleted because a purchase order has already been created', 'RFQ_HAS_PURCHASE_ORDER', 409);
        return;
    }
    const quotationIds = rfq.quotations.map((q) => q.id);
    const rfqApprovalModules = ['RFQ', 'RFQs', 'RFQ Approval'];
    const quotationApprovalModules = ['Quotations', 'Quotation', 'QUOTATION', 'Quotation Approval'];
    await prisma_1.prisma.$transaction(async (tx) => {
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
    }, { maxWait: 10000, timeout: 30000 });
    await (0, audit_middleware_1.createAuditEntry)(req.user.id, `RFQ_DELETED: ${rfq.rfqNumber}`, 'RFQ');
    (0, response_1.sendSuccess)(res, null, 'RFQ deleted successfully');
}
// ─── Send RFQ to Vendors ────────────────────────────────────────────────────
async function sendRFQ(req, res) {
    const rfq = await prisma_1.prisma.rFQ.findUnique({
        where: { id: parseInt(req.params.id) },
        include: { items: true, vendors: { include: { vendor: true } } },
    });
    if (!rfq) {
        (0, response_1.sendError)(res, 'RFQ not found', 'NOT_FOUND', 404);
        return;
    }
    if (rfq.status !== 'DRAFT') {
        (0, response_1.sendError)(res, 'RFQ is already sent', 'INVALID_STATUS');
        return;
    }
    if (!rfq.vendors.length) {
        (0, response_1.sendError)(res, 'Add at least one vendor before sending', 'NO_VENDORS');
        return;
    }
    const emailFailures = [];
    const closingLabel = rfq.closingDate
        ? rfq.closingDate.toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' })
        : null;
    // Send emails to each vendor
    for (const rv of rfq.vendors) {
        const vendor = rv.vendor;
        if (vendor.isActive) {
            const magicToken = (0, auth_middleware_1.generateVendorToken)(vendor.id, rfq.id);
            const magicLink = `${VENDOR_PORTAL}/auth/magic?token=${encodeURIComponent(magicToken)}&rfq=${rfq.id}`;
            const result = await (0, email_service_1.sendExistingVendorRFQInvite)({
                vendorEmail: vendor.email,
                vendorName: vendor.name,
                rfqNumber: rfq.rfqNumber,
                rfqTitle: rfq.title,
                magicLink,
                closingDate: closingLabel,
                itemCount: rfq.items.length,
            });
            if (!result?.ok)
                emailFailures.push(`${vendor.email}: ${result?.error || 'email failed'}`);
        }
        else if (vendor.invitationToken) {
            const acceptLink = `${BACKEND_PUBLIC_URL}/api/vendors/accept-invitation?token=${vendor.invitationToken}&rfq=${rfq.id}`;
            const declineLink = `${BACKEND_PUBLIC_URL}/api/vendors/decline-invitation?token=${vendor.invitationToken}&rfq=${rfq.id}`;
            const result = await (0, email_service_1.sendNewVendorInvitation)({
                vendorEmail: vendor.email,
                vendorName: vendor.name,
                rfqNumber: rfq.rfqNumber,
                rfqTitle: rfq.title,
                acceptLink,
                declineLink,
            });
            if (!result?.ok)
                emailFailures.push(`${vendor.email}: ${result?.error || 'email failed'}`);
        }
        else {
            emailFailures.push(`${vendor.email}: vendor not ready — approve in onboarding queue so they can set a portal password`);
        }
    }
    // Create vendor portal notifications for each vendor
    for (const rv of rfq.vendors) {
        await (0, notification_service_1.notifyVendor)(rv.vendor.id, 'RFQ_INVITED', `New RFQ: ${rfq.rfqNumber}`, `You have been invited to submit a quotation for "${rfq.title}".`, { rfqId: rfq.id, rfqNumber: rfq.rfqNumber });
    }
    await prisma_1.prisma.rFQVendor.updateMany({
        where: { rfqId: rfq.id },
        data: { status: 'INVITED', invitationSentAt: new Date() },
    });
    const updated = await prisma_1.prisma.rFQ.update({
        where: { id: rfq.id },
        data: { status: 'SENT' },
    });
    await (0, audit_middleware_1.createAuditEntry)(req.user.id, `RFQ_SENT: ${rfq.rfqNumber}`, 'RFQ');
    await (0, webhook_service_1.emitWebhook)(webhook_service_1.WEBHOOK_EVENTS.RFQ_SENT, updated);
    const msg = emailFailures.length === 0
        ? `RFQ sent to ${rfq.vendors.length} vendor(s). Invitation emails dispatched.`
        : `RFQ sent to ${rfq.vendors.length} vendor(s), but some emails failed: ${emailFailures.join('; ')}`;
    (0, response_1.sendSuccess)(res, { ...updated, emailFailures }, msg);
}
// ─── Add Vendors to RFQ ──────────────────────────────────────────────────────
async function addVendors(req, res) {
    const parsed = (0, validators_1.validate)(validators_1.addVendorsSchema, req.body);
    if (!parsed.ok) {
        (0, response_1.sendError)(res, parsed.errors, 'VALIDATION_ERROR');
        return;
    }
    const data = parsed.data;
    const rfqId = parseInt(req.params.id);
    try {
        await prisma_1.prisma.rFQVendor.createMany({
            data: data.vendorIds.map((vid) => ({ rfqId, vendorId: vid })),
            skipDuplicates: true,
        });
        (0, response_1.sendSuccess)(res, null, 'Vendors added to RFQ');
    }
    catch {
        (0, response_1.sendError)(res, 'Failed to add vendors', 'DB_ERROR');
    }
}
// ─── Remove Vendor from RFQ ─────────────────────────────────────────────────
async function removeVendor(req, res) {
    await prisma_1.prisma.rFQVendor.deleteMany({
        where: { rfqId: parseInt(req.params.id), vendorId: parseInt(req.params.vendorId) },
    });
    (0, response_1.sendSuccess)(res, null, 'Vendor removed from RFQ');
}
// ─── Select Winning Quotation ────────────────────────────────────────────────
async function selectQuotation(req, res) {
    const parsed = (0, validators_1.validate)(validators_1.selectQuotationSchema, req.body);
    if (!parsed.ok) {
        (0, response_1.sendError)(res, parsed.errors, 'VALIDATION_ERROR');
        return;
    }
    const data = parsed.data;
    const rfqId = parseInt(req.params.rfqId);
    const quotation = await prisma_1.prisma.quotation.findFirst({
        where: { id: data.quotationId, rfqId },
    });
    if (!quotation) {
        (0, response_1.sendError)(res, 'Quotation not found for this RFQ', 'NOT_FOUND', 404);
        return;
    }
    const rfq = await prisma_1.prisma.rFQ.update({
        where: { id: rfqId },
        data: { selectedQuotationId: data.quotationId, status: 'UNDER_EVALUATION' },
    });
    await (0, audit_middleware_1.createAuditEntry)(req.user.id, `QUOTATION_SELECTED: Q#${data.quotationId}`, 'RFQ');
    await (0, webhook_service_1.emitWebhook)(webhook_service_1.WEBHOOK_EVENTS.QUOTATION_SELECTED, { rfq, quotationId: data.quotationId });
    (0, response_1.sendSuccess)(res, rfq, 'Quotation selected');
}
// ─── Approve RFQ ─────────────────────────────────────────────────────────────
async function approveRFQ(req, res) {
    const rfq = await prisma_1.prisma.rFQ.findUnique({ where: { id: parseInt(req.params.rfqId) } });
    if (!rfq) {
        (0, response_1.sendError)(res, 'RFQ not found', 'NOT_FOUND', 404);
        return;
    }
    if (rfq.status !== 'UNDER_EVALUATION') {
        (0, response_1.sendError)(res, 'RFQ must be in UNDER_EVALUATION status', 'INVALID_STATUS');
        return;
    }
    const updated = await prisma_1.prisma.rFQ.update({
        where: { id: rfq.id },
        data: { approvedById: req.user.id, approvedAt: new Date() },
    });
    await (0, audit_middleware_1.createAuditEntry)(req.user.id, `RFQ_APPROVED: ${rfq.rfqNumber}`, 'RFQ');
    await (0, webhook_service_1.emitWebhook)(webhook_service_1.WEBHOOK_EVENTS.RFQ_APPROVED, updated);
    (0, response_1.sendSuccess)(res, updated, 'RFQ approved');
}
// ─── List Quotations for RFQ ─────────────────────────────────────────────────
async function listQuotations(req, res) {
    const quotations = await prisma_1.prisma.quotation.findMany({
        where: { rfqId: parseInt(req.params.rfqId) },
        include: {
            vendor: { select: { id: true, name: true, email: true, performance: true } },
            items: true,
        },
        orderBy: { totalPrice: 'asc' },
    });
    (0, response_1.sendSuccess)(res, quotations);
}
// ─── Compare Quotations ────────────────────────────────────────────────────
async function compareQuotations(req, res) {
    const rfqId = parseInt(req.params.rfqId);
    const rfq = await prisma_1.prisma.rFQ.findUnique({
        where: { id: rfqId },
        include: { items: true },
    });
    if (!rfq) {
        (0, response_1.sendError)(res, 'RFQ not found', 'NOT_FOUND', 404);
        return;
    }
    const quotations = await prisma_1.prisma.quotation.findMany({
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
    (0, response_1.sendSuccess)(res, comparison);
}
//# sourceMappingURL=rfq.controller.js.map