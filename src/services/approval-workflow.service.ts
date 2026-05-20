import { prisma } from '../utils/prisma';
import { logger } from '../utils/logger';
import { notifyRole, notifyUser, notifyVendor } from './notification.service';
import { createAuditEntry } from '../middleware/audit.middleware';
import { sseService, SSE_EVENTS } from './sse.service';

// ─── Initiate Approval Chain ────────────────────────────────────────────────
/**
 * Start the approval workflow for a given module + reference.
 * Looks up ApprovalLevels for the module, creates a RequestApproval
 * for Level 1 with a calculated deadline.
 * 
 * Value-based routing: If ApprovalLevels have minValue/maxValue set,
 * only levels matching the document value are used.
 * E.g. value < 500 → 2 levels, value >= 500 → 4 levels
 */
export async function initiateApproval(
  module: string,
  referenceId: number,
  createdById: number | null,
  documentValue?: number,
): Promise<void> {
  // Find all approval levels for this module
  let allLevels = await prisma.approvalLevel.findMany({
    where: { module },
    orderBy: { levelNumber: 'asc' },
  });

  if (allLevels.length === 0) {
    logger.info(`No approval levels configured for module '${module}'. Skipping approval workflow.`);
    return;
  }

  // Value-based filtering: if documentValue is provided and levels have value thresholds
  let levels = allLevels;
  if (documentValue !== undefined) {
    const valueLevels = allLevels.filter((l) => {
      const min = l.minValue !== null ? Number(l.minValue) : null;
      const max = l.maxValue !== null ? Number(l.maxValue) : null;
      // If no value thresholds on this level, include it (universal level)
      if (min === null && max === null) return true;
      // Check value range
      const aboveMin = min === null || documentValue >= min;
      const belowMax = max === null || documentValue <= max;
      return aboveMin && belowMax;
    });

    if (valueLevels.length > 0) {
      levels = valueLevels;
      logger.info(`Value-based routing: document value ₹${documentValue} matched ${levels.length} approval level(s) for '${module}'`);
    }
  }

  const firstLevel = levels[0];
  const deadline = new Date(Date.now() + firstLevel.timeLimitHours * 60 * 60 * 1000);

  await prisma.requestApproval.create({
    data: {
      module,
      referenceId,
      levelId: firstLevel.id,
      status: 'PENDING',
      createdById,
      deadline,
    },
  });

  // Notify all users with the required role
  await notifyRole(
    firstLevel.requiredRole,
    `New ${module} Approval Required`,
    `A ${module} item (#${referenceId}) requires your approval. Level ${firstLevel.levelNumber}/${levels.length}. ${documentValue ? `Value: ₹${documentValue.toLocaleString()}.` : ''} Deadline: ${deadline.toLocaleString()}.`
  );

  logger.info(`Approval initiated: module=${module}, ref=${referenceId}, level=1/${levels.length}, value=${documentValue || 'N/A'}, deadline=${deadline.toISOString()}`);
}

// ─── Process Approval Action ────────────────────────────────────────────────
/**
 * Handle approve/reject/return on a RequestApproval.
 * On APPROVE: auto-creates next level if exists, or marks chain complete.
 * On REJECT: marks chain as rejected.
 * On RETURN: marks as returned, notifies requester.
 */
