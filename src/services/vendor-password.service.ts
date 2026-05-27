import { v4 as uuidv4 } from 'uuid';
import { prisma } from '../utils/prisma';
import { sendVendorPasswordSetupEmail } from './email.service';

const VENDOR_PORTAL = process.env.VENDOR_PORTAL_URL || 'http://localhost:5173';
export const PASSWORD_SETUP_EXPIRY_HOURS = 72;

export function buildPasswordSetupLink(token: string): string {
  return `${VENDOR_PORTAL}/set-password?token=${encodeURIComponent(token)}`;
}

export function getPasswordSetupExpiry(): Date {
  const d = new Date();
  d.setHours(d.getHours() + PASSWORD_SETUP_EXPIRY_HOURS);
  return d;
}

export async function issueVendorPasswordSetup(vendorId: number): Promise<{
  ok: boolean;
  error?: string;
  email?: string;
}> {
  const vendor = await prisma.vendor.findUnique({ where: { id: vendorId } });
  if (!vendor) return { ok: false, error: 'Vendor not found' };
  if (!vendor.isActive || (vendor.status !== 'ACTIVE' && vendor.status !== 'APPROVED')) {
    return { ok: false, error: 'Vendor must be approved and active' };
  }

  const token = uuidv4();
  const expiresAt = getPasswordSetupExpiry();

  await prisma.vendor.update({
    where: { id: vendorId },
    data: {
      passwordSetupToken: token,
      passwordSetupTokenExpiresAt: expiresAt,
    },
  });

  const setupLink = buildPasswordSetupLink(token);
  const emailResult = await sendVendorPasswordSetupEmail({
    vendorEmail: vendor.email,
    vendorName: vendor.name,
    setupLink,
    expiresAt,
  });

  if (!emailResult?.ok) {
    return { ok: false, error: emailResult?.error || 'Failed to send email', email: vendor.email };
  }

  return { ok: true, email: vendor.email };
}

export function isPasswordSetupTokenValid(vendor: {
  passwordSetupToken: string | null;
  passwordSetupTokenExpiresAt: Date | null;
}): boolean {
  if (!vendor.passwordSetupToken || !vendor.passwordSetupTokenExpiresAt) return false;
  return new Date() < vendor.passwordSetupTokenExpiresAt;
}
