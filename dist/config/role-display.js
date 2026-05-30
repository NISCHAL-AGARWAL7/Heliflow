"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.ROLE_DISPLAY_NAME = exports.ROLES_HIDDEN_ON_PAGE = exports.API_MIRROR_ROLES = void 0;
exports.getRoleDisplayName = getRoleDisplayName;
exports.resolveUserDisplayRole = resolveUserDisplayRole;
exports.isMirrorRole = isMirrorRole;
/** Internal API roles used for route guards — hidden or aliased on the Roles UI. */
exports.API_MIRROR_ROLES = new Set([
    'admin',
    'purchase_clerk',
    'finance_approver',
    'finance_manager',
]);
/** Mirror roles that should not appear as their own card on Roles & Permissions. */
exports.ROLES_HIDDEN_ON_PAGE = new Set(['admin']);
/** UI label for a stored role name. */
exports.ROLE_DISPLAY_NAME = {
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
];
function getRoleDisplayName(roleName) {
    return exports.ROLE_DISPLAY_NAME[roleName] || roleName;
}
/** One display bucket per user so counts are not duplicated across cards. */
function resolveUserDisplayRole(roleNames) {
    for (const name of DISPLAY_ROLE_PRIORITY) {
        if (roleNames.includes(name))
            return name;
    }
    const primary = roleNames.find((r) => !exports.API_MIRROR_ROLES.has(r));
    if (primary)
        return getRoleDisplayName(primary);
    const mirror = roleNames[0];
    return mirror ? getRoleDisplayName(mirror) : 'Staff';
}
function isMirrorRole(roleName) {
    return exports.API_MIRROR_ROLES.has(roleName);
}
//# sourceMappingURL=role-display.js.map