import { Request, Response } from 'express';
import { AuthRequest } from '../types';
export declare function userLogin(req: Request, res: Response): Promise<void>;
export declare function userLogout(req: AuthRequest, res: Response): Promise<void>;
export declare function getMe(req: AuthRequest, res: Response): Promise<void>;
export declare function getMyProfileDocuments(req: AuthRequest, res: Response): Promise<void>;
export declare function updateMyProfile(req: AuthRequest, res: Response): Promise<void>;
export declare function userChangePassword(req: AuthRequest, res: Response): Promise<void>;
export declare function userRegister(req: Request, res: Response): Promise<void>;
export declare function seedDemoUsers(_req: Request, res: Response): Promise<void>;
//# sourceMappingURL=auth.controller.d.ts.map