import { Router } from 'express';
import { erpHealth, sysproMockOverview, sysproSyncToHeliflow } from '../controllers/erp.controller';
import { authenticateUser, requireRole } from '../middleware/auth.middleware';

const router = Router();

router.get('/health', erpHealth);
router.get('/syspro/overview', sysproMockOverview);

router.post(
  '/syspro/sync',
  authenticateUser,
  requireRole('admin', 'Super Admin', 'purchase_clerk', 'Procurement Manager'),
  sysproSyncToHeliflow
);

export default router;
