"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
// ============================================================
// routes/admin.routes.ts — User Management, Roles, Permissions, Approval Levels
// ============================================================
const express_1 = require("express");
const multer_1 = __importDefault(require("multer"));
const admin_controller_1 = require("../controllers/admin.controller");
const auth_middleware_1 = require("../middleware/auth.middleware");
const router = (0, express_1.Router)();
const upload = (0, multer_1.default)({
    storage: multer_1.default.memoryStorage(),
    limits: { fileSize: 5 * 1024 * 1024 },
});
// All admin routes require authentication
router.use(auth_middleware_1.authenticateUser);
// ── User Management ─────────────────────────────────────────────────────────
router.get('/users', (0, auth_middleware_1.requireRole)('Super Admin', 'Administrator'), admin_controller_1.listUsers);
router.post('/users', (0, auth_middleware_1.requireRole)('Super Admin', 'Administrator'), upload.fields([
    { name: 'aadhaar', maxCount: 1 },
    { name: 'pan', maxCount: 1 },
    { name: 'offerLetter', maxCount: 1 },
]), admin_controller_1.createUser);
router.put('/users/:id', (0, auth_middleware_1.requireRole)('Super Admin', 'Administrator'), admin_controller_1.updateUser);
router.delete('/users/:id', (0, auth_middleware_1.requireRole)('Super Admin', 'Administrator'), admin_controller_1.deleteUser);
router.put('/users/:id/toggle-status', (0, auth_middleware_1.requireRole)('Super Admin', 'Administrator'), admin_controller_1.toggleUserStatus);
// ── Roles & Permissions ─────────────────────────────────────────────────────
router.get('/roles', (0, auth_middleware_1.requireRole)('Super Admin', 'Administrator'), admin_controller_1.listRoles);
router.post('/roles', (0, auth_middleware_1.requireRole)('Super Admin', 'Administrator'), admin_controller_1.createRole);
router.put('/roles/:id', (0, auth_middleware_1.requireRole)('Super Admin'), admin_controller_1.updateRole);
router.delete('/roles/:id', (0, auth_middleware_1.requireRole)('Super Admin'), admin_controller_1.deleteRole);
router.put('/roles/:id/permissions', (0, auth_middleware_1.requireRole)('Super Admin', 'Administrator'), admin_controller_1.updateRolePermissions);
// ── Approval Levels ─────────────────────────────────────────────────────────
router.get('/approval-levels', (0, auth_middleware_1.requireRole)('Super Admin', 'Administrator'), admin_controller_1.listApprovalLevels);
router.post('/approval-levels', (0, auth_middleware_1.requireRole)('Super Admin', 'Administrator'), admin_controller_1.createApprovalLevel);
router.put('/approval-levels/:id', (0, auth_middleware_1.requireRole)('Super Admin', 'Administrator'), admin_controller_1.updateApprovalLevel);
router.delete('/approval-levels/:id', (0, auth_middleware_1.requireRole)('Super Admin', 'Administrator'), admin_controller_1.deleteApprovalLevel);
router.put('/approval-levels/:id/reorder', (0, auth_middleware_1.requireRole)('Super Admin', 'Administrator'), admin_controller_1.reorderApprovalLevel);
exports.default = router;
//# sourceMappingURL=admin.routes.js.map