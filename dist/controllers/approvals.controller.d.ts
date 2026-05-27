import { Response } from 'express';
import { AuthRequest } from '../types';
export declare function listApprovals(req: AuthRequest, res: Response): Promise<void>;
export declare function approveRequest(req: AuthRequest, res: Response): Promise<void>;
export declare function rejectRequest(req: AuthRequest, res: Response): Promise<void>;
export declare function returnRequest(req: AuthRequest, res: Response): Promise<void>;
export declare function getApprovalChain(req: AuthRequest, res: Response): Promise<void>;
//# sourceMappingURL=approvals.controller.d.ts.map