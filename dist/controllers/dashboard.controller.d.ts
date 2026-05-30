import { Response } from 'express';
import { AuthRequest } from '../types';
export declare function getDashboardOverview(req: AuthRequest, res: Response): Promise<void>;
export declare function getMyTasks(req: AuthRequest, res: Response): Promise<void>;
export declare function getRFQStatusReport(req: AuthRequest, res: Response): Promise<void>;
export declare function getSpendOverview(req: AuthRequest, res: Response): Promise<void>;
export declare function getNotifications(req: AuthRequest, res: Response): Promise<void>;
export declare function markNotificationRead(req: AuthRequest, res: Response): Promise<void>;
export declare function markAllNotificationsRead(req: AuthRequest, res: Response): Promise<void>;
export declare function sseStream(req: AuthRequest, res: Response): Promise<void>;
//# sourceMappingURL=dashboard.controller.d.ts.map