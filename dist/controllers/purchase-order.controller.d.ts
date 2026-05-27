import { Response } from 'express';
import { AuthRequest } from '../types';
export declare function createPurchaseOrder(req: AuthRequest, res: Response): Promise<void>;
export declare function sendPurchaseOrder(req: AuthRequest, res: Response): Promise<void>;
/**
 * Creates a GoodsReceivedNote with line items.
 * Body: { items: [{ itemName, orderedQty, receivedQty, acceptedQty, rejectedQty?, unit?, remarks? }], notes? }
 */
export declare function receiveGoods(req: AuthRequest, res: Response): Promise<void>;
export declare function listPurchaseOrders(req: AuthRequest, res: Response): Promise<void>;
export declare function getPurchaseOrder(req: AuthRequest, res: Response): Promise<void>;
export declare function updatePOStatus(req: AuthRequest, res: Response): Promise<void>;
export declare function erpHealthCheck(req: AuthRequest, res: Response): Promise<void>;
//# sourceMappingURL=purchase-order.controller.d.ts.map