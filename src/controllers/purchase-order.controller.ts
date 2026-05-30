import { Response } from 'express';
import { prisma } from '../utils/prisma';
import { AuthRequest } from '../types';
import { sendSuccess, sendError, generatePONumber, parsePagination } from '../utils/response';
import { validate, createPOSchema, updatePOStatusSchema } from '../validators';
import { createAuditEntry } from '../middleware/audit.middleware';
import { sseService, SSE_EVENTS } from '../services/sse.service';
import { emitWebhook, WEBHOOK_EVENTS } from '../services/webhook.service';
import { sendPOToVendor, sendPOInfoCopy } from '../services/email.service';
import { getERPConnector, getActiveERPName } from '../erp';
import { ERPPurchaseOrder } from '../types';
import { logger } from '../utils/logger';
import { initiateApproval } from '../services/approval-workflow.service';

const VENDOR_PORTAL = process.env.VENDOR_PORTAL_URL || 'http://localhost:5174';

// ─── Create Purchase Order ──────────────────────────────────────────────────
export async function createPurchaseOrder(req: AuthRequest, res: Response): Promise<void> {
  const parsed = validate(createPOSchema, req.body);
  if (!parsed.ok) { sendError(res, parsed.errors, 'VALIDATION_ERROR'); return; }

  const data = parsed.data;

  const validData = parsed.data;

  const rfq = await prisma.rFQ.findUnique({
    where: { id: validData.rfqId },
    include: {
      selectedQuotation: { include: { vendor: true, items: true } },
      items: true,
    },
  });

  if (!rfq) { sendError(res, 'RFQ not found', 'NOT_FOUND', 404); return; }
  if (!rfq.selectedQuotationId || !rfq.selectedQuotation) {
    sendError(res, 'No quotation selected for this RFQ', 'NO_QUOTATION_SELECTED'); return;
  }

  const quotation = rfq.selectedQuotation;
  const poNumber = generatePONumber();

  // Create PO in Heliflow DB
  const po = await prisma.purchaseOrder.create({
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
  await prisma.rFQ.update({ where: { id: validData.rfqId }, data: { status: 'PO_CREATED' } });

  // ── Sync to ERP ──────────────────────────────────────────────────────────
  const erp = getERPConnector();
  let erpResult = null;

  if (erp.isEnabled()) {
    const erpPayload: ERPPurchaseOrder = {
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
      await prisma.purchaseOrder.update({
        where: { id: po.id },
        data: {
          erpPoId: erpResult.externalId || null,
          erpName: getActiveERPName(),
        },
      });
      logger.info(`PO ${poNumber} synced to ${getActiveERPName()}: ${erpResult.externalId}`);
      await emitWebhook(WEBHOOK_EVENTS.ERP_PO_SYNCED, { poNumber, erpId: erpResult.externalId, erp: getActiveERPName() });
    } else {
      logger.warn(`ERP sync failed for PO ${poNumber}: ${erpResult.error}`);
    }
  }

  // ── Initiate PO Approval Workflow ────────────────────────────────────────
  try {
    await initiateApproval('PurchaseOrders', po.id, req.user!.id);
    logger.info(`PO approval workflow initiated for ${poNumber}`);
  } catch (err) {
    logger.warn(`Could not initiate PO approval for ${poNumber}: ${String(err)}`);
    // If no approval levels configured, auto-approve
    await prisma.purchaseOrder.update({
      where: { id: po.id },
      data: { status: 'APPROVED' },
    });
    logger.info(`No approval levels for PurchaseOrders — PO ${poNumber} auto-approved`);
  }

  await createAuditEntry(req.user!.id, `PO_CREATED: ${poNumber}`, 'PO');
  await emitWebhook(WEBHOOK_EVENTS.PO_CREATED, po);

  sseService.sendToUser(req.user!.id, SSE_EVENTS.PO_CREATED, { poNumber, totalAmount: po.totalAmount });

  sendSuccess(res, { po, erpResult }, 'Purchase Order created and submitted for approval', 201);
}

// ─── Send PO to Vendor ──────────────────────────────────────────────────────
export async function sendPurchaseOrder(req: AuthRequest, res: Response): Promise<void> {
  const poId = parseInt(req.params.poId);
  const po = await prisma.purchaseOrder.findUnique({
    where: { id: poId },
    include: {
      vendor: true,
      infoCopies: { include: { vendor: true } },
      rfq: true,
    },
  });

  if (!po) { sendError(res, 'PO not found', 'NOT_FOUND', 404); return; }
  if (po.status !== 'APPROVED') {
    sendError(res, 'PO must be approved before sending to vendor', 'INVALID_STATUS'); return;
  }

  const portalLink = `${VENDOR_PORTAL}/purchase-orders/${po.id}`;

  // Send to primary vendor
  await sendPOToVendor({
    vendorEmail: po.vendor.email,
    vendorName: po.vendor.name,
    poNumber: po.poNumber,
    totalAmount: Number(po.totalAmount),
    portalLink,
    erpSource: getActiveERPName(),
  });

  // Send info copy to CC vendors
  for (const cc of po.infoCopies) {
    await sendPOInfoCopy({
      vendorEmail: cc.vendor.email,
      vendorName: cc.vendor.name,
      poNumber: po.poNumber,
      rfqNumber: po.rfq.rfqNumber,
      winningVendorName: po.vendor.name,
    });
  }

  const updated = await prisma.purchaseOrder.update({
    where: { id: poId },
    data: { status: 'SENT_TO_VENDOR', sentToVendorAt: new Date() },
  });

  await createAuditEntry(req.user!.id, `PO_SENT: ${po.poNumber}`, 'PO');
  await emitWebhook(WEBHOOK_EVENTS.PO_SENT, updated);

  sendSuccess(res, updated, `PO sent to ${po.vendor.name} + ${po.infoCopies.length} CC vendors`);
}

// ─── Receive Goods (GRN) ────────────────────────────────────────────────────
/**
 * Creates a GoodsReceivedNote with line items.
 * Body: { items: [{ itemName, orderedQty, receivedQty, acceptedQty, rejectedQty?, unit?, remarks? }], notes? }
 */
export async function receiveGoods(req: AuthRequest, res: Response): Promise<void> {
  const poId = parseInt(req.params.poId);
  const { items, notes } = req.body;

  const po = await prisma.purchaseOrder.findUnique({
    where: { id: poId },
    include: { rfq: { include: { items: true } } },
  });

  if (!po) { sendError(res, 'PO not found', 'NOT_FOUND', 404); return; }
  if (po.status !== 'SENT_TO_VENDOR' && po.status !== 'ACKNOWLEDGED') {
    sendError(res, 'PO must be sent/acknowledged before receiving goods', 'INVALID_STATUS'); return;
  }

  if (!items || !Array.isArray(items) || items.length === 0) {
    sendError(res, 'GRN items are required. Each item needs: itemName, orderedQty, receivedQty, acceptedQty', 'VALIDATION_ERROR');
    return;
  }

  // Generate GRN number
  const grnCount = await prisma.goodsReceivedNote.count();
  const grnNumber = `GRN-${new Date().getFullYear()}-${String(grnCount + 1).padStart(4, '0')}`;

  // Create GRN with line items
  const grn = await prisma.goodsReceivedNote.create({
    data: {
      grnNumber,
      poId,
      receivedById: req.user!.id,
      notes: notes || null,
      items: {
        create: items.map((item: any) => ({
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
  const updated = await prisma.purchaseOrder.update({
    where: { id: poId },
    data: {
      status: 'GRN_RECEIVED',
      grnDate: new Date(),
      grnReceivedBy: req.user!.id,
    },
    include: { vendor: true },
  });

  await createAuditEntry(req.user!.id, `GRN_RECEIVED: ${grnNumber} for PO ${po.poNumber} (${items.length} items)`, 'PO');
  await emitWebhook(WEBHOOK_EVENTS.PO_GRN_RECEIVED, { ...updated, grnNumber, grnItemCount: items.length });

  sendSuccess(res, { po: updated, grn }, `Goods received — GRN ${grnNumber} created with ${items.length} item(s)`);
}

// ─── List Purchase Orders ───────────────────────────────────────────────────
export async function listPurchaseOrders(req: AuthRequest, res: Response): Promise<void> {
  const { page, limit, skip } = parsePagination(req.query as Record<string, unknown>);
  const { status } = req.query as { status?: string };

  const where: Record<string, unknown> = {};
  if (status) where.status = status;

  const [pos, total] = await Promise.all([
    prisma.purchaseOrder.findMany({
      where,
      skip,
      take: limit,
      orderBy: { createdAt: 'desc' },
      include: {
        vendor: { select: { id: true, name: true, email: true } },
        rfq: { select: { id: true, rfqNumber: true, title: true } },
      },
    }),
    prisma.purchaseOrder.count({ where }),
  ]);

  sendSuccess(res, { pos, total, page, limit });
}

// ─── Get PO Details ─────────────────────────────────────────────────────────
export async function getPurchaseOrder(req: AuthRequest, res: Response): Promise<void> {
  const po = await prisma.purchaseOrder.findUnique({
    where: { id: parseInt(req.params.poId) },
    include: {
      vendor: true,
      rfq: { include: { items: true, selectedQuotation: { include: { items: true } } } },
      infoCopies: { include: { vendor: true } },
      invoices: true,
    },
  });

  if (!po) { sendError(res, 'PO not found', 'NOT_FOUND', 404); return; }

  // Fetch ERP data if enabled
  const erp = getERPConnector();
  let erpData = null;
  if (erp.isEnabled()) {
    const [erpPO, documents] = await Promise.all([
      erp.getPurchaseOrder(po.poNumber),
      erp.getDocuments(po.poNumber),
    ]);
    erpData = { po: erpPO, documents, erpName: getActiveERPName() };
  }

  sendSuccess(res, { po, erpData });
}

// ─── Update PO Status ────────────────────────────────────────────────────────
export async function updatePOStatus(req: AuthRequest, res: Response): Promise<void> {
  const parsed = validate(updatePOStatusSchema, req.body);
  if (!parsed.ok) { sendError(res, parsed.errors, 'VALIDATION_ERROR'); return; }

  const data = parsed.data;

  const validatedData = parsed.data;

  const updated = await prisma.purchaseOrder.update({
    where: { id: parseInt(req.params.poId) },
    data: { status: validatedData.status },
  });

  if (validatedData.status === 'ACKNOWLEDGED') {
    await emitWebhook(WEBHOOK_EVENTS.PO_ACKNOWLEDGED, updated);
  }

  await createAuditEntry(req.user!.id, `PO_STATUS_UPDATED: ${updated.poNumber} → ${validatedData.status}`, 'PO');
  sendSuccess(res, updated, 'PO status updated');
}

// ─── ERP Health Check ─────────────────────────────────────────────────────
export async function erpHealthCheck(req: AuthRequest, res: Response): Promise<void> {
  const erp = getERPConnector();
  const erpName = getActiveERPName();

  if (!erp.isEnabled()) {
    sendSuccess(res, { enabled: false, erp: erpName });
    return;
  }

  const healthy = await erp.healthCheck();
  sendSuccess(res, { enabled: true, erp: erpName, healthy });
}


