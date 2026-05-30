"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
const express_1 = require("express");
const dashboard_controller_1 = require("../controllers/dashboard.controller");
const auth_middleware_1 = require("../middleware/auth.middleware");
const router = (0, express_1.Router)();
router.use(auth_middleware_1.authenticateUser);
// Dashboard
router.get('/overview', dashboard_controller_1.getDashboardOverview);
router.get('/my-tasks', dashboard_controller_1.getMyTasks);
// Reports
router.get('/rfq-status', dashboard_controller_1.getRFQStatusReport);
// Spend Overview
router.get('/spend-overview', dashboard_controller_1.getSpendOverview);
// Notifications
router.get('/notifications', dashboard_controller_1.getNotifications);
router.put('/notifications/:id/read', dashboard_controller_1.markNotificationRead);
router.put('/notifications/read-all', dashboard_controller_1.markAllNotificationsRead);
// SSE real-time stream
router.get('/stream', dashboard_controller_1.sseStream);
exports.default = router;
//# sourceMappingURL=dashboard.routes.js.map