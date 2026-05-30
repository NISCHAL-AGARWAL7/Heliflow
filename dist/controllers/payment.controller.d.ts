import { Response } from 'express';
import { AuthRequest } from '../types';
export declare function createPayment(req: AuthRequest, res: Response): Promise<void>;
export declare function listPayments(req: AuthRequest, res: Response): Promise<void>;
export declare function getPayment(req: AuthRequest, res: Response): Promise<void>;
export declare function updatePaymentStatus(req: AuthRequest, res: Response): Promise<void>;
//# sourceMappingURL=payment.controller.d.ts.map