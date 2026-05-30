import { Response } from 'express';
import { AuthRequest } from '../types';
export declare function listNotifications(req: AuthRequest, res: Response): Promise<void>;
export declare function markRead(req: AuthRequest, res: Response): Promise<void>;
export declare function markAllRead(req: AuthRequest, res: Response): Promise<void>;
export declare function deleteAllNotifications(req: AuthRequest, res: Response): Promise<void>;
export declare function getUnreadCount(req: AuthRequest, res: Response): Promise<void>;
//# sourceMappingURL=notification.controller.d.ts.map