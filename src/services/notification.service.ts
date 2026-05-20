import { prisma } from '../utils/prisma';
import { sseService, SSE_EVENTS } from './sse.service';
import { logger } from '../utils/logger';

// ─── Internal User Notifications ────────────────────────────────────────────

/**
 * Create a notification for a specific user + push via SSE
 */
export async function notifyUser(
  userId: number,
  title: string,
  message?: string
): Promise<void> {
  try {
    await prisma.notification.create({
      data: { userId, title, message: message || null },
    });

    sseService.sendToUser(userId, SSE_EVENTS.NOTIFICATION, { title, message });
  } catch (err) {
    logger.error(`Failed to notify user ${userId}: ${String(err)}`);
  }
}

/**
 * Create notifications for all users with a specific role + push via SSE
 */
export async function notifyRole(
  roleName: string,
  title: string,
  message?: string
): Promise<void> {
  try {
    const userRoles = await prisma.userRole.findMany({
      where: { role: { roleName } },
      select: { userId: true },
    });

    const uniqueUserIds = [...new Set(userRoles.map((ur) => ur.userId))];

    if (uniqueUserIds.length === 0) return;

    // Bulk create notifications
    await prisma.notification.createMany({
      data: uniqueUserIds.map((userId) => ({
        userId,
        title,
        message: message || null,
      })),
    });

    // Push via SSE to each user
    uniqueUserIds.forEach((userId) => {
      sseService.sendToUser(userId, SSE_EVENTS.NOTIFICATION, { title, message });
    });

    logger.debug(`Notified ${uniqueUserIds.length} users with role '${roleName}': ${title}`);
  } catch (err) {
    logger.error(`Failed to notify role '${roleName}': ${String(err)}`);
  }
}

/**
 * Notify multiple specific users
 */
export async function notifyUsers(
  userIds: number[],
  title: string,
  message?: string
): Promise<void> {
  if (userIds.length === 0) return;
  try {
    await prisma.notification.createMany({
      data: userIds.map((userId) => ({
        userId,
        title,
        message: message || null,
      })),
    });

    userIds.forEach((userId) => {
      sseService.sendToUser(userId, SSE_EVENTS.NOTIFICATION, { title, message });
    });
  } catch (err) {
    logger.error(`Failed to notify users: ${String(err)}`);
  }
}

// ─── Vendor Portal Notifications ────────────────────────────────────────────

/**
 * Create a notification for a vendor's portal bell icon
 */
export async function notifyVendor(
  vendorId: number,
  type: string,
  title: string,
  message?: string,
  metadata?: Record<string, unknown>
): Promise<void> {
  try {
    await prisma.vendorNotification.create({
      data: {
        vendorId,
        type,
        title,
        message: message || null,
        metadata: metadata || undefined,
      },
    });

    logger.debug(`Vendor notification created: vendor=${vendorId} type=${type}`);
  } catch (err) {
    logger.error(`Failed to notify vendor ${vendorId}: ${String(err)}`);
  }
}

// ─── Read / Unread Helpers ──────────────────────────────────────────────────

export async function markNotificationRead(notificationId: number): Promise<void> {
  await prisma.notification.update({
    where: { id: notificationId },
    data: { isRead: true },
  });
}

export async function markAllNotificationsRead(userId: number): Promise<void> {
  await prisma.notification.updateMany({
    where: { userId, isRead: false },
    data: { isRead: true },
  });
}

export async function markVendorNotificationRead(notificationId: number): Promise<void> {
  await prisma.vendorNotification.update({
    where: { id: notificationId },
    data: { isRead: true },
  });
}

export async function markAllVendorNotificationsRead(vendorId: number): Promise<void> {
  await prisma.vendorNotification.updateMany({
    where: { vendorId, isRead: false },
    data: { isRead: true },
  });
}
