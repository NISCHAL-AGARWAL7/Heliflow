"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.createPurchaseOrder = createPurchaseOrder;
exports.sendPurchaseOrder = sendPurchaseOrder;
exports.receiveGoods = receiveGoods;
exports.listPurchaseOrders = listPurchaseOrders;
exports.getPurchaseOrder = getPurchaseOrder;
exports.updatePOStatus = updatePOStatus;
exports.erpHealthCheck = erpHealthCheck;
const prisma_1 = require("../utils/prisma");
const response_1 = require("../utils/response");
const validators_1 = require("../validators");
const audit_middleware_1 = require("../middleware/audit.middleware");
const sse_service_1 = require("../services/sse.service");
const webhook_service_1 = require("../services/webhook.service");
const email_service_1 = require("../services/email.service");
const erp_1 = require("../erp");
const logger_1 = require("../utils/logger");
const approval_workflow_service_1 = require("../services/approval-workflow.service");
const VENDOR_PORTAL = process.env.VENDOR_PORTAL_URL || 'http://localhost:5174';
// ─── Create Purchase Order ──────────────────────────────────────────────────
async function createPurchaseOrder(req, res) {
    const parsed = (0, validators_1.validate)(validators_1.createPOSchema, req.body);
    if (!parsed.ok) {
        (0, response_1.sendError)(res, parsed.errors, 'VALIDATION_ERROR');
        return;
    }
    const data = parsed.data;
    const validData = parsed.data;
    const rfq = await prisma_1.prisma.rFQ.findUnique({
        where: { id: validData.rfqId },
        include: {
            selectedQuotation: { include: { vendor: true, items: true } },
            items: true,
        },
    });
    if (!rfq) {
        (0, response_1.sendError)(res, 'RFQ not found', 'NOT_FOUND', 404);
        return;
    }
    if (!rfq.selectedQuotationId || !rfq.selectedQuotation) {
        (0, response_1.sendError)(res, 'No quotation selected for this RFQ', 'NO_QUOTATION_SELECTED');
        return;
    }
    const quotation = rfq.selectedQuotation;
    const poNumber = (0, response_1.generatePONumber)();
    // Create PO in Heliflow DB
    const po = await prisma_1.prisma.purchaseOrder.create({
        data: {
            poNumber,
            rfqId: validData.rfqId,
            vendorId: quotation.vendorId,
            totalAmount: quotation.totalPrice,
            status: 'PENDING_APPROVAL',
            infoCopies: validData.ccVendorIds?.length
                ? { create: validData.ccVendorIds.map((vid) => ({ vendorId: vid })) }
                : undefined,
        },
        include: {
            vendor: true,
            rfq: { include: { items: true } },
            infoCopies: { include: { vendor: true } },
        },
    });
    // Update RFQ status
    await prisma_1.prisma.rFQ.update({ where: { id: validData.rfqId }, data: { status: 'PO_CREATED' } });
    // ── Sync to ERP ──────────────────────────────────────────────────────────
    const erp = (0, erp_1.getERPConnector)();
    let erpResult = null;
    if (erp.isEnabled()) {
        const erpPayload = {
            poNumber,
            vendorCode: po.vendor.email.split('@')[0],
            vendorName: po.vendor.name,
            vendorEmail: po.vendor.email,
            totalAmount: Number(po.totalAmount),
            paymentTerms: quotation.paymentTerms || undefined,
            lineItems: quotation.items.map((qi, idx) => {
                const rfqItem = rfq.items.find((ri) => ri.id === qi.rfqItemId);
                return {
                    lineNumber: idx + 1,
                    description: rfqItem?.itemName || `Item ${idx + 1}`,
                    quantity: rfqItem?.quantity || 1,
                    unit: rfqItem?.unit || undefined,
                    unitPrice: Number(qi.unitPrice),
                    totalPrice: Number(qi.totalPrice),
                };
            }),
        };
        erpResult = await erp.createPurchaseOrder(erpPayload);
        if (erpResult.success) {
            // Store the ERP reference on the PO
            await prisma_1.prisma.purchaseOrder.update({
                where: { id: po.id },
                data: {
                    erpPoId: erpResult.externalId || null,
                    erpName: (0, erp_1.getActiveERPName)(),
                },
            });
            logger_1.logger.info(`PO ${poNumber} synced to ${(0, erp_1.getActiveERPName)()}: ${erpResult.externalId}`);
            await (0, webhook_service_1.emitWebhook)(webhook_service_1.WEBHOOK_EVENTS.ERP_PO_SYNCED, { poNumber, erpId: erpResult.externalId, erp: (0, erp_1.getActiveERPName)() });
        }
        else {
            logger_1.logger.warn(`ERP sync failed for PO ${poNumber}: ${erpResult.error}`);
        }
    }
    // ── Initiate PO Approval Workflow ────────────────────────────────────────
    try {
        await (0, approval_workflow_service_1.initiateApproval)('PurchaseOrders', po.id, req.user.id);
        logger_1.logger.info(`PO approval workflow initiated for ${poNumber}`);
    }
    catch (err) {
        logger_1.logger.warn(`Could not initiate PO approval for ${poNumber}: ${String(err)}`);
        // If no approval levels configured, auto-approve
        await prisma_1.prisma.purchaseOrder.update({
            where: { id: po.id },
            data: { status: 'APPROVED' },
        });
        logger_1.logger.info(`No approval levels for PurchaseOrders — PO ${poNumber} auto-approved`);
    }
    await (0, audit_middleware_1.createAuditEntry)(req.user.id, `PO_CREATED: ${poNumber}`, 'PO');
    await (0, webhook_service_1.emitWebhook)(webhook_service_1.WEBHOOK_EVENTS.PO_CREATED, po);
    sse_service_1.sseService.sendToUser(req.user.id, sse_service_1.SSE_EVENTS.PO_CREATED, { poNumber, totalAmount: po.totalAmount });
    (0, response_1.sendSuccess)(res, { po, erpResult }, 'Purchase Order created and submitted for approval', 201);
}
// ─── Send PO to Vendor ──────────────────────────────────────────────────────
async function sendPurchaseOrder(req, res) {
    const poId = parseInt(req.params.poId);
    const po = await prisma_1.prisma.purchaseOrder.findUnique({
        where: { id: poId },
        include: {
            vendor: true,
            infoCopies: { include: { vendor: true } },
            rfq: true,
        },
    });
    if (!po) {
        (0, response_1.sendError)(res, 'PO not found', 'NOT_FOUND', 404);
        return;
    }
    if (po.status !== 'APPROVED') {
        (0, response_1.sendError)(res, 'PO must be approved before sending to vendor', 'INVALID_STATUS');
        return;
    }
    const portalLink = `${VENDOR_PORTAL}/purchase-orders/${po.id}`;
    // Send to primary vendor
    await (0, email_service_1.sendPOToVendor)({
        vendorEmail: po.vendor.email,
        vendorName: po.vendor.name,
        poNumber: po.poNumber,
        totalAmount: Number(po.totalAmount),
        portalLink,
        erpSource: (0, erp_1.getActiveERPName)(),
    });
    // Send info copy to CC vendors
    for (const cc of po.infoCopies) {
        await (0, email_service_1.sendPOInfoCopy)({
            vendorEmail: cc.vendor.email,
            vendorName: cc.vendor.name,
            poNumber: po.poNumber,
            rfqNumber: po.rfq.rfqNumber,
            winningVendorName: po.vendor.name,
        });
    }
    const updated = await prisma_1.prisma.purchaseOrder.update({
        where: { id: poId },
        data: { status: 'SENT_TO_VENDOR', sentToVendorAt: new Date() },
    });
    await (0, audit_middleware_1.createAuditEntry)(req.user.id, `PO_SENT: ${po.poNumber}`, 'PO');
    await (0, webhook_service_1.emitWebhook)(webhook_service_1.WEBHOOK_EVENTS.PO_SENT, updated);
    (0, response_1.sendSuccess)(res, updated, `PO sent to ${po.vendor.name} + ${po.infoCopies.length} CC vendors`);
}
// ─── Receive Goods (GRN) ────────────────────────────────────────────────────
/**
 * Creates a GoodsReceivedNote with line items.
 * Body: { items: [{ itemName, orderedQty, receivedQty, acceptedQty, rejectedQty?, unit?, remarks? }], notes? }
 */