export async function processApprovalAction(
  approvalId: number,
  action: 'APPROVED' | 'REJECTED' | 'RETURNED',
  approverId: number,
  comments?: string,
): Promise<{ success: boolean; message: string; nextLevel?: boolean }> {
  const approval = await prisma.requestApproval.findUnique({
    where: { id: approvalId },
    include: { level: true },
  });

  if (!approval) {
    return { success: false, message: 'Approval request not found' };
  }

  if (approval.status !== 'PENDING') {
    return { success: false, message: 'Only pending requests can be acted upon' };
  }

  // Update the current approval
  await prisma.requestApproval.update({
    where: { id: approvalId },
    data: {
      status: action,
      approverId,
      comments: comments || null,
      actionAt: new Date(),
    },
  });

  const { module, referenceId } = approval;

  if (action === 'APPROVED') {
    // Check for next level
    const allLevels = await prisma.approvalLevel.findMany({
      where: { module },
      orderBy: { levelNumber: 'asc' },
    });

    const currentLevelIdx = allLevels.findIndex((l) => l.id === approval.levelId);
    const nextLevel = allLevels[currentLevelIdx + 1];

    if (nextLevel) {
      // Create next level approval
      const deadline = new Date(Date.now() + nextLevel.timeLimitHours * 60 * 60 * 1000);

      await prisma.requestApproval.create({
        data: {
          module,
          referenceId,
          levelId: nextLevel.id,
          status: 'PENDING',
          createdById: approval.createdById,
          deadline,
        },
      });

      await notifyRole(
        nextLevel.requiredRole,
        `${module} Approval — Level ${nextLevel.levelNumber}`,
        `${module} item (#${referenceId}) has passed Level ${approval.level.levelNumber} and now requires Level ${nextLevel.levelNumber} approval. Deadline: ${deadline.toLocaleString()}.`
      );

      await createAuditEntry(
        approverId,
        `APPROVAL_LEVEL_COMPLETE: ${module}#${referenceId} L${approval.level.levelNumber} → L${nextLevel.levelNumber}`,
        'APPROVAL'
      );

      return { success: true, message: `Level ${approval.level.levelNumber} approved. Forwarded to Level ${nextLevel.levelNumber}.`, nextLevel: true };
    } else {
      // All levels complete — trigger downstream action
      await handleApprovalChainComplete(module, referenceId, approverId);

      await createAuditEntry(
        approverId,
        `APPROVAL_CHAIN_COMPLETE: ${module}#${referenceId}`,
        'APPROVAL'
      );

      return { success: true, message: `All approval levels complete for ${module} #${referenceId}.`, nextLevel: false };
    }
  } else if (action === 'REJECTED') {
    await handleApprovalRejected(module, referenceId, approverId, comments);

    await createAuditEntry(
      approverId,
      `APPROVAL_CHAIN_REJECTED: ${module}#${referenceId} at L${approval.level.levelNumber}`,
      'APPROVAL'
    );

    return { success: true, message: `${module} #${referenceId} rejected at Level ${approval.level.levelNumber}.` };
  } else {
    // RETURNED
    if (approval.createdById) {
      await notifyUser(
        approval.createdById,
        `${module} Returned for Revision`,
        `Your ${module} item (#${referenceId}) has been returned at Level ${approval.level.levelNumber}. Reason: ${comments || 'No reason provided.'}`
      );
    }

    await createAuditEntry(
      approverId,
      `APPROVAL_RETURNED: ${module}#${referenceId} at L${approval.level.levelNumber}`,
      'APPROVAL'
    );

    return { success: true, message: `${module} #${referenceId} returned for revision.` };
  }
}

