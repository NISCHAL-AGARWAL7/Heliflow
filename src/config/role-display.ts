/** Internal API roles used for route guards — hidden or aliased on the Roles UI. */
export const API_MIRROR_ROLES = new Set([
  'admin',
  'purchase_clerk',
  'finance_approver',
  'finance_manager',
]);

/** Mirror roles that should not appear as their own card on Roles & Permissions. */
export const ROLES_HIDDEN_ON_PAGE = new Set(['admin']);

/** UI label for a stored role name. */
export const ROLE_DISPLAY_NAME: Record<string, string> = {
  admin: 'Super Admin',
  purchase_clerk: 'Procurement Manager',
  finance_approver: 'Finance Approver',
  finance_manager: 'Finance Manager',
};

const DISPLAY_ROLE_PRIORITY = [
  'Super Admin',
  'Administrator',
  'Procurement Manager',
  'Finance Approver',
  'Finance Manager',
  'Manager',
  'Staff',
  'Vendor',
] as const;

export function getRoleDisplayName(roleName: string): string {
  return ROLE_DISPLAY_NAME[roleName] || roleName;
}

/** One display bucket per user so counts are not duplicated across cards. */
export function resolveUserDisplayRole(roleNames: string[]): string {
  for (const name of DISPLAY_ROLE_PRIORITY) {
    if (roleNames.includes(name)) return name;
  }

  const primary = roleNames.find((r) => !API_MIRROR_ROLES.has(r));
  if (primary) return getRoleDisplayName(primary);

  const mirror = roleNames[0];
  return mirror ? getRoleDisplayName(mirror) : 'Staff';
}

export function isMirrorRole(roleName: string): boolean {
  return API_MIRROR_ROLES.has(roleName);
}
