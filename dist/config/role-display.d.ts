/** Internal API roles used for route guards — hidden or aliased on the Roles UI. */
export declare const API_MIRROR_ROLES: Set<string>;
/** Mirror roles that should not appear as their own card on Roles & Permissions. */
export declare const ROLES_HIDDEN_ON_PAGE: Set<string>;
/** UI label for a stored role name. */
export declare const ROLE_DISPLAY_NAME: Record<string, string>;
export declare function getRoleDisplayName(roleName: string): string;
/** One display bucket per user so counts are not duplicated across cards. */
export declare function resolveUserDisplayRole(roleNames: string[]): string;
export declare function isMirrorRole(roleName: string): boolean;
//# sourceMappingURL=role-display.d.ts.map