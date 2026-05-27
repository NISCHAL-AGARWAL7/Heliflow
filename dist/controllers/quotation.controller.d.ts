import { Response } from 'express';
import { AuthRequest } from '../types';
export declare function listQuotations(req: AuthRequest, res: Response): Promise<void>;
export declare function getQuotation(req: AuthRequest, res: Response): Promise<void>;
export declare function updateQuotationStatus(req: AuthRequest, res: Response): Promise<void>;
export declare function sendQuotationToApproval(req: AuthRequest, res: Response): Promise<void>;
//# sourceMappingURL=quotation.controller.d.ts.map