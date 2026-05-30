import { Response } from 'express';
import { prisma } from '../utils/prisma';
import { AuthRequest } from '../types';
import { sendSuccess, sendError, generateSONumber, parsePagination } from '../utils/response';
import { validate, createSalesOrderSchema, updateSalesOrderStatusSchema } from '../validators';
import { createAuditEntry } from '../middleware/audit.middleware';
import { initiateApproval } from '../services/approval-workflow.service';
import { logger } from '../utils/logger';

type SalesOrderRow = {
  id: number;
  soNumber: string;
  customerName: string;
  customerEmail: string | null;
  amount: unknown;
  currency: string;
  status: string;
  orderDate: Date;
  expectedShipDate: Date | null;
  createdById: number;
  comments: string | null;
  createdAt: Date;
  updatedAt: Date;
};

export async function createSalesOrder(req: AuthRequest, res: Response): Promise<void> {
  const parsed = validate(createSalesOrderSchema, req.body);
  if (!parsed.ok) { sendError(res, parsed.errors, 'VALIDATION_ERROR'); return; }

  const data = parsed.data;

  const validData = parsed.data;
  const salesOrderRows = await prisma.$queryRaw<SalesOrderRow[]>`
    INSERT INTO "sales_orders" (
      "so_number", "customer_name", "customer_email", "amount", "currency",
      "status", "order_date", "expected_ship_date", "created_by_id", "comments", "updated_at"
    )
    VALUES (
      ${validData.soNumber || generateSONumber()}, ${validData.customerName}, ${validData.customerEmail || null},
      ${validData.amount}, ${validData.currency}, ${'PENDING_APPROVAL'},
      ${validData.orderDate ? new Date(validData.orderDate) : new Date()},
      ${validData.expectedShipDate ? new Date(validData.expectedShipDate) : null},
      ${req.user!.id}, ${validData.comments || null}, ${new Date()}
    )
    RETURNING
      "id", "so_number" AS "soNumber", "customer_name" AS "customerName",
      "customer_email" AS "customerEmail", "amount", "currency", "status",
      "order_date" AS "orderDate", "expected_ship_date" AS "expectedShipDate",
      "created_by_id" AS "createdById", "comments", "created_at" AS "createdAt",
      "updated_at" AS "updatedAt"
  `;
  const salesOrder = salesOrderRows[0];

  const docValue = Number(salesOrder.amount);
  await initiateApproval('SalesOrders', salesOrder.id, req.user!.id, docValue);
  logger.info(`Sales order approval initiated for ${salesOrder.soNumber}, value: ${docValue}`);

  await createAuditEntry(req.user!.id, `SALES_ORDER_CREATED: ${salesOrder.soNumber}`, 'SALES_ORDER');
  sendSuccess(res, salesOrder, 'Sales order created and submitted for approval', 201);
}

export async function listSalesOrders(req: AuthRequest, res: Response): Promise<void> {
  const { page, limit, skip } = parsePagination(req.query as Record<string, unknown>);
  const status = (req.query.status as string) || '';
  const search = (req.query.search as string) || '';

  const [salesOrders, total] = await Promise.all([
    prisma.$queryRawUnsafe<SalesOrderRow[]>(
      `SELECT
        "id", "so_number" AS "soNumber", "customer_name" AS "customerName",
        "customer_email" AS "customerEmail", "amount", "currency", "status",
        "order_date" AS "orderDate", "expected_ship_date" AS "expectedShipDate",
        "created_by_id" AS "createdById", "comments", "created_at" AS "createdAt",
        "updated_at" AS "updatedAt"
       FROM "sales_orders"
       WHERE ($1::text = '' OR "status" = $1)
         AND ($2::text = '' OR "so_number" ILIKE '%' || $2 || '%' OR "customer_name" ILIKE '%' || $2 || '%' OR "customer_email" ILIKE '%' || $2 || '%')
       ORDER BY "order_date" DESC
       OFFSET $3 LIMIT $4`,
      status && status !== 'ALL' ? status : '',
      search,
      skip,
      limit,
    ),
    prisma.$queryRawUnsafe<Array<{ count: bigint }>>(
      `SELECT COUNT(*)::bigint AS "count"
       FROM "sales_orders"
       WHERE ($1::text = '' OR "status" = $1)
         AND ($2::text = '' OR "so_number" ILIKE '%' || $2 || '%' OR "customer_name" ILIKE '%' || $2 || '%' OR "customer_email" ILIKE '%' || $2 || '%')`,
      status && status !== 'ALL' ? status : '',
      search,
    ),
  ]);

  sendSuccess(res, { salesOrders, total: Number(total[0]?.count || 0), page, limit });
}

export async function getSalesOrder(req: AuthRequest, res: Response): Promise<void> {
  const salesOrderId = parseInt(req.params.id);
  const rows = await prisma.$queryRaw<SalesOrderRow[]>`
    SELECT
      "id", "so_number" AS "soNumber", "customer_name" AS "customerName",
      "customer_email" AS "customerEmail", "amount", "currency", "status",
      "order_date" AS "orderDate", "expected_ship_date" AS "expectedShipDate",
      "created_by_id" AS "createdById", "comments", "created_at" AS "createdAt",
      "updated_at" AS "updatedAt"
    FROM "sales_orders"
    WHERE "id" = ${salesOrderId}
  `;
  const salesOrder = rows[0];

  if (!salesOrder) { sendError(res, 'Sales order not found', 'NOT_FOUND', 404); return; }
  sendSuccess(res, salesOrder);
}

export async function updateSalesOrderStatus(req: AuthRequest, res: Response): Promise<void> {
  const salesOrderId = parseInt(req.params.id);
  const parsed = validate(updateSalesOrderStatusSchema, req.body);
  if (!parsed.ok) { sendError(res, parsed.errors, 'VALIDATION_ERROR'); return; }

  const data = parsed.data;

  const salesOrderRows = await prisma.$queryRaw<SalesOrderRow[]>`
    SELECT
      "id", "so_number" AS "soNumber", "customer_name" AS "customerName",
      "customer_email" AS "customerEmail", "amount", "currency", "status",
      "order_date" AS "orderDate", "expected_ship_date" AS "expectedShipDate",
      "created_by_id" AS "createdById", "comments", "created_at" AS "createdAt",
      "updated_at" AS "updatedAt"
    FROM "sales_orders"
    WHERE "id" = ${salesOrderId}
  `;
  const salesOrder = salesOrderRows[0];
  if (!salesOrder) { sendError(res, 'Sales order not found', 'NOT_FOUND', 404); return; }

  const updatedRows = await prisma.$queryRaw<SalesOrderRow[]>`
    UPDATE "sales_orders"
    SET
      "status" = ${data!.status},
      "comments" = ${data!.comments || salesOrder.comments},
      "updated_at" = ${new Date()}
    WHERE "id" = ${salesOrderId}
    RETURNING
      "id", "so_number" AS "soNumber", "customer_name" AS "customerName",
      "customer_email" AS "customerEmail", "amount", "currency", "status",
      "order_date" AS "orderDate", "expected_ship_date" AS "expectedShipDate",
      "created_by_id" AS "createdById", "comments", "created_at" AS "createdAt",
      "updated_at" AS "updatedAt"
  `;
  const updated = updatedRows[0];

  await createAuditEntry(req.user!.id, `SALES_ORDER_STATUS_UPDATED: ${updated.soNumber} -> ${updated.status}`, 'SALES_ORDER');
  sendSuccess(res, updated, 'Sales order status updated');
}
