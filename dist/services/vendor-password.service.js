"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.PASSWORD_SETUP_EXPIRY_HOURS = void 0;
exports.buildPasswordSetupLink = buildPasswordSetupLink;
exports.getPasswordSetupExpiry = getPasswordSetupExpiry;
exports.issueVendorPasswordSetup = issueVendorPasswordSetup;
exports.isPasswordSetupTokenValid = isPasswordSetupTokenValid;
const uuid_1 = require("uuid");
const prisma_1 = require("../utils/prisma");
const email_service_1 = require("./email.service");
const VENDOR_PORTAL = process.env.VENDOR_PORTAL_URL || 'http://localhost:5173';
exports.PASSWORD_SETUP_EXPIRY_HOURS = 72;
function buildPasswordSetupLink(token) {
    return `${VENDOR_PORTAL}/set-password?token=${encodeURIComponent(token)}`;
}
function getPasswordSetupExpiry() {
    const d = new Date();
    d.setHours(d.getHours() + exports.PASSWORD_SETUP_EXPIRY_HOURS);
    return d;
}
async function issueVendorPasswordSetup(vendorId) {
    const vendor = await prisma_1.prisma.vendor.findUnique({ where: { id: vendorId } });
    if (!vendor)
        return { ok: false, error: 'Vendor not found' };
    if (!vendor.isActive || (vendor.status !== 'ACTIVE' && vendor.status !== 'APPROVED')) {
        return { ok: false, error: 'Vendor must be approved and active' };
    }
    const token = (0, uuid_1.v4)();
    const expiresAt = getPasswordSetupExpiry();
    await prisma_1.prisma.vendor.update({
        where: { id: vendorId },
        data: {
            passwordSetupToken: token,
            passwordSetupTokenExpiresAt: expiresAt,
        },
    });
    const setupLink = buildPasswordSetupLink(token);
    const emailResult = await (0, email_service_1.sendVendorPasswordSetupEmail)({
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
function isPasswordSetupTokenValid(vendor) {
    if (!vendor.passwordSetupToken || !vendor.passwordSetupTokenExpiresAt)
        return false;
    return new Date() < vendor.passwordSetupTokenExpiresAt;
}
//# sourceMappingURL=vendor-password.service.js.map