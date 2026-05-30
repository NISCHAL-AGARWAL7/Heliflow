import { Response } from 'express';
export declare function sendSuccess<T>(res: Response, data: T, message?: string, statusCode?: number): void;
export declare function sendError(res: Response, error: string, code: string, statusCode?: number): void;
export declare function generateRFQNumber(): string;
export declare function generatePONumber(): string;
export declare function generatePaymentNumber(): string;
export declare function generateSONumber(): string;
export declare function generateTempPassword(length?: number): string;
export declare function parsePagination(query: Record<string, unknown>): {
    page: number;
    limit: number;
    skip: number;
};
//# sourceMappingURL=response.d.ts.map