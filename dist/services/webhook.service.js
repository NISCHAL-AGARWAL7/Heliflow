"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.WEBHOOK_EVENTS = void 0;
exports.verifyWebhookSignature = verifyWebhookSignature;
exports.emitWebhook = emitWebhook;
const axios_1 = __importDefault(require("axios"));
const crypto_1 = __importDefault(require("crypto"));
const logger_1 = require("../utils/logger");
const uuid_1 = require("uuid");
const RETRY_ATTEMPTS = parseInt(process.env.WEBHOOK_RETRY_ATTEMPTS || '3');
const TIMEOUT_MS = parseInt(process.env.WEBHOOK_TIMEOUT_MS || '10000');
const SECRET = process.env.WEBHOOK_SECRET || 'changeme';
function signPayload(payload) {
    return crypto_1.default.createHmac('sha256', SECRET).update(payload).digest('hex');
}
function verifyWebhookSignature(payload, signature) {
    const expected = signPayload(payload);
    return crypto_1.default.timingSafeEqual(Buffer.from(expected), Buffer.from(signature));
}
async function deliverWebhook(url, event, attempt = 1) {
    const payload = JSON.stringify(event);
    const signature = signPayload(payload);
    try {
        await axios_1.default.post(url, event, {
            timeout: TIMEOUT_MS,
            headers: {
                'Content-Type': 'application/json',
                'X-Heliflow-Signature': `sha256=${signature}`,
                'X-Heliflow-Event': event.event,
                'X-Heliflow-Delivery': event.id,
            },
        });
        logger_1.logger.info(`Webhook delivered: ${event.event} to ${url}`);
    }
    catch (err) {
        logger_1.logger.warn(`Webhook delivery failed (attempt ${attempt}/${RETRY_ATTEMPTS}): ${url} — ${String(err)}`);
        if (attempt < RETRY_ATTEMPTS) {
            const delay = Math.pow(2, attempt) * 1000; // Exponential backoff
            await new Promise((r) => setTimeout(r, delay));
            return deliverWebhook(url, event, attempt + 1);
        }
        logger_1.logger.error(`Webhook permanently failed after ${RETRY_ATTEMPTS} attempts: ${url}`);
    }
}
async function emitWebhook(eventName, payload) {
    const event = {
        id: (0, uuid_1.v4)(),
        event: eventName,
        payload,
        timestamp: new Date().toISOString(),
    };
    // In a real app, load webhook endpoints from DB
    // For now, support env-configured endpoints
    const endpoints = (process.env.WEBHOOK_ENDPOINTS || '').split(',').filter(Boolean);
    await Promise.allSettled(endpoints.map((url) => deliverWebhook(url.trim(), event)));
}
// Webhook event names
exports.WEBHOOK_EVENTS = {
    RFQ_CREATED: 'rfq.created',
    RFQ_SENT: 'rfq.sent',
    RFQ_APPROVED: 'rfq.approved',
    QUOTATION_SUBMITTED: 'quotation.submitted',
    QUOTATION_SELECTED: 'quotation.selected',
    PO_CREATED: 'po.created',
    PO_SENT: 'po.sent',
    PO_ACKNOWLEDGED: 'po.acknowledged',
    PO_GRN_RECEIVED: 'po.grn_received',
    VENDOR_APPROVED: 'vendor.approved',
    VENDOR_REJECTED: 'vendor.rejected',
    ERP_PO_SYNCED: 'erp.po_synced',
    INVOICE_SYNCED: 'invoice.synced',
    INVOICE_APPROVED: 'invoice.approved',
};
//# sourceMappingURL=webhook.service.js.map