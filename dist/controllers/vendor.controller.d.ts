import { Request, Response } from 'express';
import { AuthRequest } from '../types';
export declare function vendorLogin(req: Request, res: Response): Promise<void>;
export declare function vendorMagicLogin(req: Request, res: Response): Promise<void>;
export declare function acceptInvitation(req: Request, res: Response): Promise<void>;
export declare function declineInvitation(req: Request, res: Response): Promise<void>;
export declare function getApprovalQueue(req: AuthRequest, res: Response): Promise<void>;
export declare function approveVendor(req: AuthRequest, res: Response): Promise<void>;
export declare function validatePasswordSetupToken(req: Request, res: Response): Promise<void>;
export declare function completePasswordSetup(req: Request, res: Response): Promise<void>;
export declare function vendorChangePassword(req: AuthRequest, res: Response): Promise<void>;
export declare function resendPasswordSetup(req: AuthRequest, res: Response): Promise<void>;
export declare function rejectVendor(req: AuthRequest, res: Response): Promise<void>;
export declare function listOnboardingInvitations(req: AuthRequest, res: Response): Promise<void>;
export declare function sendOnboardingInvitation(req: AuthRequest, res: Response): Promise<void>;
export declare function resendOnboardingInvitation(req: AuthRequest, res: Response): Promise<void>;
export declare function deleteOnboardingInvitation(req: AuthRequest, res: Response): Promise<void>;
/** Dev/admin: mark invitation accepted without email link click */
export declare function simulateOnboardingAccept(req: AuthRequest, res: Response): Promise<void>;
export declare function updateVendor(req: AuthRequest, res: Response): Promise<void>;
export declare function deleteVendor(req: AuthRequest, res: Response): Promise<void>;
export declare function createVendor(req: AuthRequest, res: Response): Promise<void>;
export declare function listVendors(req: AuthRequest, res: Response): Promise<void>;
export declare function bulkImportVendors(req: AuthRequest, res: Response): Promise<void>;
//# sourceMappingURL=vendor.controller.d.ts.map