import { Router } from 'express';
import multer from 'multer';
import {
  vendorLogin,
  acceptInvitation,
  declineInvitation,
  createVendor,
  listVendors,
  bulkImportVendors,
} from '../controllers/vendor.controller';
import {
  vendorListRFQs,
  vendorGetRFQ,
  submitQuotation,
  updateQuotation,
  vendorGetERPData,
  vendorGetNotifications,
  vendorMarkNotificationRead,
  vendorMarkAllNotificationsRead,
} from '../controllers/vendor-portal.controller';
import { authenticateUser, authenticateVendor, requireRole } from '../middleware/auth.middleware';
import { authLimiter, vendorLimiter, quotationLimiter, bulkImportLimiter } from '../middleware/rate-limit.middleware';

const router = Router();
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 5 * 1024 * 1024 } });

// ── Public invitation endpoints ─────────────────────────────────────────────
router.get('/accept-invitation', acceptInvitation);
router.get('/decline-invitation', declineInvitation);

// ── Vendor auth ─────────────────────────────────────────────────────────────
router.post('/auth/login', authLimiter, vendorLogin);

// ── Vendor portal (authenticated vendor) ────────────────────────────────────
router.get('/rfqs', vendorLimiter, authenticateVendor, vendorListRFQs);
router.get('/rfqs/:rfqId', vendorLimiter, authenticateVendor, vendorGetRFQ);
router.post('/rfqs/:rfqId/quotations', quotationLimiter, authenticateVendor, submitQuotation);
router.put('/rfqs/:rfqId/quotations', vendorLimiter, authenticateVendor, updateQuotation);
router.get('/erp-data', vendorLimiter, authenticateVendor, vendorGetERPData);

// ── Vendor notifications ────────────────────────────────────────────────────
router.get('/notifications', vendorLimiter, authenticateVendor, vendorGetNotifications);
router.put('/notifications/read-all', vendorLimiter, authenticateVendor, vendorMarkAllNotificationsRead);
router.put('/notifications/:notificationId/read', vendorLimiter, authenticateVendor, vendorMarkNotificationRead);

// ── Internal: vendor management (clerk/admin) ────────────────────────────────
router.post('/', authenticateUser, requireRole('purchase_clerk', 'admin'), createVendor);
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
