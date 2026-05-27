import { prisma } from './prisma';
import { sanitizePermissionPayload, sanitizePermissionsArray } from '../config/module-permissions';

export interface MergedModulePermission {
  module: string;
  canView: boolean;
  canCreate: boolean;
  canApprove: boolean;
}

const ALL_MODULES = [
  'Dashboard',
  'RFQ',
  'Quotations',
  'Purchase Orders',
  'Vendors',
  'Approvals',
  'Documents',
  'Notifications',
  'Audit Trail',
  'User Management',
  'Roles & Permissions',
  'Approval Levels',
];

function fullAccessPermissions(): MergedModulePermission[] {
  return sanitizePermissionsArray(
    ALL_MODULES.map((module) => ({
      module,
      canView: true,
      canCreate: true,
      canApprove: true,
    }))
  );
}

/** OR-merge permissions across all roles assigned to the user */
export async function getMergedPermissionsForUser(
  userId: number,
  roleNames: string[]
): Promise<MergedModulePermission[]> {
  const isFullAccess = roleNames.some(
    (r) => r === 'Super Admin' || r === 'admin'
  );

  const userRoles = await prisma.userRole.findMany({
    where: { userId },
    include: { role: { include: { permissions: true } } },
  });

  const merged = new Map<string, MergedModulePermission>();

  for (const ur of userRoles) {
    for (const p of ur.role.permissions) {
      const s = sanitizePermissionPayload(p);
      const existing = merged.get(s.module) || {
        module: s.module,
        canView: false,
        canCreate: false,
        canApprove: false,
      };
      merged.set(s.module, {
        module: s.module,
        canView: existing.canView || s.canView,
        canCreate: existing.canCreate || s.canCreate,
        canApprove: existing.canApprove || s.canApprove,
      });
    }
  }

  if (merged.size === 0 && isFullAccess) {
    return fullAccessPermissions();
  }

  return Array.from(merged.values());
}
