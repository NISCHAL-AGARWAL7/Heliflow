"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
const express_1 = require("express");
const rfq_controller_1 = require("../controllers/rfq.controller");
const auth_middleware_1 = require("../middleware/auth.middleware");
const auth_middleware_2 = require("../middleware/auth.middleware");
const audit_middleware_1 = require("../middleware/audit.middleware");
const router = (0, express_1.Router)();
router.use(auth_middleware_1.authenticateUser);
router.post('/', (0, auth_middleware_2.requireRole)('purchase_clerk', 'admin'), (0, audit_middleware_1.auditLog)('RFQ_CREATE', 'RFQ'), rfq_controller_1.createRFQ);
router.get('/', rfq_controller_1.listRFQs);
router.get('/:id', rfq_controller_1.getRFQ);
router.put('/:id', (0, auth_middleware_2.requireRole)('purchase_clerk', 'admin'), rfq_controller_1.updateRFQ);
router.delete('/:id', (0, auth_middleware_2.requireRole)('purchase_clerk', 'admin'), rfq_controller_1.deleteRFQ);
router.post('/:id/send', (0, auth_middleware_2.requireRole)('purchase_clerk', 'admin'), rfq_controller_1.sendRFQ);
router.post('/:id/vendors', (0, auth_middleware_2.requireRole)('purchase_clerk', 'admin'), rfq_controller_1.addVendors);
router.delete('/:id/vendors/:vendorId', (0, auth_middleware_2.requireRole)('purchase_clerk', 'admin'), rfq_controller_1.removeVendor);
// Quotation evaluation
router.get('/:rfqId/quotations', rfq_controller_1.listQuotations);
router.post('/:rfqId/compare', rfq_controller_1.compareQuotations);
router.post('/:rfqId/select-quotation', (0, auth_middleware_2.requireRole)('purchase_clerk', 'admin'), rfq_controller_1.selectQuotation);
router.post('/:rfqId/approve', (0, auth_middleware_2.requireRole)('finance_approver', 'admin'), rfq_controller_1.approveRFQ);
exports.default = router;
//# sourceMappingURL=rfq.routes.js.map