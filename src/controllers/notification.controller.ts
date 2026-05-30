// ============================================================
// controllers/notification.controller.ts — User notification CRUD
// ============================================================
import { Response } from 'express';
import { prisma } from '../utils/prisma';
import { AuthRequest } from '../types';
import { sendSuccess, sendError, parsePagination } from '../utils/response';

// ─── List User Notifications ────────────────────────────────────────────────
export async function listNotifications(req: AuthRequest, res: Response): Promise<void> {
  const userId = req.user!.id;
  const { page, limit, skip } = parsePagination(req.query as Record<string, unknown>);

  const [notifications, total, unreadCount] = await Promise.all([
    prisma.notification.findMany({
      where: { userId },
      skip,
      take: limit,
      orderBy: { createdAt: 'desc' },
    }),
    prisma.notification.count({ where: { userId } }),
    prisma.notification.count({ where: { userId, isRead: false } }),
  ]);

  sendSuccess(res, { notifications, total, unreadCount, page, limit, pages: Math.ceil(total / limit) });
}

// ─── Mark Single Notification as Read ───────────────────────────────────────
export async function markRead(req: AuthRequest, res: Response): Promise<void> {
  const notificationId = parseInt(req.params.id);
  const userId = req.user!.id;

  const notification = await prisma.notification.findFirst({
    where: { id: notificationId, userId },
  });

  if (!notification) {
    sendError(res, 'Notification not found', 'NOT_FOUND', 404);
    return;
  }

  await prisma.notification.update({
    where: { id: notificationId },
    data: { isRead: true },
  });

  sendSuccess(res, null, 'Notification marked as read');
}

// ─── Mark All Notifications as Read ─────────────────────────────────────────
export async function markAllRead(req: AuthRequest, res: Response): Promise<void> {
  const userId = req.user!.id;

  await prisma.notification.updateMany({
    where: { userId, isRead: false },
    data: { isRead: true },
  });

  sendSuccess(res, null, 'All notifications marked as read');
}

// ─── Delete All User Notifications ─────────────────────────────────────────
export async function deleteAllNotifications(req: AuthRequest, res: Response): Promise<void> {
  const userId = req.user!.id;

  await prisma.notification.deleteMany({
    where: { userId },
  });

  sendSuccess(res, null, 'All notifications deleted');
}

// ─── Get Unread Count ───────────────────────────────────────────────────────
export async function getUnreadCount(req: AuthRequest, res: Response): Promise<void> {
  const userId = req.user!.id;

  const count = await prisma.notification.count({
    where: { userId, isRead: false },
  });

  sendSuccess(res, { unreadCount: count });
}
