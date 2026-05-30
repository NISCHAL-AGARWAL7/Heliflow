import { Response } from 'express';
import { prisma } from '../utils/prisma';
import { AuthRequest } from '../types';
import { sendSuccess, sendError, generatePaymentNumber, parsePagination } from '../utils/response';
import { validate, createPaymentSchema, updatePaymentStatusSchema } from '../validators';
import { createAuditEntry } from '../middleware/audit.middleware';
import { initiateApproval } from '../services/approval-workflow.service';
import { logger } from '../utils/logger';

type PaymentRow = {
  id: number;
  paymentNumber: string;
  invoiceId: number | null;
  vendorId: number | null;
  vendorName: string;
  invoiceRef: string | null;
  amount: unknown;
  currency: string;
  method: string;
  status: string;
  scheduledAt: Date | null;
  paidAt: Date | null;
  createdById: number;
  comments: string | null;
  createdAt: Date;
  updatedAt: Date;
};

export async function createPayment(req: AuthRequest, res: Response): Promise<void> {
  const parsed = validate(createPaymentSchema, req.body);
  if (!parsed.ok) { sendError(res, parsed.errors, 'VALIDATION_ERROR'); return; }

  const data = parsed.data;

  const validData = parsed.data;
  let invoice = null;

  if (validData.invoiceId) {
    invoice = await prisma.invoice.findUnique({
      where: { id: validData.invoiceId },
      include: { vendor: true },
    });
    if (!invoice) { sendError(res, 'Invoice not found', 'NOT_FOUND', 404); return; }
  }

  const vendor = validData.vendorId
    ? await prisma.vendor.findUnique({ where: { id: validData.vendorId } })
    : null;

  if (validData.vendorId && !vendor) {
    sendError(res, 'Vendor not found', 'NOT_FOUND', 404);
    return;
  }

  const paymentRows = await prisma.$queryRaw<PaymentRow[]>`
    INSERT INTO "payments" (
      "payment_number", "invoice_id", "vendor_id", "vendor_name", "invoice_ref",
      "amount", "currency", "method", "status", "scheduled_at",
      "created_by_id", "comments", "updated_at"
    )
    VALUES (
      ${generatePaymentNumber()}, ${invoice?.id || null}, ${invoice?.vendorId || vendor?.id || null},
      ${invoice?.vendor.name || vendor?.name || validData.vendorName!}, ${invoice?.invoiceNumber || validData.invoiceRef || null},
      ${validData.amount}, ${validData.currency}, ${validData.method}, ${'PENDING_APPROVAL'},
      ${validData.scheduledAt ? new Date(validData.scheduledAt) : null},
      ${req.user!.id}, ${validData.comments || null}, ${new Date()}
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
  await initiateApproval('Payments', payment.id, req.user!.id, docValue);
  logger.info(`Payment approval initiated for ${payment.paymentNumber}, value: ${docValue}`);

  await createAuditEntry(req.user!.id, `PAYMENT_CREATED: ${payment.paymentNumber}`, 'PAYMENT');
  sendSuccess(res, payment, 'Payment created and submitted for approval', 201);
}

export async function listPayments(req: AuthRequest, res: Response): Promise<void> {
  const { page, limit, skip } = parsePagination(req.query as Record<string, unknown>);
  const status = (req.query.status as string) || '';
  const search = (req.query.search as string) || '';

  const [payments, total] = await Promise.all([
    prisma.$queryRawUnsafe<PaymentRow[]>(
      `SELECT
        "id", "payment_number" AS "paymentNumber", "invoice_id" AS "invoiceId",
        "vendor_id" AS "vendorId", "vendor_name" AS "vendorName", "invoice_ref" AS "invoiceRef",
        "amount", "currency", "method", "status", "scheduled_at" AS "scheduledAt",
        "paid_at" AS "paidAt", "created_by_id" AS "createdById", "comments",
        "created_at" AS "createdAt", "updated_at" AS "updatedAt"
       FROM "payments"
       WHERE ($1::text = '' OR "status" = $1)
         AND ($2::text = '' OR "payment_number" ILIKE '%' || $2 || '%' OR "vendor_name" ILIKE '%' || $2 || '%' OR "invoice_ref" ILIKE '%' || $2 || '%')
       ORDER BY "created_at" DESC
       OFFSET $3 LIMIT $4`,
      status && status !== 'ALL' ? status : '',
      search,
      skip,
      limit,
    ),
    prisma.$queryRawUnsafe<Array<{ count: bigint }>>(
      `SELECT COUNT(*)::bigint AS "count"
       FROM "payments"
       WHERE ($1::text = '' OR "status" = $1)
         AND ($2::text = '' OR "payment_number" ILIKE '%' || $2 || '%' OR "vendor_name" ILIKE '%' || $2 || '%' OR "invoice_ref" ILIKE '%' || $2 || '%')`,
      status && status !== 'ALL' ? status : '',
      search,
    ),
  ]);

  sendSuccess(res, { payments, total: Number(total[0]?.count || 0), page, limit });
}

export async function getPayment(req: AuthRequest, res: Response): Promise<void> {
  const paymentId = parseInt(req.params.id);
  const rows = await prisma.$queryRaw<PaymentRow[]>`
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

  if (!payment) { sendError(res, 'Payment not found', 'NOT_FOUND', 404); return; }
  sendSuccess(res, payment);
}

export async function updatePaymentStatus(req: AuthRequest, res: Response): Promise<void> {
  const paymentId = parseInt(req.params.id);
  const parsed = validate(updatePaymentStatusSchema, req.body);
  if (!parsed.ok) { sendError(res, parsed.errors, 'VALIDATION_ERROR'); return; }

  const data = parsed.data;

  const paymentRows = await prisma.$queryRaw<PaymentRow[]>`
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
  if (!payment) { sendError(res, 'Payment not found', 'NOT_FOUND', 404); return; }

  const updatedRows = await prisma.$queryRaw<PaymentRow[]>`
    UPDATE "payments"
    SET
      "status" = ${data!.status},
      "comments" = ${data!.comments || payment.comments},
      "paid_at" = ${data!.status === 'COMPLETED' ? new Date() : payment.paidAt},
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

  await createAuditEntry(req.user!.id, `PAYMENT_STATUS_UPDATED: ${updated.paymentNumber} -> ${updated.status}`, 'PAYMENT');
  sendSuccess(res, updated, 'Payment status updated');
}
