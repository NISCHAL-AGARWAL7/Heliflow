import { Router } from 'express';
import {
  getApprovalQueue,
  approveVendor,
  rejectVendor,
  listOnboardingInvitations,
  sendOnboardingInvitation,
  resendOnboardingInvitation,
  deleteOnboardingInvitation,
} from '../controllers/vendor.controller';
import { authenticateUser, requireRole } from '../middleware/auth.middleware';

const router = Router();

router.use(authenticateUser, requireRole('purchase_clerk', 'admin'));

router.get('/vendor-approval-queue', getApprovalQueue);
router.get('/onboarding-invitations', listOnboardingInvitations);
router.post('/onboarding-invitations', sendOnboardingInvitation);
router.post('/onboarding-invitations/:vendorId/resend', resendOnboardingInvitation);
router.delete('/onboarding-invitations/:vendorId', deleteOnboardingInvitation);
router.post('/approve-vendor/:vendorId', approveVendor);
router.post('/reject-vendor/:vendorId', rejectVendor);

export default router;
