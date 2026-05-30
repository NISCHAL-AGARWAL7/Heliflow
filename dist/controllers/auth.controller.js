"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.userLogin = userLogin;
exports.userLogout = userLogout;
exports.getMe = getMe;
exports.getMyProfileDocuments = getMyProfileDocuments;
exports.updateMyProfile = updateMyProfile;
exports.userChangePassword = userChangePassword;
exports.userRegister = userRegister;
exports.seedDemoUsers = seedDemoUsers;
const bcryptjs_1 = __importDefault(require("bcryptjs"));
const prisma_1 = require("../utils/prisma");
const response_1 = require("../utils/response");
const validators_1 = require("../validators");
const user_document_service_1 = require("../services/user-document.service");
const auth_middleware_1 = require("../middleware/auth.middleware");
const audit_middleware_1 = require("../middleware/audit.middleware");
const logger_1 = require("../utils/logger");
const user_permissions_1 = require("../utils/user-permissions");
// ─── Helper: format user for frontend AuthResponse ──────────────────────────
async function formatUserResponse(user, roles, token) {
    const permissions = await (0, user_permissions_1.getMergedPermissionsForUser)(user.id, roles);
    return {
        user: {
            id: user.id,
            username: user.username,
            email: user.email,
            fullName: user.fullName,
            companyCode: user.companyCode,
            department: user.department || undefined,
            phone: user.phone || undefined,
            isActive: user.isActive,
            lastLoginAt: user.lastLoginAt?.toISOString() || undefined,
            createdAt: user.createdAt.toISOString(),
        },
        token,
        roles,
        permissions,
    };
}
// ─── Login ──────────────────────────────────────────────────────────────────
async function userLogin(req, res) {
    const parsed = (0, validators_1.validate)(validators_1.loginSchema, req.body);
    if (!parsed.ok) {
        (0, response_1.sendError)(res, parsed.errors, 'VALIDATION_ERROR');
        return;
    }
    const data = parsed.data;
    // Look up by username (frontend sends username, not email)
    const user = await prisma_1.prisma.user.findUnique({
        where: { username: data.username },
        include: { userRoles: { include: { role: true } } },
    });
    if (!user || !user.isActive) {
        (0, response_1.sendError)(res, 'Invalid username or password', 'INVALID_CREDENTIALS', 401);
        return;
    }
    const valid = await bcryptjs_1.default.compare(data.password, user.passwordHash);
    if (!valid) {
        (0, response_1.sendError)(res, 'Invalid username or password', 'INVALID_CREDENTIALS', 401);
        return;
    }
    const roles = user.userRoles.map((ur) => ur.role.roleName);
    const token = (0, auth_middleware_1.generateUserToken)(user.id, roles);
    // Store session
    await prisma_1.prisma.session.create({
        data: {
            userId: user.id,
            token,
            expiresAt: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000),
        },
    });
    await prisma_1.prisma.user.update({ where: { id: user.id }, data: { lastLoginAt: new Date() } });
    await (0, audit_middleware_1.createAuditEntry)(user.id, 'USER_LOGIN', 'AUTH');
    // Return { user, token, roles } directly — frontend expects this exact shape
    res.json(await formatUserResponse(user, roles, token));
}
// ─── Logout ─────────────────────────────────────────────────────────────────
async function userLogout(req, res) {
    const token = req.headers.authorization?.split(' ')[1];
    if (token) {
        await prisma_1.prisma.session.deleteMany({ where: { token } });
    }
    if (req.user)
        await (0, audit_middleware_1.createAuditEntry)(req.user.id, 'USER_LOGOUT', 'AUTH');
    (0, response_1.sendSuccess)(res, null, 'Logged out successfully');
}
// ─── Get Current User ───────────────────────────────────────────────────────
async function getMe(req, res) {
    const user = await prisma_1.prisma.user.findUnique({
        where: { id: req.user.id },
        include: { userRoles: { include: { role: true } } },
    });
    if (!user) {
        (0, response_1.sendError)(res, 'User not found', 'NOT_FOUND', 404);
        return;
    }
    const roles = user.userRoles.map((ur) => ur.role.roleName);
    const token = req.headers.authorization?.split(' ')[1] || '';
    // Return { user, token, roles } — same shape as login response
    res.json(await formatUserResponse(user, roles, token));
}
// ─── My Profile — documents ─────────────────────────────────────────────────
async function getMyProfileDocuments(req, res) {
    const documents = await (0, user_document_service_1.listUserDocuments)(req.user.id);
    (0, response_1.sendSuccess)(res, { documents });
}
// ─── My Profile — update limited fields ─────────────────────────────────────
async function updateMyProfile(req, res) {
    const parsed = (0, validators_1.validate)(validators_1.updateMyProfileSchema, req.body);
    if (!parsed.ok) {
        (0, response_1.sendError)(res, parsed.errors, 'VALIDATION_ERROR');
        return;
    }
    const data = parsed.data;
    const user = await prisma_1.prisma.user.update({
        where: { id: req.user.id },
        data: {
            ...(data.phone !== undefined && { phone: data.phone.trim() || null }),
            ...(data.department !== undefined && { department: data.department.trim() || null }),
        },
        include: { userRoles: { include: { role: true } } },
    });
    const roles = user.userRoles.map((ur) => ur.role.roleName);
    const token = req.headers.authorization?.split(' ')[1] || '';
    await (0, audit_middleware_1.createAuditEntry)(user.id, 'PROFILE_UPDATED', 'AUTH');
    res.json(await formatUserResponse(user, roles, token));
}
// ─── Change password (authenticated user) ───────────────────────────────────
async function userChangePassword(req, res) {
    const parsed = (0, validators_1.validate)(validators_1.userChangePasswordSchema, req.body);
    if (!parsed.ok) {
        (0, response_1.sendError)(res, parsed.errors, 'VALIDATION_ERROR');
        return;
    }
    const form = parsed.data;
    const user = await prisma_1.prisma.user.findUnique({ where: { id: req.user.id } });
    if (!user) {
        (0, response_1.sendError)(res, 'User not found', 'NOT_FOUND', 404);
        return;
    }
    const valid = await bcryptjs_1.default.compare(form.currentPassword, user.passwordHash);
    if (!valid) {
        (0, response_1.sendError)(res, 'Current password is incorrect', 'INVALID_CREDENTIALS', 401);
        return;
    }
    const passwordHash = await bcryptjs_1.default.hash(form.newPassword, 12);
    await prisma_1.prisma.user.update({ where: { id: user.id }, data: { passwordHash } });
    await (0, audit_middleware_1.createAuditEntry)(user.id, 'USER_PASSWORD_CHANGED', 'AUTH');
    (0, response_1.sendSuccess)(res, null, 'Password updated successfully');
}
// ─── Register ───────────────────────────────────────────────────────────────
async function userRegister(req, res) {
    const parsed = (0, validators_1.validate)(validators_1.registerSchema, req.body);
    if (!parsed.ok) {
        (0, response_1.sendError)(res, parsed.errors, 'VALIDATION_ERROR');
        return;
    }
    const data = parsed.data;
    // Check if username or email already exists
    const existing = await prisma_1.prisma.user.findFirst({
        where: { OR: [{ username: data.username }, { email: data.email }] },
    });
    if (existing) {
        (0, response_1.sendError)(res, 'Username or email already exists', 'DUPLICATE', 409);
        return;
    }
    // Find or create the role
    let role = await prisma_1.prisma.role.findUnique({ where: { roleName: data.roleName } });
    if (!role) {
        role = await prisma_1.prisma.role.create({ data: { roleName: data.roleName } });
    }
    const passwordHash = await bcryptjs_1.default.hash(data.password, 12);
    const user = await prisma_1.prisma.user.create({
        data: {
            username: data.username,
            email: data.email,
            passwordHash,
            fullName: data.fullName,
            companyCode: data.companyCode,
            department: data.department || null,
            phone: data.phone || null,
            userRoles: {
                create: { roleId: role.id },
            },
        },
        include: { userRoles: { include: { role: true } } },
    });
    const roles = user.userRoles.map((ur) => ur.role.roleName);
    const token = (0, auth_middleware_1.generateUserToken)(user.id, roles);
    // Store session
    await prisma_1.prisma.session.create({
        data: {
            userId: user.id,
            token,
            expiresAt: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000),
        },
    });
    await (0, audit_middleware_1.createAuditEntry)(user.id, 'USER_REGISTERED', 'AUTH');
    res.status(201).json(await formatUserResponse(user, roles, token));
}
// ─── Seed Demo Users ────────────────────────────────────────────────────────
async function seedDemoUsers(_req, res) {
    if (process.env.NODE_ENV === 'production') {
        (0, response_1.sendError)(res, 'Seeding not allowed in production', 'FORBIDDEN', 403);
        return;
    }
    const DEMO_ROLES = [
        { roleName: 'Super Admin', description: 'Full system access with all permissions enabled.', isSystem: true },
        { roleName: 'admin', description: 'API admin role (matches route guards).', isSystem: true },
        { roleName: 'purchase_clerk', description: 'Procurement clerk (matches route guards).', isSystem: false },
        { roleName: 'finance_approver', description: 'Finance approval (matches route guards).', isSystem: false },
        { roleName: 'finance_manager', description: 'Finance manager (invoice posting).', isSystem: false },
        { roleName: 'Procurement Manager', description: 'Procurement workflow management (UI).', isSystem: false },
        { roleName: 'Finance Approver', description: 'Financial review and approval authority (UI).', isSystem: false },
        { roleName: 'Vendor', description: 'Vendor portal access.', isSystem: false },
        { roleName: 'Administrator', description: 'System administration capabilities.', isSystem: true },
        { roleName: 'Manager', description: 'Department management with approval workflows.', isSystem: false },
        { roleName: 'Staff', description: 'Basic access for day-to-day activities.', isSystem: false },
    ];
    const DEMO_USERS = [
        { username: 'admin', email: 'admin@heliflow.com', password: 'admin123', fullName: 'System Administrator', companyCode: 'HFL', department: 'IT', phone: '+91-9876543210', roleName: 'Super Admin', apiRole: 'admin' },
        { username: 'procurement', email: 'procurement@heliflow.com', password: 'proc123', fullName: 'Procurement Manager', companyCode: 'HFL', department: 'Supply Chain', phone: '+91-9876543211', roleName: 'Procurement Manager', apiRole: 'purchase_clerk' },
        { username: 'finance', email: 'finance@heliflow.com', password: 'fin123', fullName: 'Finance Approver', companyCode: 'HFL', department: 'Finance', phone: '+91-9876543212', roleName: 'Finance Approver', apiRole: 'finance_approver' },
        { username: 'vendor1', email: 'vendor1@acmetech.com', password: 'vendor123', fullName: 'Acme Tech Solutions', companyCode: 'ACME', department: 'Sales', phone: '+91-8765432100', roleName: 'Vendor' },
        { username: 'vendor2', email: 'vendor2@globalsupply.com', password: 'vendor123', fullName: 'Global Supply Corp', companyCode: 'GSC', department: 'Business Development', phone: '+91-8765432101', roleName: 'Vendor' },
        { username: 'vendor3', email: 'vendor3@qualityparts.com', password: 'vendor123', fullName: 'Quality Parts Ltd', companyCode: 'QPL', department: 'Operations', phone: '+91-8765432102', roleName: 'Vendor' },
    ];
    const MODULES = [
        'Dashboard', 'RFQ', 'Quotations', 'Purchase Orders', 'Vendors',
        'Approvals', 'Documents', 'Notifications', 'Audit Trail',
        'User Management', 'Roles & Permissions', 'Approval Levels',
    ];
    const results = [];
    try {
        // Seed roles
        for (const r of DEMO_ROLES) {
            const existing = await prisma_1.prisma.role.findUnique({ where: { roleName: r.roleName } });
            if (!existing) {
                const created = await prisma_1.prisma.role.create({ data: r });
                // Seed default permissions for Super Admin (all true)
                if (r.roleName === 'Super Admin') {
                    for (const mod of MODULES) {
                        await prisma_1.prisma.permission.create({
                            data: { roleId: created.id, module: mod, canView: true, canCreate: true, canApprove: true },
                        });
                    }
                }
                results.push(`Created role: ${r.roleName}`);
            }
            else {
                results.push(`Role exists: ${r.roleName}`);
            }
        }
        // Seed users (UI role + API role for route guards)
        for (const u of DEMO_USERS) {
            const existing = await prisma_1.prisma.user.findUnique({ where: { username: u.username } });
            const roleNames = [u.roleName, ...(u.apiRole && u.apiRole !== u.roleName ? [u.apiRole] : [])];
            const roles = await Promise.all(roleNames.map((rn) => prisma_1.prisma.role.findUnique({ where: { roleName: rn } })));
            const validRoles = roles.filter(Boolean);
            if (!existing) {
                if (validRoles.length === 0) {
                    results.push(`Skip ${u.username}: roles not found`);
                    continue;
                }
                const passwordHash = await bcryptjs_1.default.hash(u.password, 12);
                await prisma_1.prisma.user.create({
                    data: {
                        username: u.username,
                        email: u.email,
                        passwordHash,
                        fullName: u.fullName,
                        companyCode: u.companyCode,
                        department: u.department,
                        phone: u.phone,
                        userRoles: {
                            create: validRoles.map((role) => ({ roleId: role.id })),
                        },
                    },
                });
                results.push(`Created user: ${u.username} (${roleNames.join(', ')})`);
            }
            else {
                for (const role of validRoles) {
                    const has = await prisma_1.prisma.userRole.findFirst({
                        where: { userId: existing.id, roleId: role.id },
                    });
                    if (!has) {
                        await prisma_1.prisma.userRole.create({
                            data: { userId: existing.id, roleId: role.id },
                        });
                        results.push(`Added role ${role.roleName} to ${u.username}`);
                    }
                }
                if (validRoles.length)
                    results.push(`User exists: ${u.username}`);
            }
        }
        (0, response_1.sendSuccess)(res, { results }, 'Demo data seeded successfully');
    }
    catch (err) {
        logger_1.logger.error('Seed failed:', err);
        (0, response_1.sendError)(res, `Seed failed: ${String(err)}`, 'SEED_ERROR', 500);
    }
}
//# sourceMappingURL=auth.controller.js.map