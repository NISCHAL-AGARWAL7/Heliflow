"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
const express_1 = require("express");
const payment_controller_1 = require("../controllers/payment.controller");
const auth_middleware_1 = require("../middleware/auth.middleware");
const router = (0, express_1.Router)();
router.use(auth_middleware_1.authenticateUser);
router.post('/', (0, auth_middleware_1.requireRole)('finance_approver', 'finance_manager', 'admin'), payment_controller_1.createPayment);
router.get('/', payment_controller_1.listPayments);
router.get('/:id', payment_controller_1.getPayment);
router.put('/:id/status', (0, auth_middleware_1.requireRole)('finance_approver', 'finance_manager', 'admin'), payment_controller_1.updatePaymentStatus);
exports.default = router;
//# sourceMappingURL=payment.routes.js.map