// ─── Handle Chain Complete ──────────────────────────────────────────────────
async function handleApprovalChainComplete(
  module: string,
  referenceId: number,
  approverId: number,
): Promise<void> {
  if (module === 'Quotations' || module === 'Quotation') {
    // Update quotation status to APPROVED
    await prisma.quotation.update({
      where: { id: referenceId },
      data: { status: 'APPROVED' },
    }).catch(() => {
      logger.warn(`Could not update quotation ${referenceId} status`);
    });

    // Notify the vendor that their quotation was approved
    const quotation = await prisma.quotation.findUnique({
      where: { id: referenceId },
      include: { rfq: true },
    });
    if (quotation) {
      await notifyVendor(
        quotation.vendorId,
        'QUOTATION_APPROVED',
        'Quotation Approved',
        `Your quotation for RFQ #${quotation.rfq.rfqNumber} has been approved.`,
        { rfqId: quotation.rfqId, quotationId: quotation.id }
      );
    }
  }

  // ── PurchaseOrders Module ─────────────────────────────────────────────────
  if (module === 'PurchaseOrders' || module === 'PurchaseOrder') {
    // Update PO status to APPROVED
    await prisma.purchaseOrder.update({
      where: { id: referenceId },
      data: { status: 'APPROVED' },
    }).catch(() => {
      logger.warn(`Could not update PO ${referenceId} status`);
    });

    const po = await prisma.purchaseOrder.findUnique({
      where: { id: referenceId },
      include: { vendor: true, rfq: true },
    });

    if (po) {
      // Notify the clerk to send PO to vendor
      await notifyRole(
        'purchase_clerk',
        'PO Approved — Ready to Send',
        `PO #${po.poNumber} for ${po.vendor.name} (RFQ #${po.rfq.rfqNumber}) has been fully approved. You can now send it to the vendor.`
      );

      // Notify the vendor
      await notifyVendor(
        po.vendorId,
        'PO_APPROVED',
        'Purchase Order Approved',
        `Purchase Order #${po.poNumber} has been approved and will be sent to you shortly.`,
        { poId: po.id, poNumber: po.poNumber }
      );
    }

    logger.info(`PO #${referenceId} approval chain complete — status set to APPROVED`);
  }

  // ── AccountsPayable Module ────────────────────────────────────────────────
  if (module === 'AccountsPayable' || module === 'Accounts Payable') {
    // Update invoice status to APPROVED
    await prisma.invoice.update({
      where: { id: referenceId },
      data: { status: 'APPROVED' },
    }).catch(() => {
      logger.warn(`Could not update invoice ${referenceId} status`);
    });

    const invoice = await prisma.invoice.findUnique({
      where: { id: referenceId },
      include: { vendor: true, purchaseOrder: true },
    });

    if (invoice) {
      // Notify finance team to process payment
      await notifyRole(
        'finance_approver',
        'Invoice Approved — Ready for Payment',
        `Invoice #${invoice.invoiceNumber} for ${invoice.vendor.name} (PO #${invoice.purchaseOrder.poNumber}) has been approved. Amount: ${invoice.amount}. Ready for payment processing.`
      );

      // Notify vendor
      await notifyVendor(
        invoice.vendorId,
        'INVOICE_APPROVED',
        'Invoice Approved',
        `Your invoice #${invoice.invoiceNumber} has been approved for payment.`,
        { invoiceId: invoice.id, invoiceNumber: invoice.invoiceNumber }
      );

      // ── Auto-Post to ERP (Document gets posted in SYSPRO) ─────────────
      try {
        const { getERPConnector, getActiveERPName } = await import('../erp');
        const erp = getERPConnector();
        if (erp.isEnabled()) {
          const erpResult = await erp.postApprovedInvoice({
            invoiceNumber: invoice.invoiceNumber,
            poNumber: invoice.purchaseOrder.poNumber,
            erpPoId: invoice.purchaseOrder.erpPoId || '',
            vendorCode: invoice.vendor.email.split('@')[0],
            amount: Number(invoice.amount),
            currency: invoice.currency,
          });

          if (erpResult.success) {
            await prisma.invoice.update({
              where: { id: referenceId },
              data: {
                postedToErpAt: new Date(),
                erpPostRef: erpResult.erpRef || `${getActiveERPName()}-${Date.now()}`,
              },
            });
            logger.info(`Invoice ${invoice.invoiceNumber} auto-posted to ${getActiveERPName()}: ${erpResult.erpRef}`);
          } else {
            logger.warn(`Auto-post to ERP failed for ${invoice.invoiceNumber}: ${erpResult.error}`);
          }
        }
      } catch (erpErr) {
        logger.warn(`ERP auto-post error for invoice ${referenceId}: ${String(erpErr)}`);
      }
    }

    logger.info(`Invoice #${referenceId} approval chain complete — status set to APPROVED`);
  }

  // Notify purchase clerks that the chain is complete
  await notifyRole(
    'purchase_clerk',
    `${module} Approval Complete`,
    `${module} #${referenceId} has passed all approval levels and is ready for the next step.`
  );

  // Broadcast SSE
  sseService.broadcast(SSE_EVENTS.APPROVAL_CHAIN_COMPLETE, {
    module,
    referenceId,
    approvedBy: approverId,
  });
}

