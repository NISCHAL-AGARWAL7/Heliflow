import { Router } from 'express';
import {
  getDashboardOverview,
  getMyTasks,
  getRFQStatusReport,
  getNotifications,
  markNotificationRead,
  markAllNotificationsRead,
  getSpendOverview,
  sseStream,
} from '../controllers/dashboard.controller';
import { authenticateUser } from '../middleware/auth.middleware';

const router = Router();

router.use(authenticateUser);

// Dashboard
router.get('/overview', getDashboardOverview);
router.get('/my-tasks', getMyTasks);

// Reports
router.get('/rfq-status', getRFQStatusReport);

// Spend Overview
router.get('/spend-overview', getSpendOverview);

// Notifications
router.get('/notifications', getNotifications);
router.put('/notifications/:id/read', markNotificationRead);
router.put('/notifications/read-all', markAllNotificationsRead);

// SSE real-time stream
router.get('/stream', sseStream);

export default router;
