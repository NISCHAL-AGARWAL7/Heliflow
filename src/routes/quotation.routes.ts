// ============================================================
// routes/quotation.routes.ts — Standalone quotation routes
// ============================================================
import { Router } from 'express';
import {
  listQuotations,
  getQuotation,
  updateQuotationStatus,
  sendQuotationToApproval,
} from '../controllers/quotation.controller';
import { authenticateUser } from '../middleware/auth.middleware';

const router = Router();

router.use(authenticateUser);

router.get('/', listQuotations);
router.get('/:id', getQuotation);
router.put('/:id/status', updateQuotationStatus);
router.post('/:id/send-approval', sendQuotationToApproval);

export default router;
