export declare const PASSWORD_SETUP_EXPIRY_HOURS = 72;
export declare function buildPasswordSetupLink(token: string): string;
export declare function getPasswordSetupExpiry(): Date;
export declare function issueVendorPasswordSetup(vendorId: number): Promise<{
    ok: boolean;
    error?: string;
    email?: string;
}>;
export declare function isPasswordSetupTokenValid(vendor: {
    passwordSetupToken: string | null;
    passwordSetupTokenExpiresAt: Date | null;
}): boolean;
//# sourceMappingURL=vendor-password.service.d.ts.map