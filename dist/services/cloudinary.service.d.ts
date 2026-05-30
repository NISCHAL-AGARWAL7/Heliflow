type CloudinaryUploadResult = {
    publicId: string;
    publicUrl: string;
    resourceType: string;
    format?: string;
    bytes: number;
};
export declare function uploadBufferToCloudinary(params: {
    buffer: Buffer;
    mimeType: string;
    folder: string;
    publicId: string;
}): Promise<CloudinaryUploadResult>;
export {};
//# sourceMappingURL=cloudinary.service.d.ts.map