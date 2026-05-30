/** Call on server start — logs whether SMTP is ready */
export declare function verifyEmailTransport(): Promise<boolean>;
type OnboardingInvitationItem = {
    itemCode: string;
    itemName: string;
};
export type EmailSendResult = {
    ok: true;
} | {
    ok: false;
    error: string;
};
export declare function sendExistingVendorRFQInvite(params: {
    vendorEmail: string;
    vendorName: string;
    rfqNumber: string;
    rfqTitle: string;
    magicLink: string;
    closingDate?: string | null;
    itemCount?: number;
}): Promise<EmailSendResult>;
export declare function sendNewVendorInvitation(params: {
    vendorEmail: string;
    vendorName: string;
    rfqNumber: string;
    rfqTitle: string;
    acceptLink: string;
    declineLink: string;
}): Promise<EmailSendResult>;
export declare function sendVendorOnboardingInvitation(params: {
    vendorEmail: string;
    vendorName: string;
    contactPerson?: string;
    inviteCode: string;
    acceptLink: string;
    declineLink: string;
    notes?: string;
    items?: OnboardingInvitationItem[];
}): Promise<EmailSendResult>;
export declare function sendVendorApprovalCredentials(params: {
    vendorEmail: string;
    vendorName: string;
    tempPassword: string;
    rfqNumber?: string;
    contactPerson?: string;
}): Promise<EmailSendResult>;
export declare function sendVendorPasswordSetupEmail(params: {
    vendorEmail: string;
    vendorName: string;
    setupLink: string;
    expiresAt: Date;
}): Promise<EmailSendResult>;
export declare function sendVendorRejection(params: {
    vendorEmail: string;
    vendorName: string;
    reason?: string;
}): Promise<EmailSendResult>;
export declare function sendPOToVendor(params: {
    vendorEmail: string;
    vendorName: string;
    poNumber: string;
    totalAmount: number;
    currency?: string;
    portalLink: string;
    erpSource?: string;
}): Promise<EmailSendResult>;
export declare function sendPOInfoCopy(params: {
    vendorEmail: string;
    vendorName: string;
    poNumber: string;
    rfqNumber: string;
    winningVendorName: string;
}): Promise<EmailSendResult>;
export {};
//# sourceMappingURL=email.service.d.ts.map