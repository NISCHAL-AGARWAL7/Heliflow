import { Response } from 'express';
import { prisma } from '../utils/prisma';
import { AuthRequest } from '../types';
import { sendSuccess } from '../utils/response';
import { sseService } from '../services/sse.service';

// ─── Dashboard Overview ─────────────────────────────────────────────────────
export async function getDashboardOverview(req: AuthRequest, res: Response): Promise<void> {
  const [
    totalRFQs,
    draftRFQs,
    sentRFQs,
    pendingApprovals,
    activeQuotations,
    totalPOs,
    pendingVendors,
    totalVendors,
  ] = await Promise.all([
    prisma.rFQ.count(),
    prisma.rFQ.count({ where: { status: 'DRAFT' } }),
    prisma.rFQ.count({ where: { status: 'SENT' } }),
    prisma.rFQ.count({ where: { status: 'UNDER_EVALUATION' } }),
    prisma.quotation.count({ where: { status: 'SUBMITTED' } }),
    prisma.purchaseOrder.count(),
    prisma.vendor.count({ where: { status: 'PENDING_APPROVAL', hasAcceptedInvitation: true } }),
    prisma.vendor.count({ where: { isActive: true } }),
  ]);

  sendSuccess(res, {
    rfqs: { total: totalRFQs, draft: draftRFQs, sent: sentRFQs, pendingApproval: pendingApprovals },
    quotations: { active: activeQuotations },
    purchaseOrders: { total: totalPOs },
    vendors: { total: totalVendors, pendingApproval: pendingVendors },
    sseClients: sseService.getConnectedCount(),
  });
}

// ─── My Tasks ────────────────────────────────────────────────────────────────
export async function getMyTasks(req: AuthRequest, res: Response): Promise<void> {
  const userId = req.user!.id;
  const roles = req.user!.roles;

  const tasks: Record<string, unknown>[] = [];

  if (roles.includes('purchase_clerk') || roles.includes('admin')) {
    const [pendingVendors, rfqsToSend, quotationsToEval] = await Promise.all([
      prisma.vendor.count({ where: { status: 'PENDING_APPROVAL', hasAcceptedInvitation: true } }),
      prisma.rFQ.count({ where: { status: 'DRAFT', createdBy: userId } }),
      prisma.rFQ.count({ where: { status: 'QUOTATIONS_RECEIVED' } }),
    ]);

    if (pendingVendors > 0) tasks.push({ type: 'VENDOR_APPROVAL', count: pendingVendors, label: 'Vendors pending approval', link: '/procurement/vendor-approval-queue' });
    if (rfqsToSend > 0) tasks.push({ type: 'RFQ_DRAFT', count: rfqsToSend, label: 'Draft RFQs to send', link: '/rfqs?status=DRAFT' });
    if (quotationsToEval > 0) tasks.push({ type: 'QUOTATION_EVAL', count: quotationsToEval, label: 'RFQs with quotations to evaluate', link: '/rfqs?status=QUOTATIONS_RECEIVED' });
  }

  if (roles.includes('finance_approver') || roles.includes('admin')) {
    const pendingApproval = await prisma.rFQ.count({ where: { status: 'UNDER_EVALUATION', approvedById: null } });
    if (pendingApproval > 0) tasks.push({ type: 'RFQ_APPROVAL', count: pendingApproval, label: 'RFQs awaiting finance approval', link: '/rfqs?status=UNDER_EVALUATION' });
  }

  // Unread notifications
  const unreadCount = await prisma.notification.count({ where: { userId, isRead: false } });
  if (unreadCount > 0) tasks.push({ type: 'NOTIFICATION', count: unreadCount, label: 'Unread notifications', link: '/notifications' });

  sendSuccess(res, { tasks, taskCount: tasks.length });
}

// ─── RFQ Status Report ───────────────────────────────────────────────────────
export async function getRFQStatusReport(req: AuthRequest, res: Response): Promise<void> {
  const statuses = ['DRAFT', 'SENT', 'QUOTATIONS_RECEIVED', 'UNDER_EVALUATION', 'PO_CREATED', 'CLOSED'];

  const counts = await Promise.all(
    statuses.map(async (status) => ({
      status,
      count: await prisma.rFQ.count({ where: { status } }),
    }))
  );

  const recent = await prisma.rFQ.findMany({
    take: 10,
    orderBy: { createdAt: 'desc' },
    include: { creator: { select: { fullName: true } }, _count: { select: { quotations: true } } },
  });

  sendSuccess(res, { distribution: counts, recentRFQs: recent });
}

