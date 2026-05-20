// ============================================================
// routes/notification.routes.ts — User notification routes
// ============================================================
import { Router } from 'express';
import {
  listNotifications,
  markRead,
  markAllRead,
  getUnreadCount,
} from '../controllers/notification.controller';
import { authenticateUser } from '../middleware/auth.middleware';

const router = Router();

router.use(authenticateUser);

router.get('/', listNotifications);
router.get('/unread-count', getUnreadCount);
router.put('/read-all', markAllRead);
router.put('/:id/read', markRead);

export default router;
