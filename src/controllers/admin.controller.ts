import { Response } from 'express';
import bcrypt from 'bcryptjs';
import { prisma } from '../utils/prisma';
import { AuthRequest } from '../types';
import { sendSuccess, sendError, parsePagination } from '../utils/response';
import { createAuditEntry } from '../middleware/audit.middleware';
import { sanitizePermissionPayload, sanitizePermissionsArray } from '../config/module-permissions';
import {
  getRoleDisplayName,
  isMirrorRole,
  resolveUserDisplayRole,
  ROLES_HIDDEN_ON_PAGE,
} from '../config/role-display';
import {
  saveUserDocuments,
  USER_DOCUMENT_FILE_FIELDS,
  type UserDocumentFileField,
} from '../services/user-document.service';

const APPROVAL_MODULE_ALIASES: Record<string, string[]> = {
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

function approvalModuleAliases(module: string): string[] {
  return APPROVAL_MODULE_ALIASES[module] || [module];
}

function formatUserRecord(u: {
  id: number;
  fullName: string;
  username: string;
  email: string;
  phone: string | null;
  department: string | null;
  companyCode: string;
  isActive: boolean;
  lastLoginAt: Date | null;
  createdAt: Date;
  userRoles: Array<{ role: { roleName: string } }>;
}) {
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

function formatRoleRecord(
  r: {
    id: number;
    roleName: string;
    description: string | null;
    isSystem: boolean;
    createdAt: Date;
    permissions?: Array<{
      id: number;
      module: string;
      canView: boolean;
      canCreate: boolean;
      canApprove: boolean;
    }>;
  },
  userCount = 0,
  displayRoleName?: string
) {
  return {
    id: r.id,
    roleName: r.roleName,
    displayRoleName: displayRoleName || getRoleDisplayName(r.roleName),
    description: r.description || '',
    isSystem: r.isSystem,
    userCount,
    createdAt: r.createdAt.toISOString(),
    permissions: (r.permissions || []).map((p) => ({
      id: p.id,
      ...sanitizePermissionPayload(p),
    })),
  };
}

// ═══════════════════════════════════════════════════════════════════════════
// USER MANAGEMENT
// ═══════════════════════════════════════════════════════════════════════════

// ─── List All Users ─────────────────────────────────────────────────────────
export async function listUsers(req: AuthRequest, res: Response): Promise<void> {
  const { page, limit, skip } = parsePagination(req.query as Record<string, unknown>);
  const search = (req.query.search as string) || '';
  const roleFilter = (req.query.role as string) || '';

  const where: any = {};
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
    prisma.user.findMany({
      where,
      skip,
      take: limit,
      orderBy: { createdAt: 'desc' },
      include: { userRoles: { include: { role: true } } },
    }),
    prisma.user.count({ where }),
  ]);

  const formatted = users.map(formatUserRecord);

  sendSuccess(res, { users: formatted, total, page, limit });
}

