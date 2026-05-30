"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.getMergedPermissionsForUser = getMergedPermissionsForUser;
const prisma_1 = require("./prisma");
const module_permissions_1 = require("../config/module-permissions");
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
function fullAccessPermissions() {
    return (0, module_permissions_1.sanitizePermissionsArray)(ALL_MODULES.map((module) => ({
        module,
        canView: true,
        canCreate: true,
        canApprove: true,
    })));
}
/** OR-merge permissions across all roles assigned to the user */
async function getMergedPermissionsForUser(userId, roleNames) {
    const isFullAccess = roleNames.some((r) => r === 'Super Admin' || r === 'admin');
    const userRoles = await prisma_1.prisma.userRole.findMany({
        where: { userId },
        include: { role: { include: { permissions: true } } },
    });
    const merged = new Map();
    for (const ur of userRoles) {
        for (const p of ur.role.permissions) {
            const s = (0, module_permissions_1.sanitizePermissionPayload)(p);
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
//# sourceMappingURL=user-permissions.js.map