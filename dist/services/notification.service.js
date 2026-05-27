"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.notifyUser = notifyUser;
exports.notifyRole = notifyRole;
exports.notifyUsers = notifyUsers;
exports.notifyVendor = notifyVendor;
exports.markNotificationRead = markNotificationRead;
exports.markAllNotificationsRead = markAllNotificationsRead;
exports.markVendorNotificationRead = markVendorNotificationRead;
exports.markAllVendorNotificationsRead = markAllVendorNotificationsRead;
const prisma_1 = require("../utils/prisma");
const sse_service_1 = require("./sse.service");
const logger_1 = require("../utils/logger");
// ─── Internal User Notifications ────────────────────────────────────────────
/**
 * Create a notification for a specific user + push via SSE
 */
async function notifyUser(userId, title, message) {
    try {
        await prisma_1.prisma.notification.create({
            data: { userId, title, message: message || null },
        });
        sse_service_1.sseService.sendToUser(userId, sse_service_1.SSE_EVENTS.NOTIFICATION, { title, message });
    }
    catch (err) {
        logger_1.logger.error(`Failed to notify user ${userId}: ${String(err)}`);
    }
}
/**
 * Create notifications for all users with a specific role + push via SSE
 */
async function notifyRole(roleName, title, message) {
    try {
        const userRoles = await prisma_1.prisma.userRole.findMany({
            where: { role: { roleName } },
            select: { userId: true },
        });
        const uniqueUserIds = [...new Set(userRoles.map((ur) => ur.userId))];
        if (uniqueUserIds.length === 0)
            return;
        // Bulk create notifications
        await prisma_1.prisma.notification.createMany({
            data: uniqueUserIds.map((userId) => ({
                userId,
                title,
                message: message || null,
            })),
        });
        // Push via SSE to each user
        uniqueUserIds.forEach((userId) => {
            sse_service_1.sseService.sendToUser(userId, sse_service_1.SSE_EVENTS.NOTIFICATION, { title, message });
        });
        logger_1.logger.debug(`Notified ${uniqueUserIds.length} users with role '${roleName}': ${title}`);
    }
    catch (err) {
        logger_1.logger.error(`Failed to notify role '${roleName}': ${String(err)}`);
    }
}
/**
 * Notify multiple specific users
 */
async function notifyUsers(userIds, title, message) {
    if (userIds.length === 0)
        return;
    try {
        await prisma_1.prisma.notification.createMany({
            data: userIds.map((userId) => ({
                userId,
                title,
                message: message || null,
            })),
        });
        userIds.forEach((userId) => {
            sse_service_1.sseService.sendToUser(userId, sse_service_1.SSE_EVENTS.NOTIFICATION, { title, message });
        });
    }
    catch (err) {
        logger_1.logger.error(`Failed to notify users: ${String(err)}`);
    }
}
// ─── Vendor Portal Notifications ────────────────────────────────────────────
/**
 * Create a notification for a vendor's portal bell icon
 */
async function notifyVendor(vendorId, type, title, message, metadata) {
    try {
        await prisma_1.prisma.vendorNotification.create({
            data: {
                vendorId,
                type,
                title,
                message: message || null,
                metadata: metadata || undefined,
            },
        });
        logger_1.logger.debug(`Vendor notification created: vendor=${vendorId} type=${type}`);
    }
    catch (err) {
        logger_1.logger.error(`Failed to notify vendor ${vendorId}: ${String(err)}`);
    }
}
// ─── Read / Unread Helpers ──────────────────────────────────────────────────
async function markNotificationRead(notificationId) {
    await prisma_1.prisma.notification.update({
        where: { id: notificationId },
        data: { isRead: true },
    });
}
async function markAllNotificationsRead(userId) {
    await prisma_1.prisma.notification.updateMany({
        where: { userId, isRead: false },
        data: { isRead: true },
    });
}
async function markVendorNotificationRead(notificationId) {
    await prisma_1.prisma.vendorNotification.update({
        where: { id: notificationId },
        data: { isRead: true },
    });
}
async function markAllVendorNotificationsRead(vendorId) {
    await prisma_1.prisma.vendorNotification.updateMany({
        where: { vendorId, isRead: false },
        data: { isRead: true },
    });
}
//# sourceMappingURL=notification.service.js.map