// ============================================================
// routes/admin.routes.ts — User Management, Roles, Permissions, Approval Levels
// ============================================================
import { Router } from 'express';
import multer from 'multer';
import {
  listUsers, createUser, updateUser, deleteUser, toggleUserStatus,
  listRoles, createRole, updateRole, deleteRole, updateRolePermissions,
  listApprovalLevels, createApprovalLevel, updateApprovalLevel,
  deleteApprovalLevel, reorderApprovalLevel,
} from '../controllers/admin.controller';
import { authenticateUser, requireRole } from '../middleware/auth.middleware';

const router = Router();
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 5 * 1024 * 1024 },
});

// All admin routes require authentication
router.use(authenticateUser);

// ── User Management ─────────────────────────────────────────────────────────
router.get('/users', requireRole('Super Admin', 'Administrator'), listUsers);
router.post(
  '/users',
  requireRole('Super Admin', 'Administrator'),
  upload.fields([
    { name: 'aadhaar', maxCount: 1 },
    { name: 'pan', maxCount: 1 },
    { name: 'offerLetter', maxCount: 1 },
  ]),
  createUser
);
router.put('/users/:id', requireRole('Super Admin', 'Administrator'), updateUser);
router.delete('/users/:id', requireRole('Super Admin', 'Administrator'), deleteUser);
router.put('/users/:id/toggle-status', requireRole('Super Admin', 'Administrator'), toggleUserStatus);

// ── Roles & Permissions ─────────────────────────────────────────────────────
router.get('/roles', requireRole('Super Admin', 'Administrator'), listRoles);
router.post('/roles', requireRole('Super Admin', 'Administrator'), createRole);
router.put('/roles/:id', requireRole('Super Admin'), updateRole);
router.delete('/roles/:id', requireRole('Super Admin'), deleteRole);
router.put('/roles/:id/permissions', requireRole('Super Admin', 'Administrator'), updateRolePermissions);

// ── Approval Levels ─────────────────────────────────────────────────────────
router.get('/approval-levels', requireRole('Super Admin', 'Administrator'), listApprovalLevels);
router.post('/approval-levels', requireRole('Super Admin', 'Administrator'), createApprovalLevel);
router.put('/approval-levels/:id', requireRole('Super Admin', 'Administrator'), updateApprovalLevel);
router.delete('/approval-levels/:id', requireRole('Super Admin', 'Administrator'), deleteApprovalLevel);
router.put('/approval-levels/:id/reorder', requireRole('Super Admin', 'Administrator'), reorderApprovalLevel);

export default router;