// ─── Create User ────────────────────────────────────────────────────────────
export async function createUser(req: AuthRequest, res: Response): Promise<void> {
  const body = req.body as Record<string, string>;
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
    sendError(res, 'Missing required fields: fullName, username, email, password, roleName', 'VALIDATION_ERROR');
    return;
  }

  const uploadedFiles = (req as AuthRequest & {
    files?: Partial<Record<UserDocumentFileField, Express.Multer.File[]>>;
  }).files;

  const docFiles: Partial<Record<UserDocumentFileField, Express.Multer.File>> = {};
  for (const field of Object.keys(USER_DOCUMENT_FILE_FIELDS) as UserDocumentFileField[]) {
    const file = uploadedFiles?.[field]?.[0];
    if (!file || file.size === 0) {
      sendError(res, `Please upload ${USER_DOCUMENT_FILE_FIELDS[field]}`, 'MISSING_DOCUMENT', 400);
      return;
    }
    docFiles[field] = file;
  }

  if (!process.env.CLOUDINARY_CLOUD_NAME || !process.env.CLOUDINARY_API_KEY || !process.env.CLOUDINARY_API_SECRET) {
    sendError(res, 'Document storage is not configured. Contact admin.', 'STORAGE_NOT_CONFIGURED', 503);
    return;
  }

  // Check duplicates
  const existing = await prisma.user.findFirst({
    where: { OR: [{ username }, { email }] },
  });
  if (existing) {
    sendError(res, 'Username or email already exists', 'DUPLICATE', 409);
    return;
  }

  // Find or create role
  let role = await prisma.role.findUnique({ where: { roleName } });
  if (!role) {
    role = await prisma.role.create({ data: { roleName, isSystem: roleName === 'Super Admin' } });

    if (roleName === 'Super Admin') {
      const ALL_MODULES = [
        'Dashboard', 'RFQ', 'Quotations', 'Purchase Orders', 'Vendors',
        'Approvals', 'Documents', 'Notifications', 'Audit Trail',
        'User Management', 'Roles & Permissions', 'Approval Levels',
      ];
      await prisma.permission.createMany({
        data: ALL_MODULES.map((mod) => ({
          roleId: role!.id,
          module: mod,
          canView: true,
          canCreate: true,
          canApprove: true,
        })),
      });
    }
  } else if (roleName === 'Super Admin') {
    const existingPerms = await prisma.permission.count({ where: { roleId: role.id } });
    if (existingPerms === 0) {
      const ALL_MODULES = [
        'Dashboard', 'RFQ', 'Quotations', 'Purchase Orders', 'Vendors',
        'Approvals', 'Documents', 'Notifications', 'Audit Trail',
        'User Management', 'Roles & Permissions', 'Approval Levels',
      ];
      await prisma.permission.createMany({
        data: ALL_MODULES.map((mod) => ({
          roleId: role!.id,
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

  const passwordHash = await bcrypt.hash(password, 12);
  const user = await prisma.user.create({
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
    await saveUserDocuments({
      userId: user.id,
      uploadedById: req.user!.id,
      files: docFiles,
    });
  } catch (err) {
    await prisma.userRole.deleteMany({ where: { userId: user.id } });
    await prisma.user.delete({ where: { id: user.id } });
    sendError(
      res,
      err instanceof Error ? err.message : 'Failed to upload user documents',
      'UPLOAD_FAILED',
      502
    );
    return;
  }

  await createAuditEntry(req.user!.id, `USER_CREATED: ${username}`, 'ADMIN');

  sendSuccess(res, {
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
export async function updateUser(req: AuthRequest, res: Response): Promise<void> {
  const userId = parseInt(req.params.id);
  const { fullName, email, phone, department, roleName } = req.body;

  const user = await prisma.user.findUnique({ where: { id: userId } });
  if (!user) { sendError(res, 'User not found', 'NOT_FOUND', 404); return; }

  const updateData: any = {};
  if (fullName) updateData.fullName = fullName;
  if (email) updateData.email = email;
  if (phone !== undefined) updateData.phone = phone;
  if (department !== undefined) updateData.department = department;

  await prisma.user.update({
    where: { id: userId },
    data: updateData,
  });

  // Update role if provided
  if (roleName) {
    let role = await prisma.role.findUnique({ where: { roleName } });
    if (!role) role = await prisma.role.create({ data: { roleName, isSystem: false } });

    await prisma.userRole.deleteMany({ where: { userId } });
    await prisma.userRole.create({ data: { userId, roleId: role.id } });
  }

  const refreshed = await prisma.user.findUnique({
    where: { id: userId },
    include: { userRoles: { include: { role: true } } },
  });
  if (!refreshed) {
    sendError(res, 'User not found', 'NOT_FOUND', 404);
    return;
  }

  await createAuditEntry(req.user!.id, `USER_UPDATED: ${refreshed.username}`, 'ADMIN');
  sendSuccess(res, formatUserRecord(refreshed), 'User updated successfully');
}

// ─── Delete User ────────────────────────────────────────────────────────────
export async function deleteUser(req: AuthRequest, res: Response): Promise<void> {
  const userId = parseInt(req.params.id);
  const user = await prisma.user.findUnique({ where: { id: userId }, include: { userRoles: { include: { role: true } } } });

  if (!user) { sendError(res, 'User not found', 'NOT_FOUND', 404); return; }

  // Prevent deleting Super Admin
  const isSuperAdmin = user.userRoles.some((ur) => ur.role.roleName === 'Super Admin');
  if (isSuperAdmin) {
    sendError(res, 'Cannot delete Super Admin user', 'FORBIDDEN', 403);
    return;
  }

  // Clean up user-owned relations before removing the user row.
  await prisma.$transaction(async (tx) => {
    await tx.notification.deleteMany({ where: { userId } });
    await tx.session.deleteMany({ where: { userId } });
    await tx.userRole.deleteMany({ where: { userId } });
    await tx.user.delete({ where: { id: userId } });
  });

  await createAuditEntry(req.user!.id, `USER_DELETED: ${user.username}`, 'ADMIN');
  sendSuccess(res, null, 'User deleted successfully');
}

// ─── Toggle User Active Status ──────────────────────────────────────────────
export async function toggleUserStatus(req: AuthRequest, res: Response): Promise<void> {
  const userId = parseInt(req.params.id);
  const user = await prisma.user.findUnique({ where: { id: userId } });
  if (!user) { sendError(res, 'User not found', 'NOT_FOUND', 404); return; }

  const updated = await prisma.user.update({
    where: { id: userId },
    data: { isActive: !user.isActive },
  });

  const action = updated.isActive ? 'ACTIVATED' : 'DEACTIVATED';
  await createAuditEntry(req.user!.id, `USER_${action}: ${user.username}`, 'ADMIN');
  sendSuccess(res, { id: updated.id, isActive: updated.isActive }, `User ${action.toLowerCase()} successfully`);
}

// ═══════════════════════════════════════════════════════════════════════════
// ROLES & PERMISSIONS
// ═══════════════════════════════════════════════════════════════════════════

// ─── List All Roles ─────────────────────────────────────────────────────────
export async function listRoles(_req: AuthRequest, res: Response): Promise<void> {
  const roles = await prisma.role.findMany({
    include: { permissions: true },
    orderBy: { id: 'asc' },
  });

  const activeUsers = await prisma.user.findMany({
    where: { isActive: true },
    select: {
      id: true,
      userRoles: { select: { role: { select: { roleName: true } } } },
    },
  });

  const displayCounts = new Map<string, number>();
  for (const user of activeUsers) {
    const roleNames = user.userRoles.map((ur) => ur.role.roleName);
    const display = resolveUserDisplayRole(roleNames);
    displayCounts.set(display, (displayCounts.get(display) || 0) + 1);
  }

  const canonicalByDisplay = new Map<string, (typeof roles)[number]>();
  for (const role of roles) {
    if (ROLES_HIDDEN_ON_PAGE.has(role.roleName)) continue;

    const display = getRoleDisplayName(role.roleName);
    const existing = canonicalByDisplay.get(display);
    if (!existing) {
      canonicalByDisplay.set(display, role);
      continue;
    }

    const score = (r: (typeof roles)[number]) => {
      if (r.roleName === display) return 2;
      if (isMirrorRole(r.roleName)) return 0;
      return 1;
    };
    if (score(role) > score(existing)) {
      canonicalByDisplay.set(display, role);
    }
  }

  const formatted = [...canonicalByDisplay.entries()]
    .map(([displayName, role]) => formatRoleRecord(role, displayCounts.get(displayName) || 0, displayName))
    .sort((a, b) => a.displayRoleName.localeCompare(b.displayRoleName));

  sendSuccess(res, formatted);
}

// ─── Create Role ────────────────────────────────────────────────────────────
export async function createRole(req: AuthRequest, res: Response): Promise<void> {
  const { roleName, description, permissions } = req.body;

  if (!roleName) { sendError(res, 'Role name is required', 'VALIDATION_ERROR'); return; }

  const existing = await prisma.role.findUnique({ where: { roleName } });
  if (existing) { sendError(res, 'Role already exists', 'DUPLICATE', 409); return; }

  const role = await prisma.role.create({
    data: {
      roleName,
      description: description || null,
      isSystem: false,
      permissions: permissions?.length ? {
        create: sanitizePermissionsArray(permissions),
      } : undefined,
    },
    include: { permissions: true },
  });

  await createAuditEntry(req.user!.id, `ROLE_CREATED: ${roleName}`, 'ADMIN');
  sendSuccess(res, formatRoleRecord(role, 0), 'Role created successfully', 201);
}

// ─── Update Role ────────────────────────────────────────────────────────────
export async function updateRole(req: AuthRequest, res: Response): Promise<void> {
  const roleId = parseInt(req.params.id);
  const { roleName, description } = req.body;

  const role = await prisma.role.findUnique({ where: { id: roleId } });
  if (!role) { sendError(res, 'Role not found', 'NOT_FOUND', 404); return; }

  const updated = await prisma.role.update({
    where: { id: roleId },
    data: {
      ...(roleName && { roleName }),
      ...(description !== undefined && { description }),
    },
  });

  const withPerms = await prisma.role.findUnique({
    where: { id: roleId },
    include: { permissions: true, _count: { select: { userRoles: true } } },
  });

  await createAuditEntry(req.user!.id, `ROLE_UPDATED: ${updated.roleName}`, 'ADMIN');
  sendSuccess(res, formatRoleRecord(withPerms!, withPerms!._count.userRoles), 'Role updated successfully');
}

// ─── Delete Role ────────────────────────────────────────────────────────────
export async function deleteRole(req: AuthRequest, res: Response): Promise<void> {
  const roleId = parseInt(req.params.id);
  const role = await prisma.role.findUnique({ where: { id: roleId } });
  if (!role) { sendError(res, 'Role not found', 'NOT_FOUND', 404); return; }
  if (role.isSystem) { sendError(res, 'Cannot delete system role', 'FORBIDDEN', 403); return; }

  // Check if any users are assigned
  const userCount = await prisma.userRole.count({ where: { roleId } });
  if (userCount > 0) {
    sendError(res, `Cannot delete role with ${userCount} assigned user(s). Reassign them first.`, 'HAS_USERS');
    return;
  }

  await prisma.permission.deleteMany({ where: { roleId } });
  await prisma.role.delete({ where: { id: roleId } });

  await createAuditEntry(req.user!.id, `ROLE_DELETED: ${role.roleName}`, 'ADMIN');
  sendSuccess(res, null, 'Role deleted successfully');
}

// ─── Update Role Permissions ────────────────────────────────────────────────
export async function updateRolePermissions(req: AuthRequest, res: Response): Promise<void> {
  const roleId = parseInt(req.params.id);
  const { permissions } = req.body; // Array of { module, canView, canCreate, canApprove }

  const role = await prisma.role.findUnique({ where: { id: roleId } });
  if (!role) { sendError(res, 'Role not found', 'NOT_FOUND', 404); return; }
  if (role.isSystem) { sendError(res, 'Cannot modify system role permissions', 'FORBIDDEN', 403); return; }

  if (!Array.isArray(permissions)) {
    sendError(res, 'Permissions must be an array', 'VALIDATION_ERROR');
    return;
  }

  // Delete existing and recreate
  await prisma.permission.deleteMany({ where: { roleId } });
  await prisma.permission.createMany({
    data: sanitizePermissionsArray(permissions).map((p) => ({
      roleId,
      ...p,
    })),
  });

  const updated = await prisma.role.findUnique({
    where: { id: roleId },
    include: { permissions: true, _count: { select: { userRoles: true } } },
  });

  await createAuditEntry(req.user!.id, `PERMISSIONS_UPDATED: ${role.roleName}`, 'ADMIN');
  sendSuccess(res, formatRoleRecord(updated!, updated!._count.userRoles), 'Permissions updated successfully');
}

// ═══════════════════════════════════════════════════════════════════════════
// APPROVAL LEVELS
// ═══════════════════════════════════════════════════════════════════════════

// ─── List Approval Levels ───────────────────────────────────────────────────
export async function listApprovalLevels(_req: AuthRequest, res: Response): Promise<void> {
  const levels = await prisma.approvalLevel.findMany({
    orderBy: [{ module: 'asc' }, { levelNumber: 'asc' }],
  });
  sendSuccess(res, levels);
}

// ─── Create Approval Level ──────────────────────────────────────────────────
export async function createApprovalLevel(req: AuthRequest, res: Response): Promise<void> {
  const { module, requiredRole, timeLimitHours, minValue, maxValue } = req.body;

  if (!module || !requiredRole) {
    sendError(res, 'Module and requiredRole are required', 'VALIDATION_ERROR');
    return;
  }

  // Find next level number for this module
  const maxLevel = await prisma.approvalLevel.findFirst({
    where: { module: { in: approvalModuleAliases(module) } },
    orderBy: { levelNumber: 'desc' },
  });
  const nextLevel = (maxLevel?.levelNumber || 0) + 1;

  const level = await prisma.approvalLevel.create({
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

  await createAuditEntry(req.user!.id, `APPROVAL_LEVEL_CREATED: ${module} L${nextLevel}${valueRange}`, 'ADMIN');
  sendSuccess(res, level, 'Approval level created', 201);
}

// ─── Update Approval Level ──────────────────────────────────────────────────
export async function updateApprovalLevel(req: AuthRequest, res: Response): Promise<void> {
  const levelId = parseInt(req.params.id);
  const { requiredRole, timeLimitHours, minValue, maxValue } = req.body;

  const level = await prisma.approvalLevel.findUnique({ where: { id: levelId } });
  if (!level) { sendError(res, 'Approval level not found', 'NOT_FOUND', 404); return; }

  const updateData: Record<string, unknown> = {};
  if (requiredRole !== undefined) updateData.requiredRole = requiredRole;
  if (timeLimitHours !== undefined) updateData.timeLimitHours = timeLimitHours;
  if (minValue !== undefined) updateData.minValue = minValue;
  if (maxValue !== undefined) updateData.maxValue = maxValue;

  const updated = await prisma.approvalLevel.update({
    where: { id: levelId },
    data: updateData,
  });

  await createAuditEntry(req.user!.id, `APPROVAL_LEVEL_UPDATED: ${updated.module} L${updated.levelNumber}`, 'ADMIN');
  sendSuccess(res, updated, 'Approval level updated');
}

// ─── Delete Approval Level ──────────────────────────────────────────────────
export async function deleteApprovalLevel(req: AuthRequest, res: Response): Promise<void> {
  const levelId = parseInt(req.params.id);

  const level = await prisma.approvalLevel.findUnique({ where: { id: levelId } });
  if (!level) { sendError(res, 'Approval level not found', 'NOT_FOUND', 404); return; }

  await prisma.approvalLevel.delete({ where: { id: levelId } });

  // Re-number remaining levels for this module
  const remaining = await prisma.approvalLevel.findMany({
    where: { module: { in: approvalModuleAliases(level.module) } },
    orderBy: { levelNumber: 'asc' },
  });
  for (let i = 0; i < remaining.length; i++) {
    await prisma.approvalLevel.update({
      where: { id: remaining[i].id },
      data: { levelNumber: i + 1 },
    });
  }

  await createAuditEntry(req.user!.id, `APPROVAL_LEVEL_DELETED: ${level.module} L${level.levelNumber}`, 'ADMIN');
  sendSuccess(res, null, 'Approval level deleted');
}

// ─── Reorder Approval Levels ────────────────────────────────────────────────
export async function reorderApprovalLevel(req: AuthRequest, res: Response): Promise<void> {
  const levelId = parseInt(req.params.id);
  const { direction } = req.body; // 'up' or 'down'

  const level = await prisma.approvalLevel.findUnique({ where: { id: levelId } });
  if (!level) { sendError(res, 'Level not found', 'NOT_FOUND', 404); return; }

  const moduleLevels = await prisma.approvalLevel.findMany({
    where: { module: { in: approvalModuleAliases(level.module) } },
    orderBy: { levelNumber: 'asc' },
  });

  const idx = moduleLevels.findIndex((l) => l.id === levelId);
  if ((direction === 'up' && idx === 0) || (direction === 'down' && idx === moduleLevels.length - 1)) {
    sendError(res, `Cannot move ${direction}`, 'INVALID_OPERATION');
    return;
  }

  const swapIdx = direction === 'up' ? idx - 1 : idx + 1;
  const swapLevel = moduleLevels[swapIdx];

  // Swap level numbers
  await prisma.approvalLevel.update({ where: { id: level.id }, data: { levelNumber: swapLevel.levelNumber } });
  await prisma.approvalLevel.update({ where: { id: swapLevel.id }, data: { levelNumber: level.levelNumber } });

  sendSuccess(res, null, 'Levels reordered');
}
