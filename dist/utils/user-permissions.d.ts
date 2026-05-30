export interface MergedModulePermission {
    module: string;
    canView: boolean;
    canCreate: boolean;
    canApprove: boolean;
}
/** OR-merge permissions across all roles assigned to the user */
export declare function getMergedPermissionsForUser(userId: number, roleNames: string[]): Promise<MergedModulePermission[]>;
//# sourceMappingURL=user-permissions.d.ts.map