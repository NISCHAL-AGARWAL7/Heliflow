"use strict";
/** Keep in sync with Heliflow_Client_Frontend/src/config/modulePermissions.ts */
Object.defineProperty(exports, "__esModule", { value: true });
exports.sanitizePermissionPayload = sanitizePermissionPayload;
exports.sanitizePermissionsArray = sanitizePermissionsArray;
const MODULE_SUPPORTS = {
    Dashboard: ['canView'],
    RFQ: ['canView', 'canCreate', 'canApprove'],
    Quotations: ['canView', 'canApprove'],
    'Purchase Orders': ['canView', 'canCreate', 'canApprove'],
    Vendors: ['canView', 'canCreate'],
    Approvals: ['canView', 'canApprove'],
    Documents: ['canView', 'canCreate'],
    Notifications: ['canView'],
    'Audit Trail': ['canView'],
    'User Management': ['canView', 'canCreate'],
    'Roles & Permissions': ['canView', 'canCreate'],
    'Approval Levels': ['canView', 'canCreate'],
};
function sanitizePermissionPayload(p) {
    const supports = MODULE_SUPPORTS[p.module] ?? ['canView'];
    return {
        module: p.module,
        canView: supports.includes('canView') ? Boolean(p.canView) : false,
        canCreate: supports.includes('canCreate') ? Boolean(p.canCreate) : false,
        canApprove: supports.includes('canApprove') ? Boolean(p.canApprove) : false,
    };
}
function sanitizePermissionsArray(permissions) {
    return permissions.map(sanitizePermissionPayload);
}
//# sourceMappingURL=module-permissions.js.map