"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
const express_1 = require("express");
const erp_controller_1 = require("../controllers/erp.controller");
const auth_middleware_1 = require("../middleware/auth.middleware");
const router = (0, express_1.Router)();
router.get('/health', erp_controller_1.erpHealth);
router.get('/syspro/overview', erp_controller_1.sysproMockOverview);
router.post('/syspro/sync', auth_middleware_1.authenticateUser, (0, auth_middleware_1.requireRole)('admin', 'Super Admin', 'purchase_clerk', 'Procurement Manager'), erp_controller_1.sysproSyncToHeliflow);
exports.default = router;
//# sourceMappingURL=erp.routes.js.map