// ─── Handle Rejection ───────────────────────────────────────────────────────
async function handleApprovalRejected(
  module: string,
  referenceId: number,
  _rejectedBy: number,
  comments?: string,
): Promise<void> {
  if (module === 'Quotations' || module === 'Quotation') {
    await prisma.quotation.update({
      where: { id: referenceId },
      data: { status: 'REJECTED' },
    }).catch(() => {
      logger.warn(`Could not update quotation ${referenceId} status`);
    });

    const quotation = await prisma.quotation.findUnique({
      where: { id: referenceId },
      include: { rfq: true },
    });
    if (quotation) {
      await notifyVendor(
        quotation.vendorId,
        'QUOTATION_REJECTED',
        'Quotation Rejected',
        `Your quotation for RFQ #${quotation.rfq.rfqNumber} was not approved. ${comments || ''}`,
        { rfqId: quotation.rfqId, quotationId: quotation.id }
      );
    }
  }

  // ── PurchaseOrders Rejection ───────────────────────────────────────────────
  if (module === 'PurchaseOrders' || module === 'PurchaseOrder') {
    await prisma.purchaseOrder.update({
      where: { id: referenceId },
      data: { status: 'CANCELLED' },
    }).catch(() => {
      logger.warn(`Could not update PO ${referenceId} status on rejection`);
    });

    const po = await prisma.purchaseOrder.findUnique({
      where: { id: referenceId },
      include: { vendor: true, rfq: true },
    });
    if (po) {
      await notifyRole(
        'purchase_clerk',
        'PO Rejected',
        `PO #${po.poNumber} for ${po.vendor.name} (RFQ #${po.rfq.rfqNumber}) has been rejected. Reason: ${comments || 'No reason provided.'}`
      );
    }
    logger.info(`PO #${referenceId} rejected — status set to CANCELLED`);
  }

  // ── AccountsPayable Rejection ─────────────────────────────────────────────
  if (module === 'AccountsPayable' || module === 'Accounts Payable') {
    await prisma.invoice.update({
      where: { id: referenceId },
      data: { status: 'REJECTED' },
    }).catch(() => {
      logger.warn(`Could not update invoice ${referenceId} status on rejection`);
    });

    const invoice = await prisma.invoice.findUnique({
      where: { id: referenceId },
      include: { vendor: true, purchaseOrder: true },
    });
    if (invoice) {
      await notifyRole(
        'finance_approver',
        'Invoice Rejected',
        `Invoice #${invoice.invoiceNumber} for ${invoice.vendor.name} (PO #${invoice.purchaseOrder.poNumber}) has been rejected. Reason: ${comments || 'No reason provided.'}`
      );
      await notifyVendor(
        invoice.vendorId,
        'INVOICE_REJECTED',
        'Invoice Rejected',
        `Your invoice #${invoice.invoiceNumber} has been rejected. ${comments || ''}`,
        { invoiceId: invoice.id, invoiceNumber: invoice.invoiceNumber }
      );
    }
    logger.info(`Invoice #${referenceId} rejected — status set to REJECTED`);
  }

  // Notify the original creator
  const firstApproval = await prisma.requestApproval.findFirst({
    where: { module, referenceId },
    orderBy: { createdAt: 'asc' },
  });
  if (firstApproval?.createdById) {
    await notifyUser(
      firstApproval.createdById,
      `${module} Rejected`,
      `${module} #${referenceId} has been rejected. ${comments || ''}`
    );
  }
}

// ─── Check Expired Approvals (called by scheduler) ─────────────────────────
/**
 * Auto-forward expired approvals to the next level.
 * If no next level exists, mark as AUTO_EXPIRED.
 */
