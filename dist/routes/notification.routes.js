"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
// ============================================================
// routes/notification.routes.ts — User notification routes
// ============================================================
const express_1 = require("express");
const notification_controller_1 = require("../controllers/notification.controller");
const auth_middleware_1 = require("../middleware/auth.middleware");
const router = (0, express_1.Router)();
router.use(auth_middleware_1.authenticateUser);
router.get('/', notification_controller_1.listNotifications);
router.get('/unread-count', notification_controller_1.getUnreadCount);
router.put('/read-all', notification_controller_1.markAllRead);
router.delete('/', notification_controller_1.deleteAllNotifications);
router.put('/:id/read', notification_controller_1.markRead);
exports.default = router;
//# sourceMappingURL=notification.routes.js.map