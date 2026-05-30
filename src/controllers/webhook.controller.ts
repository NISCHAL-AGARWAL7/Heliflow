import { Request, Response } from 'express';
import crypto from 'crypto';
import { prisma } from '../utils/prisma';
import { sendSuccess, sendError } from '../utils/response';
import { logger } from '../utils/logger';
import { sseService, SSE_EVENTS } from '../services/sse.service';

const SECRET = process.env.WEBHOOK_SECRET || 'changeme';

function verifySignature(body: string, signature: string): boolean {
  const expected = `sha256=${crypto.createHmac('sha256', SECRET).update(body).digest('hex')}`;
  try {
    return crypto.timingSafeEqual(Buffer.from(expected), Buffer.from(signature));
  } catch {
    return false;
  }
}

// ─── Generic Webhook Receiver ────────────────────────────────────────────────
export async function receiveWebhook(req: Request, res: Response): Promise<void> {
  const signature = req.headers['x-heliflow-signature'] as string;
  const rawBody = JSON.stringify(req.body);

  if (signature && !verifySignature(rawBody, signature)) {
    sendError(res, 'Invalid webhook signature', 'INVALID_SIGNATURE', 401);
    return;
  }

  const { event, payload } = req.body;
  logger.info(`Webhook received: ${event}`);

  // Handle known events
  await processWebhookEvent(event, payload);

  res.status(200).json({ received: true });
}

async function processWebhookEvent(event: string, payload: Record<string, unknown>): Promise<void> {
  switch (event) {
    // ── SYSPRO Events ────────────────────────────────────────────────────────
    case 'syspro.po.acknowledged':
    case 'erp.po.acknowledged': {
      const poNumber = String(payload.poNumber || payload.PurchaseOrder);
      if (poNumber) {
        const po = await prisma.purchaseOrder.findUnique({ where: { poNumber } });
        if (po) {
          await prisma.purchaseOrder.update({ where: { id: po.id }, data: { status: 'ACKNOWLEDGED' } });
          sseService.broadcast(SSE_EVENTS.NOTIFICATION, {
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
      logger.info(`Epicor receipt created for PO: ${poNum}`);
      sseService.broadcast(SSE_EVENTS.NOTIFICATION, {
        title: 'Goods Receipt',
        message: `Receipt created in Epicor for PO ${poNum}`,
      });
      break;
    }

    // ── Acumatica Events ─────────────────────────────────────────────────────
    case 'acumatica.invoice.created': {
      const ref = String(
        (payload as { ReferenceNbr?: { value?: string }; referenceNbr?: string }).ReferenceNbr?.value
          || (payload as { referenceNbr?: string }).referenceNbr
          || ''
      );
      logger.info(`Acumatica invoice received: ${ref}`);
      sseService.broadcast(SSE_EVENTS.NOTIFICATION, {
        title: 'New Invoice',
        message: `Invoice ${ref} received from Acumatica`,
      });
      break;
    }

    default:
      logger.debug(`Unhandled webhook event: ${event}`);
  }
}
