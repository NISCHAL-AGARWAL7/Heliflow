// ============================================================
// controllers/signature.controller.ts — E-Signature CRUD + Document Signing
// ============================================================
import { Response } from 'express';
import { prisma } from '../utils/prisma';
import { AuthRequest } from '../types';
import { sendSuccess, sendError } from '../utils/response';
import { logger } from '../utils/logger';

// ─── List user's saved signatures ──────────────────────────────────────────
export async function listSignatures(req: AuthRequest, res: Response): Promise<void> {
  try {
    const userId = req.user!.id;

    const signatures = await prisma.signature.findMany({
      where: { userId },
      orderBy: { createdAt: 'desc' },
      select: {
        id: true,
        name: true,
        dataUrl: true,
        type: true,
        isDefault: true,
        createdAt: true,
      },
    });

    sendSuccess(res, signatures);
  } catch (err) {
    logger.error('Failed to list signatures:', err);
    sendError(res, 'Failed to list signatures', 'SERVER_ERROR', 500);
  }
}

// ─── Create (save) a new signature ─────────────────────────────────────────
export async function createSignature(req: AuthRequest, res: Response): Promise<void> {
  try {
    const userId = req.user!.id;
    const { name, dataUrl, type } = req.body;

    if (!name || !dataUrl) {
      sendError(res, 'Name and dataUrl are required', 'VALIDATION_ERROR');
      return;
    }

    if (!['drawn', 'uploaded'].includes(type || 'drawn')) {
      sendError(res, 'Type must be "drawn" or "uploaded"', 'VALIDATION_ERROR');
      return;
    }

    // Check max signatures per user (limit to 10)
    const count = await prisma.signature.count({ where: { userId } });
    if (count >= 10) {
      sendError(res, 'Maximum 10 signatures allowed. Delete an existing one first.', 'LIMIT_EXCEEDED');
      return;
    }

    const signature = await prisma.signature.create({
      data: {
        userId,
        name: name.trim(),
        dataUrl,
        type: type || 'drawn',
      },
      select: {
        id: true,
        name: true,
        dataUrl: true,
        type: true,
        isDefault: true,
        createdAt: true,
      },
    });

    logger.info(`Signature created: id=${signature.id} by user=${userId}`);
    sendSuccess(res, signature, 'Signature saved successfully', 201);
  } catch (err) {
    logger.error('Failed to create signature:', err);
    sendError(res, 'Failed to save signature', 'SERVER_ERROR', 500);
  }
}

// ─── Delete a saved signature ──────────────────────────────────────────────
export async function deleteSignature(req: AuthRequest, res: Response): Promise<void> {
  try {
    const userId = req.user!.id;
    const signatureId = parseInt(req.params.id);

    if (isNaN(signatureId)) {
      sendError(res, 'Invalid signature ID', 'VALIDATION_ERROR');
      return;
    }

    // Verify ownership
    const signature = await prisma.signature.findFirst({
      where: { id: signatureId, userId },
    });

    if (!signature) {
      sendError(res, 'Signature not found', 'NOT_FOUND', 404);
      return;
    }

    // Delete associated document signatures first
    await prisma.documentSignature.deleteMany({
      where: { signatureId },
    });

    await prisma.signature.delete({ where: { id: signatureId } });

    logger.info(`Signature deleted: id=${signatureId} by user=${userId}`);
    sendSuccess(res, null, 'Signature deleted');
  } catch (err) {
    logger.error('Failed to delete signature:', err);
    sendError(res, 'Failed to delete signature', 'SERVER_ERROR', 500);
  }
}

// ─── Set a signature as default ────────────────────────────────────────────
export async function setDefaultSignature(req: AuthRequest, res: Response): Promise<void> {
  try {
    const userId = req.user!.id;
    const signatureId = parseInt(req.params.id);

    if (isNaN(signatureId)) {
      sendError(res, 'Invalid signature ID', 'VALIDATION_ERROR');
      return;
    }

    // Verify ownership
    const signature = await prisma.signature.findFirst({
      where: { id: signatureId, userId },
    });

    if (!signature) {
      sendError(res, 'Signature not found', 'NOT_FOUND', 404);
      return;
    }

    // Unset all defaults for this user, then set the selected one
    await prisma.$transaction([
      prisma.signature.updateMany({
        where: { userId, isDefault: true },
        data: { isDefault: false },
      }),
      prisma.signature.update({
        where: { id: signatureId },
        data: { isDefault: true },
      }),
    ]);

    logger.info(`Default signature set: id=${signatureId} by user=${userId}`);
    sendSuccess(res, null, 'Default signature updated');
  } catch (err) {
    logger.error('Failed to set default signature:', err);
    sendError(res, 'Failed to update default signature', 'SERVER_ERROR', 500);
  }
}

// ─── Sign a document ───────────────────────────────────────────────────────
export async function signDocument(req: AuthRequest, res: Response): Promise<void> {
  try {
    const userId = req.user!.id;
    const { signatureId, module, referenceId, comments } = req.body;

    if (!signatureId || !module || !referenceId) {
      sendError(res, 'signatureId, module, and referenceId are required', 'VALIDATION_ERROR');
      return;
    }

    const validModules = ['PURCHASE_ORDER', 'INVOICE', 'QUOTATION', 'RFQ'];
    if (!validModules.includes(module)) {
      sendError(res, `Module must be one of: ${validModules.join(', ')}`, 'VALIDATION_ERROR');
      return;
    }

    // Verify signature ownership
    const signature = await prisma.signature.findFirst({
      where: { id: signatureId, userId },
    });

    if (!signature) {
      sendError(res, 'Signature not found', 'NOT_FOUND', 404);
      return;
    }

    // Check if already signed
    const existing = await prisma.documentSignature.findUnique({
      where: {
        module_referenceId_signedById: {
          module,
          referenceId,
          signedById: userId,
        },
      },
    });

    if (existing) {
      sendError(res, 'You have already signed this document', 'DUPLICATE');
      return;
    }

    const docSig = await prisma.documentSignature.create({
      data: {
        signatureId,
        module,
        referenceId,
        signedById: userId,
        comments: comments?.trim() || null,
      },
      include: {
        signature: { select: { name: true, type: true } },
        signedBy: { select: { fullName: true } },
      },
    });

    logger.info(`Document signed: ${module}#${referenceId} by user=${userId}`);
    sendSuccess(res, docSig, 'Document signed successfully', 201);
  } catch (err) {
    logger.error('Failed to sign document:', err);
    sendError(res, 'Failed to sign document', 'SERVER_ERROR', 500);
  }
}

// ─── Get signatures on a document ──────────────────────────────────────────
export async function getDocumentSignatures(req: AuthRequest, res: Response): Promise<void> {
  try {
    const { module, referenceId } = req.params;

    if (!module || !referenceId) {
      sendError(res, 'Module and referenceId are required', 'VALIDATION_ERROR');
      return;
    }

    const signatures = await prisma.documentSignature.findMany({
      where: {
        module,
        referenceId: parseInt(referenceId),
      },
      include: {
        signature: { select: { name: true, dataUrl: true, type: true } },
        signedBy: { select: { fullName: true, email: true } },
      },
      orderBy: { signedAt: 'desc' },
    });

    sendSuccess(res, signatures);
  } catch (err) {
    logger.error('Failed to get document signatures:', err);
    sendError(res, 'Failed to get document signatures', 'SERVER_ERROR', 500);
  }
}
