"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.listSignatures = listSignatures;
exports.createSignature = createSignature;
exports.deleteSignature = deleteSignature;
exports.setDefaultSignature = setDefaultSignature;
exports.signDocument = signDocument;
exports.getDocumentSignatures = getDocumentSignatures;
const prisma_1 = require("../utils/prisma");
const response_1 = require("../utils/response");
const logger_1 = require("../utils/logger");
// ─── List user's saved signatures ──────────────────────────────────────────
async function listSignatures(req, res) {
    try {
        const userId = req.user.id;
        const signatures = await prisma_1.prisma.signature.findMany({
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
        (0, response_1.sendSuccess)(res, signatures);
    }
    catch (err) {
        logger_1.logger.error('Failed to list signatures:', err);
        (0, response_1.sendError)(res, 'Failed to list signatures', 'SERVER_ERROR', 500);
    }
}
// ─── Create (save) a new signature ─────────────────────────────────────────
async function createSignature(req, res) {
    try {
        const userId = req.user.id;
        const { name, dataUrl, type } = req.body;
        if (!name || !dataUrl) {
            (0, response_1.sendError)(res, 'Name and dataUrl are required', 'VALIDATION_ERROR');
            return;
        }
        if (!['drawn', 'uploaded'].includes(type || 'drawn')) {
            (0, response_1.sendError)(res, 'Type must be "drawn" or "uploaded"', 'VALIDATION_ERROR');
            return;
        }
        // Check max signatures per user (limit to 10)
        const count = await prisma_1.prisma.signature.count({ where: { userId } });
        if (count >= 10) {
            (0, response_1.sendError)(res, 'Maximum 10 signatures allowed. Delete an existing one first.', 'LIMIT_EXCEEDED');
            return;
        }
        const signature = await prisma_1.prisma.signature.create({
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
        logger_1.logger.info(`Signature created: id=${signature.id} by user=${userId}`);
        (0, response_1.sendSuccess)(res, signature, 'Signature saved successfully', 201);
    }
    catch (err) {
        logger_1.logger.error('Failed to create signature:', err);
        (0, response_1.sendError)(res, 'Failed to save signature', 'SERVER_ERROR', 500);
    }
}
// ─── Delete a saved signature ──────────────────────────────────────────────
async function deleteSignature(req, res) {
    try {
        const userId = req.user.id;
        const signatureId = parseInt(req.params.id);
        if (isNaN(signatureId)) {
            (0, response_1.sendError)(res, 'Invalid signature ID', 'VALIDATION_ERROR');
            return;
        }
        // Verify ownership
        const signature = await prisma_1.prisma.signature.findFirst({
            where: { id: signatureId, userId },
        });
        if (!signature) {
            (0, response_1.sendError)(res, 'Signature not found', 'NOT_FOUND', 404);
            return;
        }
        // Delete associated document signatures first
        await prisma_1.prisma.documentSignature.deleteMany({
            where: { signatureId },
        });
        await prisma_1.prisma.signature.delete({ where: { id: signatureId } });
        logger_1.logger.info(`Signature deleted: id=${signatureId} by user=${userId}`);
        (0, response_1.sendSuccess)(res, null, 'Signature deleted');
    }
    catch (err) {
        logger_1.logger.error('Failed to delete signature:', err);
        (0, response_1.sendError)(res, 'Failed to delete signature', 'SERVER_ERROR', 500);
    }
}
// ─── Set a signature as default ────────────────────────────────────────────
async function setDefaultSignature(req, res) {
    try {
        const userId = req.user.id;
        const signatureId = parseInt(req.params.id);
        if (isNaN(signatureId)) {
            (0, response_1.sendError)(res, 'Invalid signature ID', 'VALIDATION_ERROR');
            return;
        }
        // Verify ownership
        const signature = await prisma_1.prisma.signature.findFirst({
            where: { id: signatureId, userId },
        });
        if (!signature) {
            (0, response_1.sendError)(res, 'Signature not found', 'NOT_FOUND', 404);
            return;
        }
        // Unset all defaults for this user, then set the selected one
        await prisma_1.prisma.$transaction([
            prisma_1.prisma.signature.updateMany({
                where: { userId, isDefault: true },
                data: { isDefault: false },
            }),
            prisma_1.prisma.signature.update({
                where: { id: signatureId },
                data: { isDefault: true },
            }),
        ]);
        logger_1.logger.info(`Default signature set: id=${signatureId} by user=${userId}`);
        (0, response_1.sendSuccess)(res, null, 'Default signature updated');
    }
    catch (err) {
        logger_1.logger.error('Failed to set default signature:', err);
        (0, response_1.sendError)(res, 'Failed to update default signature', 'SERVER_ERROR', 500);
    }
}
// ─── Sign a document ───────────────────────────────────────────────────────
async function signDocument(req, res) {
    try {
        const userId = req.user.id;
        const { signatureId, module, referenceId, comments } = req.body;
        if (!signatureId || !module || !referenceId) {
            (0, response_1.sendError)(res, 'signatureId, module, and referenceId are required', 'VALIDATION_ERROR');
            return;
        }
        const validModules = ['PURCHASE_ORDER', 'INVOICE', 'QUOTATION', 'RFQ'];
        if (!validModules.includes(module)) {
            (0, response_1.sendError)(res, `Module must be one of: ${validModules.join(', ')}`, 'VALIDATION_ERROR');
            return;
        }
        // Verify signature ownership
        const signature = await prisma_1.prisma.signature.findFirst({
            where: { id: signatureId, userId },
        });
        if (!signature) {
            (0, response_1.sendError)(res, 'Signature not found', 'NOT_FOUND', 404);
            return;
        }
        // Check if already signed
        const existing = await prisma_1.prisma.documentSignature.findUnique({
            where: {
                module_referenceId_signedById: {
                    module,
                    referenceId,
                    signedById: userId,
                },
            },
        });
        if (existing) {
            (0, response_1.sendError)(res, 'You have already signed this document', 'DUPLICATE');
            return;
        }
        const docSig = await prisma_1.prisma.documentSignature.create({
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
        logger_1.logger.info(`Document signed: ${module}#${referenceId} by user=${userId}`);
        (0, response_1.sendSuccess)(res, docSig, 'Document signed successfully', 201);
    }
    catch (err) {
        logger_1.logger.error('Failed to sign document:', err);
        (0, response_1.sendError)(res, 'Failed to sign document', 'SERVER_ERROR', 500);
    }
}
// ─── Get signatures on a document ──────────────────────────────────────────
async function getDocumentSignatures(req, res) {
    try {
        const { module, referenceId } = req.params;
        if (!module || !referenceId) {
            (0, response_1.sendError)(res, 'Module and referenceId are required', 'VALIDATION_ERROR');
            return;
        }
        const signatures = await prisma_1.prisma.documentSignature.findMany({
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
        (0, response_1.sendSuccess)(res, signatures);
    }
    catch (err) {
        logger_1.logger.error('Failed to get document signatures:', err);
        (0, response_1.sendError)(res, 'Failed to get document signatures', 'SERVER_ERROR', 500);
    }
}
//# sourceMappingURL=signature.controller.js.map