export declare const USER_REQUIRED_DOCUMENTS: readonly ["Aadhaar Card", "PAN Card", "Offer Letter"];
export declare const USER_DOCUMENT_FILE_FIELDS: {
    readonly aadhaar: "Aadhaar Card";
    readonly pan: "PAN Card";
    readonly offerLetter: "Offer Letter";
};
export type UserDocumentFileField = keyof typeof USER_DOCUMENT_FILE_FIELDS;
export declare function isAllowedUserDocumentMime(mimeType: string): boolean;
export declare function saveUserDocuments(params: {
    userId: number;
    uploadedById: number;
    files: Partial<Record<UserDocumentFileField, Express.Multer.File>>;
}): Promise<void>;
export declare function listUserDocuments(userId: number): Promise<{
    id: number;
    documentType: string;
    originalName: string;
    publicUrl: string;
    mimeType: string;
    fileSize: number;
    uploadedAt: Date;
}[]>;
//# sourceMappingURL=user-document.service.d.ts.map