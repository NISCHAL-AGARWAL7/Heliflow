/** Keep in sync with Heliflow_Client_Frontend/src/config/modulePermissions.ts */

export type PermissionField = 'canView' | 'canCreate' | 'canApprove';

const MODULE_SUPPORTS: Record<string, PermissionField[]> = {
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

export function sanitizePermissionPayload(p: {
  module: string;
  canView?: boolean;
  canCreate?: boolean;
  canApprove?: boolean;
}): { module: string; canView: boolean; canCreate: boolean; canApprove: boolean } {
  const supports = MODULE_SUPPORTS[p.module] ?? ['canView'];
  return {
    module: p.module,
    canView: supports.includes('canView') ? Boolean(p.canView) : false,
    canCreate: supports.includes('canCreate') ? Boolean(p.canCreate) : false,
    canApprove: supports.includes('canApprove') ? Boolean(p.canApprove) : false,
  };
}

export function sanitizePermissionsArray(
  permissions: Array<{
    module: string;
    canView?: boolean;
    canCreate?: boolean;
    canApprove?: boolean;
  }>
): Array<{ module: string; canView: boolean; canCreate: boolean; canApprove: boolean }> {
  return permissions.map(sanitizePermissionPayload);
}
