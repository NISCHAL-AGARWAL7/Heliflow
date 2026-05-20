// ============================================================
// routes/approvals.routes.ts — Approval workflow endpoints
// ============================================================
import { Router } from 'express';
import {
  listApprovals,
  approveRequest,
  rejectRequest,
  returnRequest,
  getApprovalChain,
} from '../controllers/approvals.controller';
import { authenticateUser } from '../middleware/auth.middleware';

const router = Router();

router.use(authenticateUser);

router.get('/', listApprovals);
router.get('/:module/:referenceId/chain', getApprovalChain);
router.post('/:id/approve', approveRequest);
router.post('/:id/reject', rejectRequest);
router.post('/:id/return', returnRequest);

export default router;
