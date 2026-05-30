"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.createPayment = createPayment;
exports.listPayments = listPayments;
exports.getPayment = getPayment;
exports.updatePaymentStatus = updatePaymentStatus;
const prisma_1 = require("../utils/prisma");
const response_1 = require("../utils/response");
const validators_1 = require("../validators");
const audit_middleware_1 = require("../middleware/audit.middleware");
const approval_workflow_service_1 = require("../services/approval-workflow.service");
const logger_1 = require("../utils/logger");
async function createPayment(req, res) {
    const parsed = (0, validators_1.validate)(validators_1.createPaymentSchema, req.body);
    if (!parsed.ok) {
        (0, response_1.sendError)(res, parsed.errors, 'VALIDATION_ERROR');
        return;
    }
    const data = parsed.data;
    const validData = parsed.data;
    let invoice = null;
    if (validData.invoiceId) {
        invoice = await prisma_1.prisma.invoice.findUnique({
            where: { id: validData.invoiceId },
            include: { vendor: true },
        });
        if (!invoice) {
            (0, response_1.sendError)(res, 'Invoice not found', 'NOT_FOUND', 404);
            return;
        }
    }
    const vendor = validData.vendorId
        ? await prisma_1.prisma.vendor.findUnique({ where: { id: validData.vendorId } })
        : null;
    if (validData.vendorId && !vendor) {
        (0, response_1.sendError)(res, 'Vendor not found', 'NOT_FOUND', 404);
        return;
    }
    const paymentRows = await prisma_1.prisma.$queryRaw `
    INSERT INTO "payments" (
      "payment_number", "invoice_id", "vendor_id", "vendor_name", "invoice_ref",
      "amount", "currency", "method", "status", "scheduled_at",
      "created_by_id", "comments", "updated_at"
    )
    VALUES (
      ${(0, response_1.generatePaymentNumber)()}, ${invoice?.id || null}, ${invoice?.vendorId || vendor?.id || null},
      ${invoice?.vendor.name || vendor?.name || validData.vendorName}, ${invoice?.invoiceNumber || validData.invoiceRef || null},
      ${validData.amount}, ${validData.currency}, ${validData.method}, ${'PENDING_APPROVAL'},
      ${validData.scheduledAt ? new Date(validData.scheduledAt) : null},
      ${req.user.id}, ${validData.comments || null}, ${new Date()}
    )
    RETURNING
      "id",
      "payment_number" AS "paymentNumber",
      "invoice_id" AS "invoiceId",
      "vendor_id" AS "vendorId",
      "vendor_name" AS "vendorName",
      "invoice_ref" AS "invoiceRef",
      "amount",
      "currency",
      "method",
      "status",
      "scheduled_at" AS "scheduledAt",
      "paid_at" AS "paidAt",
      "created_by_id" AS "createdById",
      "comments",
      "created_at" AS "createdAt",
      "updated_at" AS "updatedAt"
  `;
    const payment = paymentRows[0];
    const docValue = Number(payment.amount);
    await (0, approval_workflow_service_1.initiateApproval)('Payments', payment.id, req.user.id, docValue);
    logger_1.logger.info(`Payment approval initiated for ${payment.paymentNumber}, value: ${docValue}`);
    await (0, audit_middleware_1.createAuditEntry)(req.user.id, `PAYMENT_CREATED: ${payment.paymentNumber}`, 'PAYMENT');
    (0, response_1.sendSuccess)(res, payment, 'Payment created and submitted for approval', 201);
}
async function listPayments(req, res) {
    const { page, limit, skip } = (0, response_1.parsePagination)(req.query);
    const status = req.query.status || '';
    const search = req.query.search || '';
    const [payments, total] = await Promise.all([
        prisma_1.prisma.$queryRawUnsafe(`SELECT
        "id", "payment_number" AS "paymentNumber", "invoice_id" AS "invoiceId",
        "vendor_id" AS "vendorId", "vendor_name" AS "vendorName", "invoice_ref" AS "invoiceRef",
        "amount", "currency", "method", "status", "scheduled_at" AS "scheduledAt",
        "paid_at" AS "paidAt", "created_by_id" AS "createdById", "comments",
        "created_at" AS "createdAt", "updated_at" AS "updatedAt"
       FROM "payments"
       WHERE ($1::text = '' OR "status" = $1)
         AND ($2::text = '' OR "payment_number" ILIKE '%' || $2 || '%' OR "vendor_name" ILIKE '%' || $2 || '%' OR "invoice_ref" ILIKE '%' || $2 || '%')
       ORDER BY "created_at" DESC
       OFFSET $3 LIMIT $4`, status && status !== 'ALL' ? status : '', search, skip, limit),
        prisma_1.prisma.$queryRawUnsafe(`SELECT COUNT(*)::bigint AS "count"
       FROM "payments"
       WHERE ($1::text = '' OR "status" = $1)
         AND ($2::text = '' OR "payment_number" ILIKE '%' || $2 || '%' OR "vendor_name" ILIKE '%' || $2 || '%' OR "invoice_ref" ILIKE '%' || $2 || '%')`, status && status !== 'ALL' ? status : '', search),
    ]);
    (0, response_1.sendSuccess)(res, { payments, total: Number(total[0]?.count || 0), page, limit });
}
async function getPayment(req, res) {
    const paymentId = parseInt(req.params.id);
    const rows = await prisma_1.prisma.$queryRaw `
    SELECT
      "id", "payment_number" AS "paymentNumber", "invoice_id" AS "invoiceId",
      "vendor_id" AS "vendorId", "vendor_name" AS "vendorName", "invoice_ref" AS "invoiceRef",
      "amount", "currency", "method", "status", "scheduled_at" AS "scheduledAt",
      "paid_at" AS "paidAt", "created_by_id" AS "createdById", "comments",
      "created_at" AS "createdAt", "updated_at" AS "updatedAt"
    FROM "payments"
    WHERE "id" = ${paymentId}
  `;
    const payment = rows[0];
    if (!payment) {
        (0, response_1.sendError)(res, 'Payment not found', 'NOT_FOUND', 404);
        return;
    }
    (0, response_1.sendSuccess)(res, payment);
}
async function updatePaymentStatus(req, res) {
    const paymentId = parseInt(req.params.id);
    const parsed = (0, validators_1.validate)(validators_1.updatePaymentStatusSchema, req.body);
    if (!parsed.ok) {
        (0, response_1.sendError)(res, parsed.errors, 'VALIDATION_ERROR');
        return;
    }
    const data = parsed.data;
    const paymentRows = await prisma_1.prisma.$queryRaw `
    SELECT
      "id", "payment_number" AS "paymentNumber", "invoice_id" AS "invoiceId",
      "vendor_id" AS "vendorId", "vendor_name" AS "vendorName", "invoice_ref" AS "invoiceRef",
      "amount", "currency", "method", "status", "scheduled_at" AS "scheduledAt",
      "paid_at" AS "paidAt", "created_by_id" AS "createdById", "comments",
      "created_at" AS "createdAt", "updated_at" AS "updatedAt"
    FROM "payments"
    WHERE "id" = ${paymentId}
  `;
    const payment = paymentRows[0];
    if (!payment) {
        (0, response_1.sendError)(res, 'Payment not found', 'NOT_FOUND', 404);
        return;
    }
    const updatedRows = await prisma_1.prisma.$queryRaw `
    UPDATE "payments"
    SET
      "status" = ${data.status},
      "comments" = ${data.comments || payment.comments},
      "paid_at" = ${data.status === 'COMPLETED' ? new Date() : payment.paidAt},
      "updated_at" = ${new Date()}
    WHERE "id" = ${paymentId}
    RETURNING
      "id", "payment_number" AS "paymentNumber", "invoice_id" AS "invoiceId",
      "vendor_id" AS "vendorId", "vendor_name" AS "vendorName", "invoice_ref" AS "invoiceRef",
      "amount", "currency", "method", "status", "scheduled_at" AS "scheduledAt",
      "paid_at" AS "paidAt", "created_by_id" AS "createdById", "comments",
      "created_at" AS "createdAt", "updated_at" AS "updatedAt"
  `;
    const updated = updatedRows[0];
    await (0, audit_middleware_1.createAuditEntry)(req.user.id, `PAYMENT_STATUS_UPDATED: ${updated.paymentNumber} -> ${updated.status}`, 'PAYMENT');
    (0, response_1.sendSuccess)(res, updated, 'Payment status updated');
}
//# sourceMappingURL=payment.controller.js.map