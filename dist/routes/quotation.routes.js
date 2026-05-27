"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
// ============================================================
// routes/quotation.routes.ts — Standalone quotation routes
// ============================================================
const express_1 = require("express");
const quotation_controller_1 = require("../controllers/quotation.controller");
const auth_middleware_1 = require("../middleware/auth.middleware");
const router = (0, express_1.Router)();
router.use(auth_middleware_1.authenticateUser);
router.get('/', quotation_controller_1.listQuotations);
router.get('/:id', quotation_controller_1.getQuotation);
router.put('/:id/status', quotation_controller_1.updateQuotationStatus);
router.post('/:id/send-approval', quotation_controller_1.sendQuotationToApproval);
exports.default = router;
//# sourceMappingURL=quotation.routes.js.map