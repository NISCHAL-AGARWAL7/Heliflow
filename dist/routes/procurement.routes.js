"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
const express_1 = require("express");
const vendor_controller_1 = require("../controllers/vendor.controller");
const auth_middleware_1 = require("../middleware/auth.middleware");
const router = (0, express_1.Router)();
router.use(auth_middleware_1.authenticateUser, (0, auth_middleware_1.requireRole)('purchase_clerk', 'admin'));
router.get('/vendor-approval-queue', vendor_controller_1.getApprovalQueue);
router.get('/onboarding-invitations', vendor_controller_1.listOnboardingInvitations);
router.post('/onboarding-invitations', vendor_controller_1.sendOnboardingInvitation);
router.post('/onboarding-invitations/:vendorId/resend', vendor_controller_1.resendOnboardingInvitation);
router.delete('/onboarding-invitations/:vendorId', vendor_controller_1.deleteOnboardingInvitation);
router.post('/approve-vendor/:vendorId', vendor_controller_1.approveVendor);
router.post('/reject-vendor/:vendorId', vendor_controller_1.rejectVendor);
exports.default = router;
//# sourceMappingURL=procurement.routes.js.map