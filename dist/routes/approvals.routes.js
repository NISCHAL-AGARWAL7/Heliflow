"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
// ============================================================
// routes/approvals.routes.ts — Approval workflow endpoints
// ============================================================
const express_1 = require("express");
const approvals_controller_1 = require("../controllers/approvals.controller");
const auth_middleware_1 = require("../middleware/auth.middleware");
const router = (0, express_1.Router)();
router.use(auth_middleware_1.authenticateUser);
router.get('/', approvals_controller_1.listApprovals);
router.get('/:module/:referenceId/chain', approvals_controller_1.getApprovalChain);
router.post('/:id/approve', approvals_controller_1.approveRequest);
router.post('/:id/reject', approvals_controller_1.rejectRequest);
router.post('/:id/return', approvals_controller_1.returnRequest);
exports.default = router;
//# sourceMappingURL=approvals.routes.js.map