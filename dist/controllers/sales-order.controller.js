"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.createSalesOrder = createSalesOrder;
exports.listSalesOrders = listSalesOrders;
exports.getSalesOrder = getSalesOrder;
exports.updateSalesOrderStatus = updateSalesOrderStatus;
const prisma_1 = require("../utils/prisma");
const response_1 = require("../utils/response");
const validators_1 = require("../validators");
const audit_middleware_1 = require("../middleware/audit.middleware");
const approval_workflow_service_1 = require("../services/approval-workflow.service");
const logger_1 = require("../utils/logger");
async function createSalesOrder(req, res) {
    const parsed = (0, validators_1.validate)(validators_1.createSalesOrderSchema, req.body);
    if (!parsed.ok) {
        (0, response_1.sendError)(res, parsed.errors, 'VALIDATION_ERROR');
        return;
    }
    const data = parsed.data;
    const validData = parsed.data;
    const salesOrderRows = await prisma_1.prisma.$queryRaw `
    INSERT INTO "sales_orders" (
      "so_number", "customer_name", "customer_email", "amount", "currency",
      "status", "order_date", "expected_ship_date", "created_by_id", "comments", "updated_at"
    )
    VALUES (
      ${validData.soNumber || (0, response_1.generateSONumber)()}, ${validData.customerName}, ${validData.customerEmail || null},
      ${validData.amount}, ${validData.currency}, ${'PENDING_APPROVAL'},
      ${validData.orderDate ? new Date(validData.orderDate) : new Date()},
      ${validData.expectedShipDate ? new Date(validData.expectedShipDate) : null},
      ${req.user.id}, ${validData.comments || null}, ${new Date()}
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
    await (0, approval_workflow_service_1.initiateApproval)('SalesOrders', salesOrder.id, req.user.id, docValue);
    logger_1.logger.info(`Sales order approval initiated for ${salesOrder.soNumber}, value: ${docValue}`);
    await (0, audit_middleware_1.createAuditEntry)(req.user.id, `SALES_ORDER_CREATED: ${salesOrder.soNumber}`, 'SALES_ORDER');
    (0, response_1.sendSuccess)(res, salesOrder, 'Sales order created and submitted for approval', 201);
}
async function listSalesOrders(req, res) {
    const { page, limit, skip } = (0, response_1.parsePagination)(req.query);
    const status = req.query.status || '';
    const search = req.query.search || '';
    const [salesOrders, total] = await Promise.all([
        prisma_1.prisma.$queryRawUnsafe(`SELECT
        "id", "so_number" AS "soNumber", "customer_name" AS "customerName",
        "customer_email" AS "customerEmail", "amount", "currency", "status",
        "order_date" AS "orderDate", "expected_ship_date" AS "expectedShipDate",
        "created_by_id" AS "createdById", "comments", "created_at" AS "createdAt",
        "updated_at" AS "updatedAt"
       FROM "sales_orders"
       WHERE ($1::text = '' OR "status" = $1)
         AND ($2::text = '' OR "so_number" ILIKE '%' || $2 || '%' OR "customer_name" ILIKE '%' || $2 || '%' OR "customer_email" ILIKE '%' || $2 || '%')
       ORDER BY "order_date" DESC
       OFFSET $3 LIMIT $4`, status && status !== 'ALL' ? status : '', search, skip, limit),
        prisma_1.prisma.$queryRawUnsafe(`SELECT COUNT(*)::bigint AS "count"
       FROM "sales_orders"
       WHERE ($1::text = '' OR "status" = $1)
         AND ($2::text = '' OR "so_number" ILIKE '%' || $2 || '%' OR "customer_name" ILIKE '%' || $2 || '%' OR "customer_email" ILIKE '%' || $2 || '%')`, status && status !== 'ALL' ? status : '', search),
    ]);
    (0, response_1.sendSuccess)(res, { salesOrders, total: Number(total[0]?.count || 0), page, limit });
}
async function getSalesOrder(req, res) {
    const salesOrderId = parseInt(req.params.id);
    const rows = await prisma_1.prisma.$queryRaw `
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
    if (!salesOrder) {
        (0, response_1.sendError)(res, 'Sales order not found', 'NOT_FOUND', 404);
        return;
    }
    (0, response_1.sendSuccess)(res, salesOrder);
}
async function updateSalesOrderStatus(req, res) {
    const salesOrderId = parseInt(req.params.id);
    const parsed = (0, validators_1.validate)(validators_1.updateSalesOrderStatusSchema, req.body);
    if (!parsed.ok) {
        (0, response_1.sendError)(res, parsed.errors, 'VALIDATION_ERROR');
        return;
    }
    const data = parsed.data;
    const salesOrderRows = await prisma_1.prisma.$queryRaw `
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
    if (!salesOrder) {
        (0, response_1.sendError)(res, 'Sales order not found', 'NOT_FOUND', 404);
        return;
    }
    const updatedRows = await prisma_1.prisma.$queryRaw `
    UPDATE "sales_orders"
    SET
      "status" = ${data.status},
      "comments" = ${data.comments || salesOrder.comments},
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
    await (0, audit_middleware_1.createAuditEntry)(req.user.id, `SALES_ORDER_STATUS_UPDATED: ${updated.soNumber} -> ${updated.status}`, 'SALES_ORDER');
    (0, response_1.sendSuccess)(res, updated, 'Sales order status updated');
}
//# sourceMappingURL=sales-order.controller.js.map