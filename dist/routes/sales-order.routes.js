"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
const express_1 = require("express");
const sales_order_controller_1 = require("../controllers/sales-order.controller");
const auth_middleware_1 = require("../middleware/auth.middleware");
const router = (0, express_1.Router)();
router.use(auth_middleware_1.authenticateUser);
router.post('/', (0, auth_middleware_1.requireRole)('sales_manager', 'admin'), sales_order_controller_1.createSalesOrder);
router.get('/', sales_order_controller_1.listSalesOrders);
router.get('/:id', sales_order_controller_1.getSalesOrder);
router.put('/:id/status', (0, auth_middleware_1.requireRole)('sales_manager', 'admin'), sales_order_controller_1.updateSalesOrderStatus);
exports.default = router;
//# sourceMappingURL=sales-order.routes.js.map