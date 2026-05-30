/** Keep in sync with Heliflow_Client_Frontend/src/config/modulePermissions.ts */
export type PermissionField = 'canView' | 'canCreate' | 'canApprove';
export declare function sanitizePermissionPayload(p: {
    module: string;
    canView?: boolean;
    canCreate?: boolean;
    canApprove?: boolean;
}): {
    module: string;
    canView: boolean;
    canCreate: boolean;
    canApprove: boolean;
};
export declare function sanitizePermissionsArray(permissions: Array<{
    module: string;
    canView?: boolean;
    canCreate?: boolean;
    canApprove?: boolean;
}>): Array<{
    module: string;
    canView: boolean;
    canCreate: boolean;
    canApprove: boolean;
}>;
//# sourceMappingURL=module-permissions.d.ts.map