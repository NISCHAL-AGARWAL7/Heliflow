import { Router } from 'express';
import {
  createPurchaseOrder,
  sendPurchaseOrder,
  listPurchaseOrders,
  getPurchaseOrder,
  updatePOStatus,
  erpHealthCheck,
  receiveGoods,
} from '../controllers/purchase-order.controller';
import { authenticateUser, requireRole } from '../middleware/auth.middleware';

const router = Router();

router.use(authenticateUser);

router.post('/', requireRole('purchase_clerk', 'admin'), createPurchaseOrder);
router.get('/', listPurchaseOrders);
router.get('/erp/health', erpHealthCheck);
router.get('/:poId', getPurchaseOrder);
router.post('/:poId/send', requireRole('purchase_clerk', 'admin'), sendPurchaseOrder);
router.post('/:poId/grn', requireRole('purchase_clerk', 'admin'), receiveGoods);
router.put('/:poId/status', requireRole('purchase_clerk', 'admin', 'finance_approver'), updatePOStatus);

export default router;

