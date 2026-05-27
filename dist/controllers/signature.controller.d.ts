import { Response } from 'express';
import { AuthRequest } from '../types';
export declare function listSignatures(req: AuthRequest, res: Response): Promise<void>;
export declare function createSignature(req: AuthRequest, res: Response): Promise<void>;
export declare function deleteSignature(req: AuthRequest, res: Response): Promise<void>;
export declare function setDefaultSignature(req: AuthRequest, res: Response): Promise<void>;
export declare function signDocument(req: AuthRequest, res: Response): Promise<void>;
export declare function getDocumentSignatures(req: AuthRequest, res: Response): Promise<void>;
//# sourceMappingURL=signature.controller.d.ts.map