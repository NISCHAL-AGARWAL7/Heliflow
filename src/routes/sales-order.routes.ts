import { Router } from 'express';
import {
  createSalesOrder,
  listSalesOrders,
  getSalesOrder,
  updateSalesOrderStatus,
} from '../controllers/sales-order.controller';
import { authenticateUser, requireRole } from '../middleware/auth.middleware';

const router = Router();

router.use(authenticateUser);

router.post('/', requireRole('sales_manager', 'admin'), createSalesOrder);
router.get('/', listSalesOrders);
router.get('/:id', getSalesOrder);
router.put('/:id/status', requireRole('sales_manager', 'admin'), updateSalesOrderStatus);

export default router;
