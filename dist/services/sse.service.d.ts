import { Response } from 'express';
declare class SSEService {
    private clients;
    addClient(userId: number, res: Response): void;
    removeClient(userId: number, res: Response): void;
    sendToUser(userId: number, event: string, data: unknown): void;
    broadcast(event: string, data: unknown): void;
    getConnectedCount(): number;
}
export declare const sseService: SSEService;
export declare const SSE_EVENTS: {
    NOTIFICATION: string;
    RFQ_STATUS_CHANGED: string;
    QUOTATION_RECEIVED: string;
    PO_CREATED: string;
    VENDOR_APPROVED: string;
    APPROVAL_REQUIRED: string;
    ERP_SYNC_COMPLETE: string;
    APPROVAL_LEVEL_COMPLETE: string;
    APPROVAL_CHAIN_COMPLETE: string;
    APPROVAL_AUTO_FORWARDED: string;
    APPROVAL_DEADLINE_WARNING: string;
    QUOTATION_STATUS_CHANGED: string;
    VENDOR_NOTIFICATION: string;
};
export {};
//# sourceMappingURL=sse.service.d.ts.map