export async function checkExpiredApprovals(): Promise<number> {
  const now = new Date();

  const expired = await prisma.requestApproval.findMany({
    where: {
      status: 'PENDING',
      deadline: { lt: now },
    },
    include: { level: true },
  });

  if (expired.length === 0) return 0;

  let forwarded = 0;

  for (const approval of expired) {
    const { module, referenceId } = approval;

    // Find next level
    const allLevels = await prisma.approvalLevel.findMany({
      where: { module },
      orderBy: { levelNumber: 'asc' },
    });

    const currentIdx = allLevels.findIndex((l) => l.id === approval.levelId);
    const nextLevel = allLevels[currentIdx + 1];

    // Mark current as auto-forwarded
    await prisma.requestApproval.update({
      where: { id: approval.id },
      data: {
        status: 'AUTO_FORWARDED',
        actionAt: now,
        comments: `Auto-forwarded: approver did not act within ${approval.level.timeLimitHours}h deadline.`,
      },
    });

    if (nextLevel) {
      const deadline = new Date(now.getTime() + nextLevel.timeLimitHours * 60 * 60 * 1000);

      await prisma.requestApproval.create({
        data: {
          module,
          referenceId,
          levelId: nextLevel.id,
          status: 'PENDING',
          createdById: approval.createdById,
          deadline,
        },
      });

      await notifyRole(
        nextLevel.requiredRole,
        `${module} Auto-Forwarded — Level ${nextLevel.levelNumber}`,
        `${module} #${referenceId} was auto-forwarded from Level ${approval.level.levelNumber} (deadline expired). Now at Level ${nextLevel.levelNumber}.`
      );

      sseService.broadcast(SSE_EVENTS.APPROVAL_AUTO_FORWARDED, {
        module,
        referenceId,
        fromLevel: approval.level.levelNumber,
        toLevel: nextLevel.levelNumber,
      });

      forwarded++;
    } else {
      // Last level expired — mark as auto-expired, notify
      await notifyRole(
        'Super Admin',
        `${module} Approval Expired`,
        `${module} #${referenceId} expired at the final approval level (Level ${approval.level.levelNumber}). Manual intervention required.`
      );
    }

    await createAuditEntry(
      null,
      `APPROVAL_AUTO_FORWARDED: ${module}#${referenceId} from L${approval.level.levelNumber}`,
      'APPROVAL'
    );
  }

  if (forwarded > 0) {
    logger.info(`Scheduler: auto-forwarded ${forwarded} expired approval(s)`);
  }

  return forwarded;
}

// ─── Get Approval Chain Status ──────────────────────────────────────────────
export async function getApprovalChainStatus(
  module: string,
  referenceId: number,
): Promise<{
  levels: Array<{
    levelNumber: number;
    requiredRole: string;
    timeLimitHours: number;
    status: string;
    approverId: number | null;
    approverName: string | null;
    comments: string | null;
    actionAt: Date | null;
    deadline: Date | null;
    createdAt: Date;
  }>;
  currentLevel: number;
  totalLevels: number;
  isComplete: boolean;
  isRejected: boolean;
}> {
  const allLevels = await prisma.approvalLevel.findMany({
    where: { module },
    orderBy: { levelNumber: 'asc' },
  });

  const approvals = await prisma.requestApproval.findMany({
    where: { module, referenceId },
    include: {
      level: true,
      approver: { select: { id: true, fullName: true } },
    },
    orderBy: { createdAt: 'asc' },
  });

  const levels = allLevels.map((level) => {
    const approval = approvals.find((a) => a.levelId === level.id);
    return {
      levelNumber: level.levelNumber,
      requiredRole: level.requiredRole,
      timeLimitHours: level.timeLimitHours,
      status: approval?.status || 'NOT_STARTED',
      approverId: approval?.approverId || null,
      approverName: approval?.approver?.fullName || null,
      comments: approval?.comments || null,
      actionAt: approval?.actionAt || null,
      deadline: approval?.deadline || null,
      createdAt: approval?.createdAt || level.createdAt,
    };
  });

  const pendingLevel = levels.find((l) => l.status === 'PENDING');
  const currentLevel = pendingLevel ? pendingLevel.levelNumber : allLevels.length;
  const isComplete = approvals.length > 0 && approvals.every((a) => a.status === 'APPROVED' || a.status === 'AUTO_FORWARDED');
  const isRejected = approvals.some((a) => a.status === 'REJECTED');

  return {
    levels,
    currentLevel,
    totalLevels: allLevels.length,
    isComplete: isComplete && approvals.some((a) => a.status === 'APPROVED'),
    isRejected,
  };
}
