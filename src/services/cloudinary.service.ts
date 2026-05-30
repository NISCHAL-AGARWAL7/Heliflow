import crypto from 'crypto';
import axios, { AxiosError } from 'axios';

type CloudinaryUploadResult = {
  publicId: string;
  publicUrl: string;
  resourceType: string;
  format?: string;
  bytes: number;
};

function requireCloudinaryConfig() {
  const cloudName = process.env.CLOUDINARY_CLOUD_NAME;
  const apiKey = process.env.CLOUDINARY_API_KEY;
  const apiSecret = process.env.CLOUDINARY_API_SECRET;

  if (!cloudName || !apiKey || !apiSecret) {
    throw new Error('Cloudinary is not configured. Set CLOUDINARY_CLOUD_NAME, CLOUDINARY_API_KEY, and CLOUDINARY_API_SECRET.');
  }

  return { cloudName, apiKey, apiSecret };
}

function signParams(params: Record<string, string | number>, apiSecret: string): string {
  const payload = Object.keys(params)
    .sort()
    .map((key) => `${key}=${params[key]}`)
    .join('&');

  return crypto.createHash('sha1').update(`${payload}${apiSecret}`).digest('hex');
}

export async function uploadBufferToCloudinary(params: {
  buffer: Buffer;
  mimeType: string;
  folder: string;
  publicId: string;
}): Promise<CloudinaryUploadResult> {
  const { cloudName, apiKey, apiSecret } = requireCloudinaryConfig();
  const timestamp = Math.floor(Date.now() / 1000);
  const uploadParams = {
    folder: params.folder,
    public_id: params.publicId,
    timestamp,
  };
  const signature = signParams(uploadParams, apiSecret);
  const dataUri = `data:${params.mimeType};base64,${params.buffer.toString('base64')}`;

  const body = new URLSearchParams({
    file: dataUri,
    api_key: apiKey,
    signature,
    folder: uploadParams.folder,
    public_id: uploadParams.public_id,
    timestamp: String(timestamp),
  });

  try {
    const response = await axios.post(
      `https://api.cloudinary.com/v1_1/${cloudName}/auto/upload`,
      body,
      { headers: { 'Content-Type': 'application/x-www-form-urlencoded' } }
    );

    return {
      publicId: response.data.public_id,
      publicUrl: response.data.secure_url,
      resourceType: response.data.resource_type,
      format: response.data.format,
      bytes: response.data.bytes,
    };
  } catch (error) {
    if (axios.isAxiosError(error) && error.response) {
      const details = error.response.data?.error?.message || error.response.statusText || 'Unknown Cloudinary error';
      throw new Error(`Cloudinary upload failed (${error.response.status}): ${details}`);
    }
    throw error instanceof Error ? error : new Error('Cloudinary upload failed with an unknown error');
  }
}
