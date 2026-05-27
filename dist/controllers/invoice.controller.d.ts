import { Response } from 'express';
import { AuthRequest } from '../types';
/**
 * Pulls invoices from the active ERP for all vendors with POs in GRN_RECEIVED
 * or INVOICED status. New invoices are stored locally in DRAFT status,
 * waiting for AP Clerk registration.
 */
export declare function syncInvoicesFromERP(req: AuthRequest, res: Response): Promise<void>;
/**
 * Finance Clerk reviews the synced invoice and formally registers it.
 * This moves the status from DRAFT → REGISTERED and triggers 3-way matching.
 */
export declare function registerInvoice(req: AuthRequest, res: Response): Promise<void>;
/**
 * Finance Manager reviews the 3-way match and posts the invoice.
 * This moves REGISTERED → POSTED and initiates the multi-level approval chain.
 * Value-based routing: document amount determines how many approval levels.
 */
export declare function postInvoice(req: AuthRequest, res: Response): Promise<void>;
/**
 * Manually re-trigger 3-way matching (e.g. after GRN update).
 */
export declare function runThreeWayMatch(req: AuthRequest, res: Response): Promise<void>;
export declare function listInvoices(req: AuthRequest, res: Response): Promise<void>;
export declare function getInvoice(req: AuthRequest, res: Response): Promise<void>;
export declare function updateInvoiceStatus(req: AuthRequest, res: Response): Promise<void>;
/**
 * After approval chain completes, this posts the approved document back to ERP.
 * Called either manually by finance or automatically on approval complete.
 */
export declare function postInvoiceToERP(req: AuthRequest, res: Response): Promise<void>;
//# sourceMappingURL=invoice.controller.d.ts.map