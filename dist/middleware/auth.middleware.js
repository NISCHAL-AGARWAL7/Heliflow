"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.authenticateUser = authenticateUser;
exports.authenticateVendor = authenticateVendor;
exports.requireRole = requireRole;
exports.authenticateMagicLink = authenticateMagicLink;
exports.generateUserToken = generateUserToken;
exports.generateVendorToken = generateVendorToken;
const jsonwebtoken_1 = __importDefault(require("jsonwebtoken"));
const prisma_1 = require("../utils/prisma");
const response_1 = require("../utils/response");
const db_errors_1 = require("../utils/db-errors");
// ─── Internal User Auth ─────────────────────────────────────────────────────
async function authenticateUser(req, res, next) {
    const authHeader = req.headers.authorization;
    if (!authHeader?.startsWith('Bearer ')) {
        (0, response_1.sendError)(res, 'Authorization token required', 'UNAUTHORIZED', 401);
        return;
    }
    const token = authHeader.split(' ')[1];
    try {
        const payload = jsonwebtoken_1.default.verify(token, process.env.JWT_SECRET);
        if (payload.type !== 'user') {
            (0, response_1.sendError)(res, 'Invalid token type', 'UNAUTHORIZED', 401);
            return;
        }
        // Check session validity
        const session = await prisma_1.prisma.session.findUnique({ where: { token } });
        if (!session || session.expiresAt < new Date()) {
            (0, response_1.sendError)(res, 'Session expired', 'SESSION_EXPIRED', 401);
            return;
        }
        const user = await prisma_1.prisma.user.findUnique({
            where: { id: payload.sub },
            include: { userRoles: { include: { role: true } } },
        });
        if (!user || !user.isActive) {
            (0, response_1.sendError)(res, 'User not found or inactive', 'UNAUTHORIZED', 401);
            return;
        }
        req.user = {
            id: user.id,
            username: user.username,
            email: user.email,
            fullName: user.fullName,
            companyCode: user.companyCode,
            roles: user.userRoles.map((ur) => ur.role.roleName),
        };
        next();
    }
    catch (err) {
        if ((0, db_errors_1.isDatabaseConnectionError)(err)) {
            (0, response_1.sendError)(res, (0, db_errors_1.databaseUnavailableMessage)(), 'DATABASE_UNAVAILABLE', 503);
            return;
        }
        (0, response_1.sendError)(res, 'Invalid or expired token', 'UNAUTHORIZED', 401);
    }
}
// ─── Vendor Auth ─────────────────────────────────────────────────────────────
async function authenticateVendor(req, res, next) {
    const authHeader = req.headers.authorization;
    if (!authHeader?.startsWith('Bearer ')) {
        (0, response_1.sendError)(res, 'Authorization token required', 'UNAUTHORIZED', 401);
        return;
    }
    const token = authHeader.split(' ')[1];
    try {
        const payload = jsonwebtoken_1.default.verify(token, process.env.VENDOR_JWT_SECRET);
        if (payload.type !== 'vendor') {
            (0, response_1.sendError)(res, 'Invalid token type', 'UNAUTHORIZED', 401);
            return;
        }
        const vendor = await prisma_1.prisma.vendor.findUnique({ where: { id: payload.sub } });
        if (!vendor || !vendor.isActive) {
            (0, response_1.sendError)(res, 'Vendor not found or inactive', 'UNAUTHORIZED', 401);
            return;
        }
        req.vendor = { id: vendor.id, email: vendor.email, name: vendor.name };
        next();
    }
    catch (err) {
        if ((0, db_errors_1.isDatabaseConnectionError)(err)) {
            (0, response_1.sendError)(res, (0, db_errors_1.databaseUnavailableMessage)(), 'DATABASE_UNAVAILABLE', 503);
            return;
        }
        (0, response_1.sendError)(res, 'Invalid or expired token', 'UNAUTHORIZED', 401);
    }
}
// UI role names (seed) + API guard names — both must pass requireRole()
const ROLE_ALIASES = {
    admin: ['admin', 'Super Admin', 'Administrator'],
    'Super Admin': ['Super Admin', 'admin'],
    Administrator: ['Administrator', 'admin'],
    purchase_clerk: ['purchase_clerk', 'Procurement Manager'],
    'Procurement Manager': ['Procurement Manager', 'purchase_clerk', 'Manager'],
    finance_approver: ['finance_approver', 'Finance Approver', 'Finance Manager'],
    'Finance Approver': ['Finance Approver', 'finance_approver'],
};
// ─── Role Guard ───────────────────────────────────────────────────────────────
function requireRole(...roles) {
    return (req, res, next) => {
        if (!req.user) {
            (0, response_1.sendError)(res, 'Unauthorized', 'UNAUTHORIZED', 401);
            return;
        }
        const allowed = new Set(roles.flatMap((r) => [r, ...(ROLE_ALIASES[r] || [])]));
        const hasRole = req.user.roles.some((r) => allowed.has(r));
        if (!hasRole) {
            (0, response_1.sendError)(res, 'Insufficient permissions', 'FORBIDDEN', 403);
            return;
        }
        next();
    };
}
// ─── Magic Link Auth (vendor auto-login via token) ───────────────────────────
async function authenticateMagicLink(req, res, next) {
    const token = req.query.token;
    if (!token) {
        (0, response_1.sendError)(res, 'Magic link token required', 'UNAUTHORIZED', 401);
        return;
    }
    try {
        const payload = jsonwebtoken_1.default.verify(token, process.env.VENDOR_JWT_SECRET);
        const vendor = await prisma_1.prisma.vendor.findUnique({ where: { id: payload.sub } });
        if (!vendor || !vendor.isActive) {
            (0, response_1.sendError)(res, 'Invalid magic link', 'UNAUTHORIZED', 401);
            return;
        }
        req.vendor = { id: vendor.id, email: vendor.email, name: vendor.name };
        next();
    }
    catch (err) {
        if ((0, db_errors_1.isDatabaseConnectionError)(err)) {
            (0, response_1.sendError)(res, (0, db_errors_1.databaseUnavailableMessage)(), 'DATABASE_UNAVAILABLE', 503);
            return;
        }
        (0, response_1.sendError)(res, 'Invalid or expired magic link', 'LINK_EXPIRED', 401);
    }
}
function generateUserToken(userId, roles) {
    const expiresIn = (process.env.JWT_EXPIRES_IN || '7d');
    return jsonwebtoken_1.default.sign({ sub: userId, type: 'user', roles }, process.env.JWT_SECRET, { expiresIn });
}
function generateVendorToken(vendorId, rfqId) {
    const expiresIn = (process.env.VENDOR_JWT_EXPIRES_IN || '24h');
    return jsonwebtoken_1.default.sign({ sub: vendorId, type: 'vendor', rfqId }, process.env.VENDOR_JWT_SECRET, { expiresIn });
}
//# sourceMappingURL=auth.middleware.js.map