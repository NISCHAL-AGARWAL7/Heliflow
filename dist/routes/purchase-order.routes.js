"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
const express_1 = require("express");
const purchase_order_controller_1 = require("../controllers/purchase-order.controller");
const auth_middleware_1 = require("../middleware/auth.middleware");
const router = (0, express_1.Router)();
router.use(auth_middleware_1.authenticateUser);
router.post('/', (0, auth_middleware_1.requireRole)('purchase_clerk', 'admin'), purchase_order_controller_1.createPurchaseOrder);
router.get('/', purchase_order_controller_1.listPurchaseOrders);
router.get('/erp/health', purchase_order_controller_1.erpHealthCheck);
router.get('/:poId', purchase_order_controller_1.getPurchaseOrder);
router.post('/:poId/send', (0, auth_middleware_1.requireRole)('purchase_clerk', 'admin'), purchase_order_controller_1.sendPurchaseOrder);
router.post('/:poId/grn', (0, auth_middleware_1.requireRole)('purchase_clerk', 'admin'), purchase_order_controller_1.receiveGoods);
router.put('/:poId/status', (0, auth_middleware_1.requireRole)('purchase_clerk', 'admin', 'finance_approver'), purchase_order_controller_1.updatePOStatus);
exports.default = router;
//# sourceMappingURL=purchase-order.routes.js.map