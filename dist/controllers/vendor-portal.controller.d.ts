import { Response } from 'express';
import { AuthRequest } from '../types';
export declare function vendorListRFQs(req: AuthRequest, res: Response): Promise<void>;
export declare function vendorListQuotations(req: AuthRequest, res: Response): Promise<void>;
export declare function vendorGetRFQ(req: AuthRequest, res: Response): Promise<void>;
export declare function submitQuotation(req: AuthRequest, res: Response): Promise<void>;
export declare function updateQuotation(req: AuthRequest, res: Response): Promise<void>;
export declare function vendorGetERPData(req: AuthRequest, res: Response): Promise<void>;
export declare function vendorGetNotifications(req: AuthRequest, res: Response): Promise<void>;
export declare function vendorMarkNotificationRead(req: AuthRequest, res: Response): Promise<void>;
export declare function vendorMarkAllNotificationsRead(req: AuthRequest, res: Response): Promise<void>;
//# sourceMappingURL=vendor-portal.controller.d.ts.map