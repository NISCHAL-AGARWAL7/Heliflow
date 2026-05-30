import { Response } from 'express';
import { AuthRequest } from '../types';
export declare function createRFQ(req: AuthRequest, res: Response): Promise<void>;
export declare function listRFQs(req: AuthRequest, res: Response): Promise<void>;
export declare function getRFQ(req: AuthRequest, res: Response): Promise<void>;
export declare function updateRFQ(req: AuthRequest, res: Response): Promise<void>;
export declare function deleteRFQ(req: AuthRequest, res: Response): Promise<void>;
export declare function sendRFQ(req: AuthRequest, res: Response): Promise<void>;
export declare function addVendors(req: AuthRequest, res: Response): Promise<void>;
export declare function removeVendor(req: AuthRequest, res: Response): Promise<void>;
export declare function selectQuotation(req: AuthRequest, res: Response): Promise<void>;
export declare function approveRFQ(req: AuthRequest, res: Response): Promise<void>;
export declare function listQuotations(req: AuthRequest, res: Response): Promise<void>;
export declare function compareQuotations(req: AuthRequest, res: Response): Promise<void>;
//# sourceMappingURL=rfq.controller.d.ts.map