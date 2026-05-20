import axios from 'axios';
import crypto from 'crypto';
import { prisma } from '../utils/prisma';
import { logger } from '../utils/logger';
import { WebhookEvent } from '../types';
import { v4 as uuidv4 } from 'uuid';

const RETRY_ATTEMPTS = parseInt(process.env.WEBHOOK_RETRY_ATTEMPTS || '3');
const TIMEOUT_MS = parseInt(process.env.WEBHOOK_TIMEOUT_MS || '10000');
const SECRET = process.env.WEBHOOK_SECRET || 'changeme';

function signPayload(payload: string): string {
  return crypto.createHmac('sha256', SECRET).update(payload).digest('hex');
}

export function verifyWebhookSignature(payload: string, signature: string): boolean {
  const expected = signPayload(payload);
  return crypto.timingSafeEqual(Buffer.from(expected), Buffer.from(signature));
}

async function deliverWebhook(url: string, event: WebhookEvent, attempt = 1): Promise<void> {
  const payload = JSON.stringify(event);
  const signature = signPayload(payload);

  try {
    await axios.post(url, event, {
      timeout: TIMEOUT_MS,
      headers: {
        'Content-Type': 'application/json',
        'X-Heliflow-Signature': `sha256=${signature}`,
        'X-Heliflow-Event': event.event,
        'X-Heliflow-Delivery': event.id,
      },
    });
    logger.info(`Webhook delivered: ${event.event} to ${url}`);
  } catch (err) {
    logger.warn(`Webhook delivery failed (attempt ${attempt}/${RETRY_ATTEMPTS}): ${url} — ${String(err)}`);
    if (attempt < RETRY_ATTEMPTS) {
      const delay = Math.pow(2, attempt) * 1000; // Exponential backoff
      await new Promise((r) => setTimeout(r, delay));
      return deliverWebhook(url, event, attempt + 1);
    }
    logger.error(`Webhook permanently failed after ${RETRY_ATTEMPTS} attempts: ${url}`);
  }
}

export async function emitWebhook(eventName: string, payload: unknown): Promise<void> {
  const event: WebhookEvent = {
    id: uuidv4(),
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
export const WEBHOOK_EVENTS = {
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
