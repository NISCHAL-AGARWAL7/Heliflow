import { Router } from 'express';
import {
  createRFQ, listRFQs, getRFQ, updateRFQ, deleteRFQ, sendRFQ,
  addVendors, removeVendor, selectQuotation, approveRFQ,
  listQuotations, compareQuotations,
} from '../controllers/rfq.controller';
import { authenticateUser } from '../middleware/auth.middleware';
import { requireRole } from '../middleware/auth.middleware';
import { auditLog } from '../middleware/audit.middleware';

const router = Router();

router.use(authenticateUser);

router.post('/', requireRole('purchase_clerk', 'admin'), auditLog('RFQ_CREATE', 'RFQ'), createRFQ);
router.get('/', listRFQs);
router.get('/:id', getRFQ);
router.put('/:id', requireRole('purchase_clerk', 'admin'), updateRFQ);
router.delete('/:id', requireRole('purchase_clerk', 'admin'), deleteRFQ);
router.post('/:id/send', requireRole('purchase_clerk', 'admin'), sendRFQ);
router.post('/:id/vendors', requireRole('purchase_clerk', 'admin'), addVendors);
router.delete('/:id/vendors/:vendorId', requireRole('purchase_clerk', 'admin'), removeVendor);

// Quotation evaluation
router.get('/:rfqId/quotations', listQuotations);
router.post('/:rfqId/compare', compareQuotations);
router.post('/:rfqId/select-quotation', requireRole('purchase_clerk', 'admin'), selectQuotation);
router.post('/:rfqId/approve', requireRole('finance_approver', 'admin'), approveRFQ);

export default router;
