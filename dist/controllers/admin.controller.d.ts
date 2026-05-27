import { Response } from 'express';
import { AuthRequest } from '../types';
export declare function listUsers(req: AuthRequest, res: Response): Promise<void>;
export declare function createUser(req: AuthRequest, res: Response): Promise<void>;
export declare function updateUser(req: AuthRequest, res: Response): Promise<void>;
export declare function deleteUser(req: AuthRequest, res: Response): Promise<void>;
export declare function toggleUserStatus(req: AuthRequest, res: Response): Promise<void>;
export declare function listRoles(_req: AuthRequest, res: Response): Promise<void>;
export declare function createRole(req: AuthRequest, res: Response): Promise<void>;
export declare function updateRole(req: AuthRequest, res: Response): Promise<void>;
export declare function deleteRole(req: AuthRequest, res: Response): Promise<void>;
export declare function updateRolePermissions(req: AuthRequest, res: Response): Promise<void>;
export declare function listApprovalLevels(_req: AuthRequest, res: Response): Promise<void>;
export declare function createApprovalLevel(req: AuthRequest, res: Response): Promise<void>;
export declare function updateApprovalLevel(req: AuthRequest, res: Response): Promise<void>;
export declare function deleteApprovalLevel(req: AuthRequest, res: Response): Promise<void>;
export declare function reorderApprovalLevel(req: AuthRequest, res: Response): Promise<void>;
//# sourceMappingURL=admin.controller.d.ts.map