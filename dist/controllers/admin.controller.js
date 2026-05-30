"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.listUsers = listUsers;
exports.createUser = createUser;
exports.updateUser = updateUser;
exports.deleteUser = deleteUser;
exports.toggleUserStatus = toggleUserStatus;
exports.listRoles = listRoles;
exports.createRole = createRole;
exports.updateRole = updateRole;
exports.deleteRole = deleteRole;
exports.updateRolePermissions = updateRolePermissions;
exports.listApprovalLevels = listApprovalLevels;
exports.createApprovalLevel = createApprovalLevel;
exports.updateApprovalLevel = updateApprovalLevel;
exports.deleteApprovalLevel = deleteApprovalLevel;
exports.reorderApprovalLevel = reorderApprovalLevel;
const bcryptjs_1 = __importDefault(require("bcryptjs"));
const prisma_1 = require("../utils/prisma");
const response_1 = require("../utils/response");
const audit_middleware_1 = require("../middleware/audit.middleware");
const module_permissions_1 = require("../config/module-permissions");
const role_display_1 = require("../config/role-display");
const user_document_service_1 = require("../services/user-document.service");
const APPROVAL_MODULE_ALIASES = {
    Quotations: ['Quotations', 'Quotation', 'QUOTATION', 'Quotation Approval'],
    Quotation: ['Quotations', 'Quotation', 'QUOTATION', 'Quotation Approval'],
    QUOTATION: ['Quotations', 'Quotation', 'QUOTATION', 'Quotation Approval'],
    'Quotation Approval': ['Quotations', 'Quotation', 'QUOTATION', 'Quotation Approval'],
    PurchaseOrders: ['PurchaseOrders', 'PurchaseOrder', 'Purchase Orders', 'PO Approval'],
    PurchaseOrder: ['PurchaseOrders', 'PurchaseOrder', 'Purchase Orders', 'PO Approval'],
    'Purchase Orders': ['PurchaseOrders', 'PurchaseOrder', 'Purchase Orders', 'PO Approval'],
    'PO Approval': ['PurchaseOrders', 'PurchaseOrder', 'Purchase Orders', 'PO Approval'],
    AccountsPayable: ['AccountsPayable', 'Accounts Payable'],
    'Accounts Payable': ['AccountsPayable', 'Accounts Payable'],
    Payments: ['Payments', 'Payment'],
    Payment: ['Payments', 'Payment'],
    SalesOrders: ['SalesOrders', 'SalesOrder', 'Sales Orders'],
    SalesOrder: ['SalesOrders', 'SalesOrder', 'Sales Orders'],
    'Sales Orders': ['SalesOrders', 'SalesOrder', 'Sales Orders'],
};
function approvalModuleAliases(module) {
    return APPROVAL_MODULE_ALIASES[module] || [module];
}
function formatUserRecord(u) {
    return {
        id: u.id,
        fullName: u.fullName,
        username: u.username,
        email: u.email,
        phone: u.phone,
        department: u.department,
        companyCode: u.companyCode,
        role: u.userRoles[0]?.role.roleName || 'N/A',
        roles: u.userRoles.map((ur) => ur.role.roleName),
        isActive: u.isActive,
        lastLoginAt: u.lastLoginAt?.toISOString() || null,
        createdAt: u.createdAt.toISOString(),
    };
}
function formatRoleRecord(r, userCount = 0, displayRoleName) {
    return {
        id: r.id,
        roleName: r.roleName,
        displayRoleName: displayRoleName || (0, role_display_1.getRoleDisplayName)(r.roleName),
        description: r.description || '',
        isSystem: r.isSystem,
        userCount,
        createdAt: r.createdAt.toISOString(),
        permissions: (r.permissions || []).map((p) => ({
            id: p.id,
            ...(0, module_permissions_1.sanitizePermissionPayload)(p),
        })),
    };
}
// ═══════════════════════════════════════════════════════════════════════════
// USER MANAGEMENT
// ═══════════════════════════════════════════════════════════════════════════
// ─── List All Users ─────────────────────────────────────────────────────────
async function listUsers(req, res) {
    const { page, limit, skip } = (0, response_1.parsePagination)(req.query);
    const search = req.query.search || '';
    const roleFilter = req.query.role || '';
    const where = {};
    if (search) {
        where.OR = [
            { fullName: { contains: search, mode: 'insensitive' } },
            { username: { contains: search, mode: 'insensitive' } },
            { email: { contains: search, mode: 'insensitive' } },
            { department: { contains: search, mode: 'insensitive' } },
        ];
    }
    if (roleFilter) {
        where.userRoles = { some: { role: { roleName: roleFilter } } };
    }
    const [users, total] = await Promise.all([
        prisma_1.prisma.user.findMany({
            where,
            skip,
            take: limit,
            orderBy: { createdAt: 'desc' },
            include: { userRoles: { include: { role: true } } },
        }),
        prisma_1.prisma.user.count({ where }),
    ]);
    const formatted = users.map(formatUserRecord);
    (0, response_1.sendSuccess)(res, { users: formatted, total, page, limit });
}
// ─── Create User ────────────────────────────────────────────────────────────
async function createUser(req, res) {
    const body = req.body;
    const fullName = body.fullName?.trim();
    const username = body.username?.trim();
    const email = body.email?.trim();
    const password = body.password;
    const phone = body.phone?.trim();
    const department = body.department?.trim();
    const position = body.position?.trim();
    const companyCode = body.companyCode?.trim() || 'HFL';
    const roleName = body.roleName?.trim();
    const userType = body.userType?.trim();
    if (!fullName || !username || !email || !password || !roleName) {
        (0, response_1.sendError)(res, 'Missing required fields: fullName, username, email, password, roleName', 'VALIDATION_ERROR');
        return;
    }
    const uploadedFiles = req.files;
    const docFiles = {};
    for (const field of Object.keys(user_document_service_1.USER_DOCUMENT_FILE_FIELDS)) {
        const file = uploadedFiles?.[field]?.[0];
        if (!file || file.size === 0) {
            (0, response_1.sendError)(res, `Please upload ${user_document_service_1.USER_DOCUMENT_FILE_FIELDS[field]}`, 'MISSING_DOCUMENT', 400);
            return;
        }
        docFiles[field] = file;
    }
    if (!process.env.CLOUDINARY_CLOUD_NAME || !process.env.CLOUDINARY_API_KEY || !process.env.CLOUDINARY_API_SECRET) {
        (0, response_1.sendError)(res, 'Document storage is not configured. Contact admin.', 'STORAGE_NOT_CONFIGURED', 503);
        return;
    }
    // Check duplicates
    const existing = await prisma_1.prisma.user.findFirst({
        where: { OR: [{ username }, { email }] },
    });
    if (existing) {
        (0, response_1.sendError)(res, 'Username or email already exists', 'DUPLICATE', 409);
        return;
    }
    // Find or create role
    let role = await prisma_1.prisma.role.findUnique({ where: { roleName } });
    if (!role) {
        role = await prisma_1.prisma.role.create({ data: { roleName, isSystem: roleName === 'Super Admin' } });
        if (roleName === 'Super Admin') {
            const ALL_MODULES = [
                'Dashboard', 'RFQ', 'Quotations', 'Purchase Orders', 'Vendors',
                'Approvals', 'Documents', 'Notifications', 'Audit Trail',
                'User Management', 'Roles & Permissions', 'Approval Levels',
            ];
            await prisma_1.prisma.permission.createMany({
                data: ALL_MODULES.map((mod) => ({
                    roleId: role.id,
                    module: mod,
                    canView: true,
                    canCreate: true,
                    canApprove: true,
                })),
            });
        }
    }
    else if (roleName === 'Super Admin') {
        const existingPerms = await prisma_1.prisma.permission.count({ where: { roleId: role.id } });
        if (existingPerms === 0) {
            const ALL_MODULES = [
                'Dashboard', 'RFQ', 'Quotations', 'Purchase Orders', 'Vendors',
                'Approvals', 'Documents', 'Notifications', 'Audit Trail',
                'User Management', 'Roles & Permissions', 'Approval Levels',
            ];
            await prisma_1.prisma.permission.createMany({
                data: ALL_MODULES.map((mod) => ({
                    roleId: role.id,
                    module: mod,
                    canView: true,
                    canCreate: true,
                    canApprove: true,
                })),
            });
        }
    }
    const resolvedDepartment = position
        ? [department || (userType === 'rfq' ? 'Procurement' : 'General'), position].filter(Boolean).join(' · ')
        : department || (userType === 'rfq' ? 'Procurement' : null);
    const passwordHash = await bcryptjs_1.default.hash(password, 12);
    const user = await prisma_1.prisma.user.create({
        data: {
            fullName,
            username,
            email,
            passwordHash,
            phone: phone || null,
            department: resolvedDepartment,
            companyCode,
            userRoles: { create: { roleId: role.id } },
        },
        include: { userRoles: { include: { role: true } } },
    });
    try {
        await (0, user_document_service_1.saveUserDocuments)({
            userId: user.id,
            uploadedById: req.user.id,
            files: docFiles,
        });
    }
    catch (err) {
        await prisma_1.prisma.userRole.deleteMany({ where: { userId: user.id } });
        await prisma_1.prisma.user.delete({ where: { id: user.id } });
        (0, response_1.sendError)(res, err instanceof Error ? err.message : 'Failed to upload user documents', 'UPLOAD_FAILED', 502);
        return;
    }
    await (0, audit_middleware_1.createAuditEntry)(req.user.id, `USER_CREATED: ${username}`, 'ADMIN');
    (0, response_1.sendSuccess)(res, {
        id: user.id,
        fullName: user.fullName,
        username: user.username,
        email: user.email,
        role: roleName,
        isActive: user.isActive,
        createdAt: user.createdAt.toISOString(),
    }, 'User created successfully', 201);
}
// ─── Update User ────────────────────────────────────────────────────────────
async function updateUser(req, res) {
    const userId = parseInt(req.params.id);
    const { fullName, email, phone, department, roleName } = req.body;
    const user = await prisma_1.prisma.user.findUnique({ where: { id: userId } });
    if (!user) {
        (0, response_1.sendError)(res, 'User not found', 'NOT_FOUND', 404);
        return;
    }
    const updateData = {};
    if (fullName)
        updateData.fullName = fullName;
    if (email)
        updateData.email = email;
    if (phone !== undefined)
        updateData.phone = phone;
    if (department !== undefined)
        updateData.department = department;
    await prisma_1.prisma.user.update({
        where: { id: userId },
        data: updateData,
    });
    // Update role if provided
    if (roleName) {
        let role = await prisma_1.prisma.role.findUnique({ where: { roleName } });
        if (!role)
            role = await prisma_1.prisma.role.create({ data: { roleName, isSystem: false } });
        await prisma_1.prisma.userRole.deleteMany({ where: { userId } });
        await prisma_1.prisma.userRole.create({ data: { userId, roleId: role.id } });
    }
    const refreshed = await prisma_1.prisma.user.findUnique({
        where: { id: userId },
        include: { userRoles: { include: { role: true } } },
    });
    if (!refreshed) {
        (0, response_1.sendError)(res, 'User not found', 'NOT_FOUND', 404);
        return;
    }
    await (0, audit_middleware_1.createAuditEntry)(req.user.id, `USER_UPDATED: ${refreshed.username}`, 'ADMIN');
    (0, response_1.sendSuccess)(res, formatUserRecord(refreshed), 'User updated successfully');
}
// ─── Delete User ────────────────────────────────────────────────────────────
async function deleteUser(req, res) {
    const userId = parseInt(req.params.id);
    const user = await prisma_1.prisma.user.findUnique({ where: { id: userId }, include: { userRoles: { include: { role: true } } } });
    if (!user) {
        (0, response_1.sendError)(res, 'User not found', 'NOT_FOUND', 404);
        return;
    }
    // Prevent deleting Super Admin
    const isSuperAdmin = user.userRoles.some((ur) => ur.role.roleName === 'Super Admin');
    if (isSuperAdmin) {
        (0, response_1.sendError)(res, 'Cannot delete Super Admin user', 'FORBIDDEN', 403);
        return;
    }
    // Clean up user-owned relations before removing the user row.
    await prisma_1.prisma.$transaction(async (tx) => {
        await tx.notification.deleteMany({ where: { userId } });
        await tx.session.deleteMany({ where: { userId } });
        await tx.userRole.deleteMany({ where: { userId } });
        await tx.user.delete({ where: { id: userId } });
    });
    await (0, audit_middleware_1.createAuditEntry)(req.user.id, `USER_DELETED: ${user.username}`, 'ADMIN');
    (0, response_1.sendSuccess)(res, null, 'User deleted successfully');
}
// ─── Toggle User Active Status ──────────────────────────────────────────────
async function toggleUserStatus(req, res) {
    const userId = parseInt(req.params.id);
    const user = await prisma_1.prisma.user.findUnique({ where: { id: userId } });
    if (!user) {
        (0, response_1.sendError)(res, 'User not found', 'NOT_FOUND', 404);
        return;
    }
    const updated = await prisma_1.prisma.user.update({
        where: { id: userId },
        data: { isActive: !user.isActive },
    });
    const action = updated.isActive ? 'ACTIVATED' : 'DEACTIVATED';
    await (0, audit_middleware_1.createAuditEntry)(req.user.id, `USER_${action}: ${user.username}`, 'ADMIN');
    (0, response_1.sendSuccess)(res, { id: updated.id, isActive: updated.isActive }, `User ${action.toLowerCase()} successfully`);
}
// ═══════════════════════════════════════════════════════════════════════════
// ROLES & PERMISSIONS
// ═══════════════════════════════════════════════════════════════════════════
// ─── List All Roles ─────────────────────────────────────────────────────────
async function listRoles(_req, res) {
    const roles = await prisma_1.prisma.role.findMany({
        include: { permissions: true },
        orderBy: { id: 'asc' },
    });
    const activeUsers = await prisma_1.prisma.user.findMany({
        where: { isActive: true },
        select: {
            id: true,
            userRoles: { select: { role: { select: { roleName: true } } } },
        },
    });
    const displayCounts = new Map();
    for (const user of activeUsers) {
        const roleNames = user.userRoles.map((ur) => ur.role.roleName);
        const display = (0, role_display_1.resolveUserDisplayRole)(roleNames);
        displayCounts.set(display, (displayCounts.get(display) || 0) + 1);
    }
    const canonicalByDisplay = new Map();
    for (const role of roles) {
        if (role_display_1.ROLES_HIDDEN_ON_PAGE.has(role.roleName))
            continue;
        const display = (0, role_display_1.getRoleDisplayName)(role.roleName);
        const existing = canonicalByDisplay.get(display);
        if (!existing) {
            canonicalByDisplay.set(display, role);
            continue;
        }
        const score = (r) => {
            if (r.roleName === display)
                return 2;
            if ((0, role_display_1.isMirrorRole)(r.roleName))
                return 0;
            return 1;
        };
        if (score(role) > score(existing)) {
            canonicalByDisplay.set(display, role);
        }
    }
    const formatted = [...canonicalByDisplay.entries()]
        .map(([displayName, role]) => formatRoleRecord(role, displayCounts.get(displayName) || 0, displayName))
        .sort((a, b) => a.displayRoleName.localeCompare(b.displayRoleName));
    (0, response_1.sendSuccess)(res, formatted);
}
// ─── Create Role ────────────────────────────────────────────────────────────
async function createRole(req, res) {
    const { roleName, description, permissions } = req.body;
    if (!roleName) {
        (0, response_1.sendError)(res, 'Role name is required', 'VALIDATION_ERROR');
        return;
    }
    const existing = await prisma_1.prisma.role.findUnique({ where: { roleName } });
    if (existing) {
        (0, response_1.sendError)(res, 'Role already exists', 'DUPLICATE', 409);
        return;
    }
    const role = await prisma_1.prisma.role.create({
        data: {
            roleName,
            description: description || null,
            isSystem: false,
            permissions: permissions?.length ? {
                create: (0, module_permissions_1.sanitizePermissionsArray)(permissions),
            } : undefined,
        },
        include: { permissions: true },
    });
    await (0, audit_middleware_1.createAuditEntry)(req.user.id, `ROLE_CREATED: ${roleName}`, 'ADMIN');
    (0, response_1.sendSuccess)(res, formatRoleRecord(role, 0), 'Role created successfully', 201);
}
// ─── Update Role ────────────────────────────────────────────────────────────
async function updateRole(req, res) {
    const roleId = parseInt(req.params.id);
    const { roleName, description } = req.body;
    const role = await prisma_1.prisma.role.findUnique({ where: { id: roleId } });
    if (!role) {
        (0, response_1.sendError)(res, 'Role not found', 'NOT_FOUND', 404);
        return;
    }
    const updated = await prisma_1.prisma.role.update({
        where: { id: roleId },
        data: {
            ...(roleName && { roleName }),
            ...(description !== undefined && { description }),
        },
    });
    const withPerms = await prisma_1.prisma.role.findUnique({
        where: { id: roleId },
        include: { permissions: true, _count: { select: { userRoles: true } } },
    });
    await (0, audit_middleware_1.createAuditEntry)(req.user.id, `ROLE_UPDATED: ${updated.roleName}`, 'ADMIN');
    (0, response_1.sendSuccess)(res, formatRoleRecord(withPerms, withPerms._count.userRoles), 'Role updated successfully');
}
// ─── Delete Role ────────────────────────────────────────────────────────────
async function deleteRole(req, res) {
    const roleId = parseInt(req.params.id);
    const role = await prisma_1.prisma.role.findUnique({ where: { id: roleId } });
    if (!role) {
        (0, response_1.sendError)(res, 'Role not found', 'NOT_FOUND', 404);
        return;
    }
    if (role.isSystem) {
        (0, response_1.sendError)(res, 'Cannot delete system role', 'FORBIDDEN', 403);
        return;
    }
    // Check if any users are assigned
    const userCount = await prisma_1.prisma.userRole.count({ where: { roleId } });
    if (userCount > 0) {
        (0, response_1.sendError)(res, `Cannot delete role with ${userCount} assigned user(s). Reassign them first.`, 'HAS_USERS');
        return;
    }
    await prisma_1.prisma.permission.deleteMany({ where: { roleId } });
    await prisma_1.prisma.role.delete({ where: { id: roleId } });
    await (0, audit_middleware_1.createAuditEntry)(req.user.id, `ROLE_DELETED: ${role.roleName}`, 'ADMIN');
    (0, response_1.sendSuccess)(res, null, 'Role deleted successfully');
}
// ─── Update Role Permissions ────────────────────────────────────────────────
async function updateRolePermissions(req, res) {
    const roleId = parseInt(req.params.id);
    const { permissions } = req.body; // Array of { module, canView, canCreate, canApprove }
    const role = await prisma_1.prisma.role.findUnique({ where: { id: roleId } });
    if (!role) {
        (0, response_1.sendError)(res, 'Role not found', 'NOT_FOUND', 404);
        return;
    }
    if (role.isSystem) {
        (0, response_1.sendError)(res, 'Cannot modify system role permissions', 'FORBIDDEN', 403);
        return;
    }
    if (!Array.isArray(permissions)) {
        (0, response_1.sendError)(res, 'Permissions must be an array', 'VALIDATION_ERROR');
        return;
    }
    // Delete existing and recreate
    await prisma_1.prisma.permission.deleteMany({ where: { roleId } });
    await prisma_1.prisma.permission.createMany({
        data: (0, module_permissions_1.sanitizePermissionsArray)(permissions).map((p) => ({
            roleId,
            ...p,
        })),
    });
    const updated = await prisma_1.prisma.role.findUnique({
        where: { id: roleId },
        include: { permissions: true, _count: { select: { userRoles: true } } },
    });
    await (0, audit_middleware_1.createAuditEntry)(req.user.id, `PERMISSIONS_UPDATED: ${role.roleName}`, 'ADMIN');
    (0, response_1.sendSuccess)(res, formatRoleRecord(updated, updated._count.userRoles), 'Permissions updated successfully');
}
// ═══════════════════════════════════════════════════════════════════════════
// APPROVAL LEVELS
// ═══════════════════════════════════════════════════════════════════════════
// ─── List Approval Levels ───────────────────────────────────────────────────
async function listApprovalLevels(_req, res) {
    const levels = await prisma_1.prisma.approvalLevel.findMany({
        orderBy: [{ module: 'asc' }, { levelNumber: 'asc' }],
    });
    (0, response_1.sendSuccess)(res, levels);
}
// ─── Create Approval Level ──────────────────────────────────────────────────
async function createApprovalLevel(req, res) {
    const { module, requiredRole, timeLimitHours, minValue, maxValue } = req.body;
    if (!module || !requiredRole) {
        (0, response_1.sendError)(res, 'Module and requiredRole are required', 'VALIDATION_ERROR');
        return;
    }
    // Find next level number for this module
    const maxLevel = await prisma_1.prisma.approvalLevel.findFirst({
        where: { module: { in: approvalModuleAliases(module) } },
        orderBy: { levelNumber: 'desc' },
    });
    const nextLevel = (maxLevel?.levelNumber || 0) + 1;
    const level = await prisma_1.prisma.approvalLevel.create({
        data: {
            module,
            levelNumber: nextLevel,
            requiredRole,
            timeLimitHours: timeLimitHours ?? 24,
            minValue: minValue !== undefined ? minValue : null,
            maxValue: maxValue !== undefined ? maxValue : null,
        },
    });
    const valueRange = minValue !== undefined || maxValue !== undefined
        ? ` (₹${minValue ?? 0} — ₹${maxValue ?? '∞'})`
        : '';
    await (0, audit_middleware_1.createAuditEntry)(req.user.id, `APPROVAL_LEVEL_CREATED: ${module} L${nextLevel}${valueRange}`, 'ADMIN');
    (0, response_1.sendSuccess)(res, level, 'Approval level created', 201);
}
// ─── Update Approval Level ──────────────────────────────────────────────────
async function updateApprovalLevel(req, res) {
    const levelId = parseInt(req.params.id);
    const { requiredRole, timeLimitHours, minValue, maxValue } = req.body;
    const level = await prisma_1.prisma.approvalLevel.findUnique({ where: { id: levelId } });
    if (!level) {
        (0, response_1.sendError)(res, 'Approval level not found', 'NOT_FOUND', 404);
        return;
    }
    const updateData = {};
    if (requiredRole !== undefined)
        updateData.requiredRole = requiredRole;
    if (timeLimitHours !== undefined)
        updateData.timeLimitHours = timeLimitHours;
    if (minValue !== undefined)
        updateData.minValue = minValue;
    if (maxValue !== undefined)
        updateData.maxValue = maxValue;
    const updated = await prisma_1.prisma.approvalLevel.update({
        where: { id: levelId },
        data: updateData,
    });
    await (0, audit_middleware_1.createAuditEntry)(req.user.id, `APPROVAL_LEVEL_UPDATED: ${updated.module} L${updated.levelNumber}`, 'ADMIN');
    (0, response_1.sendSuccess)(res, updated, 'Approval level updated');
}
// ─── Delete Approval Level ──────────────────────────────────────────────────
async function deleteApprovalLevel(req, res) {
    const levelId = parseInt(req.params.id);
    const level = await prisma_1.prisma.approvalLevel.findUnique({ where: { id: levelId } });
    if (!level) {
        (0, response_1.sendError)(res, 'Approval level not found', 'NOT_FOUND', 404);
        return;
    }
    await prisma_1.prisma.approvalLevel.delete({ where: { id: levelId } });
    // Re-number remaining levels for this module
    const remaining = await prisma_1.prisma.approvalLevel.findMany({
        where: { module: { in: approvalModuleAliases(level.module) } },
        orderBy: { levelNumber: 'asc' },
    });
    for (let i = 0; i < remaining.length; i++) {
        await prisma_1.prisma.approvalLevel.update({
            where: { id: remaining[i].id },
            data: { levelNumber: i + 1 },
        });
    }
    await (0, audit_middleware_1.createAuditEntry)(req.user.id, `APPROVAL_LEVEL_DELETED: ${level.module} L${level.levelNumber}`, 'ADMIN');
    (0, response_1.sendSuccess)(res, null, 'Approval level deleted');
}
// ─── Reorder Approval Levels ────────────────────────────────────────────────
async function reorderApprovalLevel(req, res) {
    const levelId = parseInt(req.params.id);
    const { direction } = req.body; // 'up' or 'down'
    const level = await prisma_1.prisma.approvalLevel.findUnique({ where: { id: levelId } });
    if (!level) {
        (0, response_1.sendError)(res, 'Level not found', 'NOT_FOUND', 404);
        return;
    }
    const moduleLevels = await prisma_1.prisma.approvalLevel.findMany({
        where: { module: { in: approvalModuleAliases(level.module) } },
        orderBy: { levelNumber: 'asc' },
    });
    const idx = moduleLevels.findIndex((l) => l.id === levelId);
    if ((direction === 'up' && idx === 0) || (direction === 'down' && idx === moduleLevels.length - 1)) {
        (0, response_1.sendError)(res, `Cannot move ${direction}`, 'INVALID_OPERATION');
        return;
    }
    const swapIdx = direction === 'up' ? idx - 1 : idx + 1;
    const swapLevel = moduleLevels[swapIdx];
    // Swap level numbers
    await prisma_1.prisma.approvalLevel.update({ where: { id: level.id }, data: { levelNumber: swapLevel.levelNumber } });
    await prisma_1.prisma.approvalLevel.update({ where: { id: swapLevel.id }, data: { levelNumber: level.levelNumber } });
    (0, response_1.sendSuccess)(res, null, 'Levels reordered');
}
//# sourceMappingURL=admin.controller.js.map