async function receiveGoods(req, res) {
    const poId = parseInt(req.params.poId);
    const { items, notes } = req.body;
    const po = await prisma_1.prisma.purchaseOrder.findUnique({
        where: { id: poId },
        include: { rfq: { include: { items: true } } },
    });
    if (!po) {
        (0, response_1.sendError)(res, 'PO not found', 'NOT_FOUND', 404);
        return;
    }
    if (po.status !== 'SENT_TO_VENDOR' && po.status !== 'ACKNOWLEDGED') {
        (0, response_1.sendError)(res, 'PO must be sent/acknowledged before receiving goods', 'INVALID_STATUS');
        return;
    }
    if (!items || !Array.isArray(items) || items.length === 0) {
        (0, response_1.sendError)(res, 'GRN items are required. Each item needs: itemName, orderedQty, receivedQty, acceptedQty', 'VALIDATION_ERROR');
        return;
    }
    // Generate GRN number
    const grnCount = await prisma_1.prisma.goodsReceivedNote.count();
    const grnNumber = `GRN-${new Date().getFullYear()}-${String(grnCount + 1).padStart(4, '0')}`;
    // Create GRN with line items
    const grn = await prisma_1.prisma.goodsReceivedNote.create({
        data: {
            grnNumber,
            poId,
            receivedById: req.user.id,
            notes: notes || null,
            items: {
                create: items.map((item) => ({
                    itemName: item.itemName,
                    orderedQty: item.orderedQty,
                    receivedQty: item.receivedQty,
                    acceptedQty: item.acceptedQty || item.receivedQty,
                    rejectedQty: item.rejectedQty || 0,
                    unit: item.unit || null,
                    remarks: item.remarks || null,
                })),
            },
        },
        include: { items: true },
    });
    // Update PO status
    const updated = await prisma_1.prisma.purchaseOrder.update({
        where: { id: poId },
        data: {
            status: 'GRN_RECEIVED',
            grnDate: new Date(),
            grnReceivedBy: req.user.id,
        },
        include: { vendor: true },
    });
    await (0, audit_middleware_1.createAuditEntry)(req.user.id, `GRN_RECEIVED: ${grnNumber} for PO ${po.poNumber} (${items.length} items)`, 'PO');
    await (0, webhook_service_1.emitWebhook)(webhook_service_1.WEBHOOK_EVENTS.PO_GRN_RECEIVED, { ...updated, grnNumber, grnItemCount: items.length });
    (0, response_1.sendSuccess)(res, { po: updated, grn }, `Goods received — GRN ${grnNumber} created with ${items.length} item(s)`);
}
// ─── List Purchase Orders ───────────────────────────────────────────────────
async function listPurchaseOrders(req, res) {
    const { page, limit, skip } = (0, response_1.parsePagination)(req.query);
    const { status } = req.query;
    const where = {};
    if (status)
        where.status = status;
    const [pos, total] = await Promise.all([
        prisma_1.prisma.purchaseOrder.findMany({
            where,
            skip,
            take: limit,
            orderBy: { createdAt: 'desc' },
            include: {
                vendor: { select: { id: true, name: true, email: true } },
                rfq: { select: { id: true, rfqNumber: true, title: true } },
            },
        }),
        prisma_1.prisma.purchaseOrder.count({ where }),
    ]);
    (0, response_1.sendSuccess)(res, { pos, total, page, limit });
}
// ─── Get PO Details ─────────────────────────────────────────────────────────
async function getPurchaseOrder(req, res) {
    const po = await prisma_1.prisma.purchaseOrder.findUnique({
        where: { id: parseInt(req.params.poId) },
        include: {
            vendor: true,
            rfq: { include: { items: true, selectedQuotation: { include: { items: true } } } },
            infoCopies: { include: { vendor: true } },
            invoices: true,
        },
    });
    if (!po) {
        (0, response_1.sendError)(res, 'PO not found', 'NOT_FOUND', 404);
        return;
    }
    // Fetch ERP data if enabled
    const erp = (0, erp_1.getERPConnector)();
    let erpData = null;
    if (erp.isEnabled()) {
        const [erpPO, documents] = await Promise.all([
            erp.getPurchaseOrder(po.poNumber),
            erp.getDocuments(po.poNumber),
        ]);
        erpData = { po: erpPO, documents, erpName: (0, erp_1.getActiveERPName)() };
    }
    (0, response_1.sendSuccess)(res, { po, erpData });
}
// ─── Update PO Status ────────────────────────────────────────────────────────
async function updatePOStatus(req, res) {
    const parsed = (0, validators_1.validate)(validators_1.updatePOStatusSchema, req.body);
    if (!parsed.ok) {
        (0, response_1.sendError)(res, parsed.errors, 'VALIDATION_ERROR');
        return;
    }
    const data = parsed.data;
    const validatedData = parsed.data;
    const updated = await prisma_1.prisma.purchaseOrder.update({
        where: { id: parseInt(req.params.poId) },
        data: { status: validatedData.status },
    });
    if (validatedData.status === 'ACKNOWLEDGED') {
        await (0, webhook_service_1.emitWebhook)(webhook_service_1.WEBHOOK_EVENTS.PO_ACKNOWLEDGED, updated);
    }
    await (0, audit_middleware_1.createAuditEntry)(req.user.id, `PO_STATUS_UPDATED: ${updated.poNumber} → ${validatedData.status}`, 'PO');
    (0, response_1.sendSuccess)(res, updated, 'PO status updated');
}
// ─── ERP Health Check ─────────────────────────────────────────────────────
async function erpHealthCheck(req, res) {
    const erp = (0, erp_1.getERPConnector)();
    const erpName = (0, erp_1.getActiveERPName)();
    if (!erp.isEnabled()) {
        (0, response_1.sendSuccess)(res, { enabled: false, erp: erpName });
        return;
    }
    const healthy = await erp.healthCheck();
    (0, response_1.sendSuccess)(res, { enabled: true, erp: erpName, healthy });
}
//# sourceMappingURL=purchase-order.controller.js.map