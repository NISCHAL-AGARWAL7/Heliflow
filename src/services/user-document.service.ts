import path from 'path';
import { v4 as uuidv4 } from 'uuid';
import { prisma } from '../utils/prisma';
import { uploadBufferToCloudinary } from './cloudinary.service';

export const USER_REQUIRED_DOCUMENTS = [
  'Aadhaar Card',
  'PAN Card',
  'Offer Letter',
] as const;

export const USER_DOCUMENT_FILE_FIELDS = {
  aadhaar: 'Aadhaar Card',
  pan: 'PAN Card',
  offerLetter: 'Offer Letter',
} as const;

export type UserDocumentFileField = keyof typeof USER_DOCUMENT_FILE_FIELDS;

const ALLOWED_MIME_TYPES = new Set([
  'application/pdf',
  'image/jpeg',
  'image/png',
  'image/webp',
]);

const EXT_TO_MIME: Record<string, string> = {
  '.pdf': 'application/pdf',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.png': 'image/png',
  '.webp': 'image/webp',
};

export function isAllowedUserDocumentMime(mimeType: string): boolean {
  return ALLOWED_MIME_TYPES.has(mimeType);
}

function resolveDocumentMimeType(file: Express.Multer.File): string {
  if (isAllowedUserDocumentMime(file.mimetype)) return file.mimetype;
  const fromExt = EXT_TO_MIME[path.extname(file.originalname).toLowerCase()];
  if (fromExt) return fromExt;
  return file.mimetype;
}

export async function saveUserDocuments(params: {
  userId: number;
  uploadedById: number;
  files: Partial<Record<UserDocumentFileField, Express.Multer.File>>;
}): Promise<void> {
  for (const [field, documentType] of Object.entries(USER_DOCUMENT_FILE_FIELDS) as Array<
    [UserDocumentFileField, string]
  >) {
    const file = params.files[field];
    if (!file || file.size === 0) {
      throw new Error(`Missing required document: ${documentType}`);
    }

    const mimeType = resolveDocumentMimeType(file);
    if (!isAllowedUserDocumentMime(mimeType)) {
      throw new Error(`${documentType}: file type not supported. Use PDF, JPG, or PNG.`);
    }

    const ext = path.extname(file.originalname).toLowerCase() || '.bin';
    const publicId = `${Date.now()}-${uuidv4()}`;
    const fileName = `${publicId}${ext}`;
    const uploadResult = await uploadBufferToCloudinary({
      buffer: file.buffer,
      mimeType,
      folder: `heliflow/user-documents/${params.userId}`,
      publicId,
    });

    await prisma.$executeRaw`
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

export async function listUserDocuments(userId: number) {
  return prisma.$queryRaw<
    Array<{
      id: number;
      documentType: string;
      originalName: string;
      publicUrl: string;
      mimeType: string;
      fileSize: number;
      uploadedAt: Date;
    }>
  >`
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
