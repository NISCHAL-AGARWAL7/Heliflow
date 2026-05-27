import { Response, NextFunction } from 'express';
import { AuthRequest } from '../types';
export declare function auditLog(action: string, module?: string): (req: AuthRequest, res: Response, next: NextFunction) => Promise<void>;
export declare function createAuditEntry(userId: number | null, action: string, module?: string): Promise<void>;
//# sourceMappingURL=audit.middleware.d.ts.map