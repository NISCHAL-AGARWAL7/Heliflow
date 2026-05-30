"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.listNotifications = listNotifications;
exports.markRead = markRead;
exports.markAllRead = markAllRead;
exports.deleteAllNotifications = deleteAllNotifications;
exports.getUnreadCount = getUnreadCount;
const prisma_1 = require("../utils/prisma");
const response_1 = require("../utils/response");
// ─── List User Notifications ────────────────────────────────────────────────
async function listNotifications(req, res) {
    const userId = req.user.id;
    const { page, limit, skip } = (0, response_1.parsePagination)(req.query);
    const [notifications, total, unreadCount] = await Promise.all([
        prisma_1.prisma.notification.findMany({
            where: { userId },
            skip,
            take: limit,
            orderBy: { createdAt: 'desc' },
        }),
        prisma_1.prisma.notification.count({ where: { userId } }),
        prisma_1.prisma.notification.count({ where: { userId, isRead: false } }),
    ]);
    (0, response_1.sendSuccess)(res, { notifications, total, unreadCount, page, limit, pages: Math.ceil(total / limit) });
}
// ─── Mark Single Notification as Read ───────────────────────────────────────
async function markRead(req, res) {
    const notificationId = parseInt(req.params.id);
    const userId = req.user.id;
    const notification = await prisma_1.prisma.notification.findFirst({
        where: { id: notificationId, userId },
    });
    if (!notification) {
        (0, response_1.sendError)(res, 'Notification not found', 'NOT_FOUND', 404);
        return;
    }
    await prisma_1.prisma.notification.update({
        where: { id: notificationId },
        data: { isRead: true },
    });
    (0, response_1.sendSuccess)(res, null, 'Notification marked as read');
}
// ─── Mark All Notifications as Read ─────────────────────────────────────────
async function markAllRead(req, res) {
    const userId = req.user.id;
    await prisma_1.prisma.notification.updateMany({
        where: { userId, isRead: false },
        data: { isRead: true },
    });
    (0, response_1.sendSuccess)(res, null, 'All notifications marked as read');
}
// ─── Delete All User Notifications ─────────────────────────────────────────
async function deleteAllNotifications(req, res) {
    const userId = req.user.id;
    await prisma_1.prisma.notification.deleteMany({
        where: { userId },
    });
    (0, response_1.sendSuccess)(res, null, 'All notifications deleted');
}
// ─── Get Unread Count ───────────────────────────────────────────────────────
async function getUnreadCount(req, res) {
    const userId = req.user.id;
    const count = await prisma_1.prisma.notification.count({
        where: { userId, isRead: false },
    });
    (0, response_1.sendSuccess)(res, { unreadCount: count });
}
//# sourceMappingURL=notification.controller.js.map