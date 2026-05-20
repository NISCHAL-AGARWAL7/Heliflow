// ============================================================
// routes/invoice.routes.ts — Full AP Workflow endpoints
// ============================================================
import { Router } from 'express';
import {
  syncInvoicesFromERP,
  registerInvoice,
  postInvoice,
  runThreeWayMatch,
  listInvoices,
  getInvoice,
  updateInvoiceStatus,
  postInvoiceToERP,
} from '../controllers/invoice.controller';
import { authenticateUser, requireRole } from '../middleware/auth.middleware';

const router = Router();

router.use(authenticateUser);

// Sync invoices from ERP
router.post('/sync', requireRole('purchase_clerk', 'admin', 'finance_approver'), syncInvoicesFromERP);

// List all invoices (AP page)
router.get('/', listInvoices);

// Get invoice details
router.get('/:id', getInvoice);

// Step 1: AP Invoice Registration (Finance Clerk / AP Clerk)
router.post('/:id/register', requireRole('purchase_clerk', 'admin', 'finance_approver'), registerInvoice);

// Step 2: AP Invoice Posting (Finance Manager)
router.post('/:id/post', requireRole('finance_manager', 'finance_approver', 'admin'), postInvoice);

// Re-run 3-way matching manually
router.post('/:id/match', requireRole('purchase_clerk', 'finance_approver', 'admin'), runThreeWayMatch);

// Post approved invoice to ERP
router.post('/:id/post-to-erp', requireRole('finance_approver', 'admin'), postInvoiceToERP);

// Manual status update
router.put('/:id/status', requireRole('finance_approver', 'admin'), updateInvoiceStatus);

export default router;