// ─── Spend Overview (Dynamic) ───────────────────────────────────────────────
export async function getSpendOverview(req: AuthRequest, res: Response): Promise<void> {
  // Last 6 months (including current month)
  const now = new Date();
  const monthsBack = 5;
  const start = new Date(now.getFullYear(), now.getMonth() - monthsBack, 1);

  // Use a fixed month label set (en-IN)
  const monthLabels = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

  // Sum spend from Purchase Orders (exclude draft/pending)
  const spendPOs = await prisma.purchaseOrder.findMany({
    where: {
      createdAt: { gte: start },
      status: { notIn: ['DRAFT', 'PENDING_APPROVAL'] },
    },
    include: { rfq: { select: { department: true } } },
  });

  // Month buckets for trend
  const monthBuckets: Array<{ month: string; value: number }> = [];
  for (let i = 0; i <= monthsBack; i++) {
    const d = new Date(now.getFullYear(), now.getMonth() - (monthsBack - i), 1);
    monthBuckets.push({ month: monthLabels[d.getMonth()], value: 0 });
  }

  const monthIndex = (date: Date) => {
    const diffMonths =
      (date.getFullYear() - start.getFullYear()) * 12 + (date.getMonth() - start.getMonth());
    // start is aligned to 1st of month; diffMonths should be 0..monthsBack
    return diffMonths >= 0 && diffMonths <= monthsBack ? diffMonths : -1;
  };

  // Category buckets (by RFQ.department)
  const categoryMap = new Map<string, number>();

  for (const po of spendPOs) {
    const poAmount = Number(po.totalAmount);
    const dept = po.rfq?.department?.trim() || 'General';

    const idx = monthIndex(po.createdAt);
    if (idx >= 0) {
      monthBuckets[idx].value += poAmount;
    }

    categoryMap.set(dept, (categoryMap.get(dept) || 0) + poAmount);
  }

  // Build categories: top 4 + Others
  const categoriesSorted = Array.from(categoryMap.entries())
    .map(([label, amount]) => ({ label, amount }))
    .sort((a, b) => b.amount - a.amount);

  const total = categoriesSorted.reduce((s, c) => s + c.amount, 0);
  const top = categoriesSorted.slice(0, 4);
  const rest = categoriesSorted.slice(4);
  const othersAmount = rest.reduce((s, c) => s + c.amount, 0);

  const categoriesRaw = othersAmount > 0 ? [...top, { label: 'Others', amount: othersAmount }] : top;

  const categories = categoriesRaw.map((c) => ({
    label: c.label,
    amount: c.amount,
    percent: total > 0 ? Math.round((c.amount / total) * 100) : 0,
  }));

  sendSuccess(res, {
    monthlyTrend: monthBuckets,
    categories,
  });
}

// ─── Notifications ───────────────────────────────────────────────────────────
export async function getNotifications(req: AuthRequest, res: Response): Promise<void> {
  const userId = req.user!.id;
  const notifications = await prisma.notification.findMany({
    where: { userId },
    orderBy: { createdAt: 'desc' },
    take: 50,
  });
  sendSuccess(res, notifications);
}

export async function markNotificationRead(req: AuthRequest, res: Response): Promise<void> {
  const { id } = req.params;
  await prisma.notification.updateMany({
    where: { id: parseInt(id), userId: req.user!.id },
    data: { isRead: true },
  });
  sendSuccess(res, null, 'Marked as read');
}

export async function markAllNotificationsRead(req: AuthRequest, res: Response): Promise<void> {
  await prisma.notification.updateMany({
    where: { userId: req.user!.id, isRead: false },
    data: { isRead: true },
  });
  sendSuccess(res, null, 'All notifications marked as read');
}

// ─── SSE Stream Endpoint ─────────────────────────────────────────────────────
export async function sseStream(req: AuthRequest, res: Response): Promise<void> {
  sseService.addClient(req.user!.id, res);
}
