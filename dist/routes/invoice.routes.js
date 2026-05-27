"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
// ============================================================
// routes/invoice.routes.ts — Full AP Workflow endpoints
// ============================================================
const express_1 = require("express");
const invoice_controller_1 = require("../controllers/invoice.controller");
const auth_middleware_1 = require("../middleware/auth.middleware");
const router = (0, express_1.Router)();
router.use(auth_middleware_1.authenticateUser);
// Sync invoices from ERP
router.post('/sync', (0, auth_middleware_1.requireRole)('purchase_clerk', 'admin', 'finance_approver'), invoice_controller_1.syncInvoicesFromERP);
// List all invoices (AP page)
router.get('/', invoice_controller_1.listInvoices);
// Get invoice details
router.get('/:id', invoice_controller_1.getInvoice);
// Step 1: AP Invoice Registration (Finance Clerk / AP Clerk)
router.post('/:id/register', (0, auth_middleware_1.requireRole)('purchase_clerk', 'admin', 'finance_approver'), invoice_controller_1.registerInvoice);
// Step 2: AP Invoice Posting (Finance Manager)
router.post('/:id/post', (0, auth_middleware_1.requireRole)('finance_manager', 'finance_approver', 'admin'), invoice_controller_1.postInvoice);
// Re-run 3-way matching manually
router.post('/:id/match', (0, auth_middleware_1.requireRole)('purchase_clerk', 'finance_approver', 'admin'), invoice_controller_1.runThreeWayMatch);
// Post approved invoice to ERP
router.post('/:id/post-to-erp', (0, auth_middleware_1.requireRole)('finance_approver', 'admin'), invoice_controller_1.postInvoiceToERP);
// Manual status update
router.put('/:id/status', (0, auth_middleware_1.requireRole)('finance_approver', 'admin'), invoice_controller_1.updateInvoiceStatus);
exports.default = router;
//# sourceMappingURL=invoice.routes.js.map