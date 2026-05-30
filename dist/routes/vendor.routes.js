"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
const express_1 = require("express");
const multer_1 = __importDefault(require("multer"));
const vendor_controller_1 = require("../controllers/vendor.controller");
const vendor_portal_controller_1 = require("../controllers/vendor-portal.controller");
const vendor_portal_controller_2 = require("../controllers/vendor-portal.controller");
const auth_middleware_1 = require("../middleware/auth.middleware");
const rate_limit_middleware_1 = require("../middleware/rate-limit.middleware");
const router = (0, express_1.Router)();
const upload = (0, multer_1.default)({ storage: multer_1.default.memoryStorage(), limits: { fileSize: 5 * 1024 * 1024 } });
// ── Public invitation endpoints ─────────────────────────────────────────────
router.get('/accept-invitation', vendor_controller_1.acceptInvitation);
router.get('/decline-invitation', vendor_controller_1.declineInvitation);
router.post('/onboarding-documents', upload.array('documents', 10), vendor_controller_1.uploadOnboardingDocuments);
// ── Vendor auth ─────────────────────────────────────────────────────────────
router.post('/auth/login', rate_limit_middleware_1.authLimiter, vendor_controller_1.vendorLogin);
router.post('/auth/magic', rate_limit_middleware_1.authLimiter, vendor_controller_1.vendorMagicLogin);
router.get('/password-setup/validate', rate_limit_middleware_1.authLimiter, vendor_controller_1.validatePasswordSetupToken);
router.post('/password-setup', rate_limit_middleware_1.authLimiter, vendor_controller_1.completePasswordSetup);
router.post('/auth/change-password', rate_limit_middleware_1.vendorLimiter, auth_middleware_1.authenticateVendor, vendor_controller_1.vendorChangePassword);
// ── Vendor portal (authenticated vendor) ────────────────────────────────────
router.get('/rfqs', rate_limit_middleware_1.vendorLimiter, auth_middleware_1.authenticateVendor, vendor_portal_controller_1.vendorListRFQs);
router.get('/quotations', rate_limit_middleware_1.vendorLimiter, auth_middleware_1.authenticateVendor, vendor_portal_controller_1.vendorListQuotations);
router.get('/rfqs/:rfqId', rate_limit_middleware_1.vendorLimiter, auth_middleware_1.authenticateVendor, vendor_portal_controller_1.vendorGetRFQ);
router.post('/rfqs/:rfqId/quotations', rate_limit_middleware_1.quotationLimiter, auth_middleware_1.authenticateVendor, vendor_portal_controller_1.submitQuotation);
router.put('/rfqs/:rfqId/quotations', rate_limit_middleware_1.vendorLimiter, auth_middleware_1.authenticateVendor, vendor_portal_controller_1.updateQuotation);
router.get('/erp-data', rate_limit_middleware_1.vendorLimiter, auth_middleware_1.authenticateVendor, vendor_portal_controller_1.vendorGetERPData);
router.get('/profile', rate_limit_middleware_1.vendorLimiter, auth_middleware_1.authenticateVendor, vendor_portal_controller_2.vendorGetProfile);
router.put('/profile/banking', rate_limit_middleware_1.vendorLimiter, auth_middleware_1.authenticateVendor, vendor_portal_controller_2.vendorUpdateBanking);
router.post('/profile/documents', rate_limit_middleware_1.vendorLimiter, auth_middleware_1.authenticateVendor, upload.single('document'), vendor_portal_controller_2.vendorUploadDocument);
// ── Vendor notifications ────────────────────────────────────────────────────
router.get('/notifications', rate_limit_middleware_1.vendorLimiter, auth_middleware_1.authenticateVendor, vendor_portal_controller_1.vendorGetNotifications);
router.put('/notifications/read-all', rate_limit_middleware_1.vendorLimiter, auth_middleware_1.authenticateVendor, vendor_portal_controller_1.vendorMarkAllNotificationsRead);
router.delete('/notifications', rate_limit_middleware_1.vendorLimiter, auth_middleware_1.authenticateVendor, vendor_portal_controller_1.vendorDeleteAllNotifications);
router.put('/notifications/:notificationId/read', rate_limit_middleware_1.vendorLimiter, auth_middleware_1.authenticateVendor, vendor_portal_controller_1.vendorMarkNotificationRead);
// ── Internal: vendor management (clerk/admin) ────────────────────────────────
router.post('/', auth_middleware_1.authenticateUser, (0, auth_middleware_1.requireRole)('purchase_clerk', 'admin'), vendor_controller_1.createVendor);
router.put('/:vendorId', auth_middleware_1.authenticateUser, (0, auth_middleware_1.requireRole)('purchase_clerk', 'admin'), vendor_controller_1.updateVendor);
router.delete('/:vendorId', auth_middleware_1.authenticateUser, (0, auth_middleware_1.requireRole)('purchase_clerk', 'admin'), vendor_controller_1.deleteVendor);
router.post('/:vendorId/resend-password-setup', auth_middleware_1.authenticateUser, (0, auth_middleware_1.requireRole)('purchase_clerk', 'admin'), vendor_controller_1.resendPasswordSetup);
router.get('/', auth_middleware_1.authenticateUser, vendor_controller_1.listVendors);
router.post('/bulk-import', auth_middleware_1.authenticateUser, (0, auth_middleware_1.requireRole)('purchase_clerk', 'admin'), rate_limit_middleware_1.bulkImportLimiter, upload.single('file'), vendor_controller_1.bulkImportVendors);
exports.default = router;
//# sourceMappingURL=vendor.routes.js.map