// ============================================================
// services/three-way-matching.service.ts
// 3-Way Matching: PO (ordered) vs GRN (received) vs Invoice (billed)
// ============================================================
import { prisma } from '../utils/prisma';
import { logger } from '../utils/logger';

export interface ThreeWayMatchResult {
  matched: boolean;
  poMatch: boolean;       // PO quantity matches
  grnMatch: boolean;      // GRN received qty matches PO ordered qty
  invoiceMatch: boolean;  // Invoice amount matches PO total
  variance: number;       // Monetary variance between PO and Invoice
  variancePercent: number;
  notes: string;
  details: {
    poTotal: number;
    grnTotalReceived: number;
    grnTotalOrdered: number;
    invoiceAmount: number;
    qtyVariance: number;
    valueVariance: number;
  };
}

const TOLERANCE_PERCENT = parseFloat(process.env.THREE_WAY_MATCH_TOLERANCE || '2');

/**
 * Performs 3-Way Matching for an invoice:
 * 1. PO Qty — Does the PO have the right item quantities?
 * 2. GRN Qty — Were the right quantities actually received?
 * 3. Invoice Value — Does the invoice amount match the PO total?
 * 
 * Tolerance: configurable (default 2%) for minor rounding/shipping differences.
 */
export async function performThreeWayMatch(invoiceId: number): Promise<ThreeWayMatchResult> {
  const invoice = await prisma.invoice.findUnique({
    where: { id: invoiceId },
    include: {
      purchaseOrder: {
        include: {
          rfq: { include: { items: true, selectedQuotation: { include: { items: true } } } },
          grns: { include: { items: true } },
        },
      },
    },
  });

  if (!invoice) throw new Error(`Invoice ${invoiceId} not found`);

  const po = invoice.purchaseOrder;
  const rfqItems = po.rfq.items;
  const quotationItems = po.rfq.selectedQuotation?.items || [];
  const grns = po.grns;
  const allGrnItems = grns.flatMap((g) => g.items);

  // ── 1. PO Total ───────────────────────────────────────────────────────────
  const poTotal = Number(po.totalAmount);

  // ── 2. GRN Totals ─────────────────────────────────────────────────────────
  const grnTotalOrdered = allGrnItems.reduce((s, i) => s + i.orderedQty, 0);
  const grnTotalReceived = allGrnItems.reduce((s, i) => s + i.acceptedQty, 0);
  const poTotalQty = rfqItems.reduce((s, i) => s + i.quantity, 0);

  // ── 3. Invoice Amount ─────────────────────────────────────────────────────
  const invoiceAmount = Number(invoice.amount);

  // ── Matching Logic ────────────────────────────────────────────────────────
  // PO Match: Do PO ordered quantities exist?
  const poMatch = poTotalQty > 0 && rfqItems.length > 0;

  // GRN Match: Received qty >= 95% of ordered qty (allowing minor shortages)
  const qtyVariance = poTotalQty > 0 ? ((grnTotalReceived - poTotalQty) / poTotalQty) * 100 : -100;
  const grnMatch = grns.length > 0 && Math.abs(qtyVariance) <= TOLERANCE_PERCENT;

  // Invoice Match: Invoice amount within tolerance of PO total
  const valueVariance = poTotal > 0 ? ((invoiceAmount - poTotal) / poTotal) * 100 : -100;
  const invoiceMatch = Math.abs(valueVariance) <= TOLERANCE_PERCENT;

  const matched = poMatch && grnMatch && invoiceMatch;

  // Build notes
  const notes: string[] = [];
  if (!poMatch) notes.push('PO has no items or zero quantities');
  if (!grnMatch) {
    if (grns.length === 0) {
      notes.push('No GRN found — goods not yet received');
    } else {
      notes.push(`GRN qty variance: ${qtyVariance.toFixed(1)}% (ordered: ${poTotalQty}, received: ${grnTotalReceived})`);
    }
  }
  if (!invoiceMatch) {
    notes.push(`Invoice value variance: ${valueVariance.toFixed(1)}% (PO: ₹${poTotal.toLocaleString()}, Invoice: ₹${invoiceAmount.toLocaleString()})`);
  }
  if (matched) notes.push('All 3 checks passed — full match');

  const result: ThreeWayMatchResult = {
    matched,
    poMatch,
    grnMatch,
    invoiceMatch,
    variance: invoiceAmount - poTotal,
    variancePercent: valueVariance,
    notes: notes.join('; '),
    details: {
      poTotal,
      grnTotalReceived,
      grnTotalOrdered,
      invoiceAmount,
      qtyVariance,
      valueVariance,
    },
  };

  // Persist match results on the invoice
  await prisma.invoice.update({
    where: { id: invoiceId },
    data: {
      threeWayMatch: matched ? 'MATCHED' : 'MISMATCH',
      matchPoQty: poMatch,
      matchGrnQty: grnMatch,
      matchInvoiceValue: invoiceMatch,
      matchVariance: result.variance,
      matchNotes: result.notes,
      // Link to the latest GRN
      grnId: grns.length > 0 ? grns[grns.length - 1].id : null,
    },
  });

  logger.info(`3-Way Match for Invoice #${invoice.invoiceNumber}: ${matched ? 'MATCHED ✅' : 'MISMATCH ❌'}`);

  return result;
}
