import { Router } from 'express';
import multer from 'multer';
import {
  vendorLogin,
  vendorMagicLogin,
  acceptInvitation,
  declineInvitation,
  uploadOnboardingDocuments,
  createVendor,
  updateVendor,
  deleteVendor,
  listVendors,
  bulkImportVendors,
  validatePasswordSetupToken,
  completePasswordSetup,
  vendorChangePassword,
  resendPasswordSetup,
} from '../controllers/vendor.controller';
import {
  vendorListRFQs,
  vendorListQuotations,
  vendorGetRFQ,
  submitQuotation,
  updateQuotation,
  vendorGetERPData,
  vendorGetNotifications,
  vendorMarkNotificationRead,
  vendorMarkAllNotificationsRead,
  vendorDeleteAllNotifications,
} from '../controllers/vendor-portal.controller';
import { vendorGetProfile, vendorUpdateBanking, vendorUploadDocument } from '../controllers/vendor-portal.controller';
import { authenticateUser, authenticateVendor, requireRole } from '../middleware/auth.middleware';
import { authLimiter, vendorLimiter, quotationLimiter, bulkImportLimiter } from '../middleware/rate-limit.middleware';

const router = Router();
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 5 * 1024 * 1024 } });

// ── Public invitation endpoints ─────────────────────────────────────────────
router.get('/accept-invitation', acceptInvitation);
router.get('/decline-invitation', declineInvitation);
router.post('/onboarding-documents', upload.array('documents', 10), uploadOnboardingDocuments);

// ── Vendor auth ─────────────────────────────────────────────────────────────
router.post('/auth/login', authLimiter, vendorLogin);
router.post('/auth/magic', authLimiter, vendorMagicLogin);
router.get('/password-setup/validate', authLimiter, validatePasswordSetupToken);
router.post('/password-setup', authLimiter, completePasswordSetup);
router.post('/auth/change-password', vendorLimiter, authenticateVendor, vendorChangePassword);

// ── Vendor portal (authenticated vendor) ────────────────────────────────────
router.get('/rfqs', vendorLimiter, authenticateVendor, vendorListRFQs);
router.get('/quotations', vendorLimiter, authenticateVendor, vendorListQuotations);
router.get('/rfqs/:rfqId', vendorLimiter, authenticateVendor, vendorGetRFQ);
router.post('/rfqs/:rfqId/quotations', quotationLimiter, authenticateVendor, submitQuotation);
router.put('/rfqs/:rfqId/quotations', vendorLimiter, authenticateVendor, updateQuotation);
router.get('/erp-data', vendorLimiter, authenticateVendor, vendorGetERPData);
router.get('/profile', vendorLimiter, authenticateVendor, vendorGetProfile);
router.put('/profile/banking', vendorLimiter, authenticateVendor, vendorUpdateBanking);
router.post('/profile/documents', vendorLimiter, authenticateVendor, upload.single('document'), vendorUploadDocument);

// ── Vendor notifications ────────────────────────────────────────────────────
router.get('/notifications', vendorLimiter, authenticateVendor, vendorGetNotifications);
router.put('/notifications/read-all', vendorLimiter, authenticateVendor, vendorMarkAllNotificationsRead);
router.delete('/notifications', vendorLimiter, authenticateVendor, vendorDeleteAllNotifications);
router.put('/notifications/:notificationId/read', vendorLimiter, authenticateVendor, vendorMarkNotificationRead);

// ── Internal: vendor management (clerk/admin) ────────────────────────────────
router.post('/', authenticateUser, requireRole('purchase_clerk', 'admin'), createVendor);
router.put('/:vendorId', authenticateUser, requireRole('purchase_clerk', 'admin'), updateVendor);
router.delete('/:vendorId', authenticateUser, requireRole('purchase_clerk', 'admin'), deleteVendor);
router.post('/:vendorId/resend-password-setup', authenticateUser, requireRole('purchase_clerk', 'admin'), resendPasswordSetup);
router.get('/', authenticateUser, listVendors);
router.post(
  '/bulk-import',
  authenticateUser,
  requireRole('purchase_clerk', 'admin'),
  bulkImportLimiter,
  upload.single('file'),
  bulkImportVendors
);

export default router;
