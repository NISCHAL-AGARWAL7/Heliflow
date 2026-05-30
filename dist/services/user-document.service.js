"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.USER_DOCUMENT_FILE_FIELDS = exports.USER_REQUIRED_DOCUMENTS = void 0;
exports.isAllowedUserDocumentMime = isAllowedUserDocumentMime;
exports.saveUserDocuments = saveUserDocuments;
exports.listUserDocuments = listUserDocuments;
const path_1 = __importDefault(require("path"));
const uuid_1 = require("uuid");
const prisma_1 = require("../utils/prisma");
const cloudinary_service_1 = require("./cloudinary.service");
exports.USER_REQUIRED_DOCUMENTS = [
    'Aadhaar Card',
    'PAN Card',
    'Offer Letter',
];
exports.USER_DOCUMENT_FILE_FIELDS = {
    aadhaar: 'Aadhaar Card',
    pan: 'PAN Card',
    offerLetter: 'Offer Letter',
};
const ALLOWED_MIME_TYPES = new Set([
    'application/pdf',
    'image/jpeg',
    'image/png',
    'image/webp',
]);
const EXT_TO_MIME = {
    '.pdf': 'application/pdf',
    '.jpg': 'image/jpeg',
    '.jpeg': 'image/jpeg',
    '.png': 'image/png',
    '.webp': 'image/webp',
};
function isAllowedUserDocumentMime(mimeType) {
    return ALLOWED_MIME_TYPES.has(mimeType);
}
function resolveDocumentMimeType(file) {
    if (isAllowedUserDocumentMime(file.mimetype))
        return file.mimetype;
    const fromExt = EXT_TO_MIME[path_1.default.extname(file.originalname).toLowerCase()];
    if (fromExt)
        return fromExt;
    return file.mimetype;
}
async function saveUserDocuments(params) {
    for (const [field, documentType] of Object.entries(exports.USER_DOCUMENT_FILE_FIELDS)) {
        const file = params.files[field];
        if (!file || file.size === 0) {
            throw new Error(`Missing required document: ${documentType}`);
        }
        const mimeType = resolveDocumentMimeType(file);
        if (!isAllowedUserDocumentMime(mimeType)) {
            throw new Error(`${documentType}: file type not supported. Use PDF, JPG, or PNG.`);
        }
        const ext = path_1.default.extname(file.originalname).toLowerCase() || '.bin';
        const publicId = `${Date.now()}-${(0, uuid_1.v4)()}`;
        const fileName = `${publicId}${ext}`;
        const uploadResult = await (0, cloudinary_service_1.uploadBufferToCloudinary)({
            buffer: file.buffer,
            mimeType,
            folder: `heliflow/user-documents/${params.userId}`,
            publicId,
        });
        await prisma_1.prisma.$executeRaw `
      INSERT INTO "user_documents" (
        "user_id", "document_type", "original_name", "file_name", "storage_path",
        "public_url", "mime_type", "file_size", "uploaded_by_id", "updated_at"
      )
      VALUES (
        ${params.userId}, ${documentType}, ${file.originalname}, ${fileName}, ${uploadResult.publicId},
        ${uploadResult.publicUrl}, ${mimeType}, ${uploadResult.bytes || file.size},
        ${params.uploadedById}, ${new Date()}
      )
    `;
    }
}
async function listUserDocuments(userId) {
    return prisma_1.prisma.$queryRaw `
    SELECT
      "id",
      "document_type" AS "documentType",
      "original_name" AS "originalName",
      "public_url" AS "publicUrl",
      "mime_type" AS "mimeType",
      "file_size" AS "fileSize",
      "uploaded_at" AS "uploadedAt"
    FROM "user_documents"
    WHERE "user_id" = ${userId}
    ORDER BY "uploaded_at" DESC
  `;
}
//# sourceMappingURL=user-document.service.js.map