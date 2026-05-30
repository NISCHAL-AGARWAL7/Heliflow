import { Router } from 'express';
import {
  createPayment,
  listPayments,
  getPayment,
  updatePaymentStatus,
} from '../controllers/payment.controller';
import { authenticateUser, requireRole } from '../middleware/auth.middleware';

const router = Router();

router.use(authenticateUser);

router.post('/', requireRole('finance_approver', 'finance_manager', 'admin'), createPayment);
router.get('/', listPayments);
router.get('/:id', getPayment);
router.put('/:id/status', requireRole('finance_approver', 'finance_manager', 'admin'), updatePaymentStatus);

export default router;
