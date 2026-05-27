import { Response, NextFunction } from 'express';
import { AuthRequest } from '../types';
export declare function authenticateUser(req: AuthRequest, res: Response, next: NextFunction): Promise<void>;
export declare function authenticateVendor(req: AuthRequest, res: Response, next: NextFunction): Promise<void>;
export declare function requireRole(...roles: string[]): (req: AuthRequest, res: Response, next: NextFunction) => void;
export declare function authenticateMagicLink(req: AuthRequest, res: Response, next: NextFunction): Promise<void>;
export declare function generateUserToken(userId: number, roles: string[]): string;
export declare function generateVendorToken(vendorId: number, rfqId?: number): string;
//# sourceMappingURL=auth.middleware.d.ts.map