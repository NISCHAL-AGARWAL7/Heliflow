import { Router } from 'express';
import { getApprovalQueue, approveVendor, rejectVendor } from '../controllers/vendor.controller';
import { authenticateUser, requireRole } from '../middleware/auth.middleware';

const router = Router();

router.use(authenticateUser, requireRole('purchase_clerk', 'admin'));

router.get('/vendor-approval-queue', getApprovalQueue);
router.post('/approve-vendor/:vendorId', approveVendor);
router.post('/reject-vendor/:vendorId', rejectVendor);

export default router;
