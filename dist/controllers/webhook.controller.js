"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.receiveWebhook = receiveWebhook;
const crypto_1 = __importDefault(require("crypto"));
const prisma_1 = require("../utils/prisma");
const response_1 = require("../utils/response");
const logger_1 = require("../utils/logger");
const sse_service_1 = require("../services/sse.service");
const SECRET = process.env.WEBHOOK_SECRET || 'changeme';
function verifySignature(body, signature) {
    const expected = `sha256=${crypto_1.default.createHmac('sha256', SECRET).update(body).digest('hex')}`;
    try {
        return crypto_1.default.timingSafeEqual(Buffer.from(expected), Buffer.from(signature));
    }
    catch {
        return false;
    }
}
// ─── Generic Webhook Receiver ────────────────────────────────────────────────
async function receiveWebhook(req, res) {
    const signature = req.headers['x-heliflow-signature'];
    const rawBody = JSON.stringify(req.body);
    if (signature && !verifySignature(rawBody, signature)) {
        (0, response_1.sendError)(res, 'Invalid webhook signature', 'INVALID_SIGNATURE', 401);
        return;
    }
    const { event, payload } = req.body;
    logger_1.logger.info(`Webhook received: ${event}`);
    // Handle known events
    await processWebhookEvent(event, payload);
    res.status(200).json({ received: true });
}
async function processWebhookEvent(event, payload) {
    switch (event) {
        // ── SYSPRO Events ────────────────────────────────────────────────────────
        case 'syspro.po.acknowledged':
        case 'erp.po.acknowledged': {
            const poNumber = String(payload.poNumber || payload.PurchaseOrder);
            if (poNumber) {
                const po = await prisma_1.prisma.purchaseOrder.findUnique({ where: { poNumber } });
                if (po) {
                    await prisma_1.prisma.purchaseOrder.update({ where: { id: po.id }, data: { status: 'ACKNOWLEDGED' } });
                    sse_service_1.sseService.broadcast(sse_service_1.SSE_EVENTS.NOTIFICATION, {
                        title: `PO Acknowledged`,
                        message: `Purchase Order ${poNumber} has been acknowledged by the vendor`,
                    });
                }
            }
            break;
        }
        // ── Epicor Events ────────────────────────────────────────────────────────
        case 'epicor.receipt.created': {
            const poNum = String(payload.PONum || payload.poNumber);
            logger_1.logger.info(`Epicor receipt created for PO: ${poNum}`);
            sse_service_1.sseService.broadcast(sse_service_1.SSE_EVENTS.NOTIFICATION, {
                title: 'Goods Receipt',
                message: `Receipt created in Epicor for PO ${poNum}`,
            });
            break;
        }
        // ── Acumatica Events ─────────────────────────────────────────────────────
        case 'acumatica.invoice.created': {
            const ref = String(payload.ReferenceNbr?.value
                || payload.referenceNbr
                || '');
            logger_1.logger.info(`Acumatica invoice received: ${ref}`);
            sse_service_1.sseService.broadcast(sse_service_1.SSE_EVENTS.NOTIFICATION, {
                title: 'New Invoice',
                message: `Invoice ${ref} received from Acumatica`,
            });
            break;
        }
        default:
            logger_1.logger.debug(`Unhandled webhook event: ${event}`);
    }
}
//# sourceMappingURL=webhook.controller.js.map