"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.getDashboardOverview = getDashboardOverview;
exports.getMyTasks = getMyTasks;
exports.getRFQStatusReport = getRFQStatusReport;
exports.getSpendOverview = getSpendOverview;
exports.getNotifications = getNotifications;
exports.markNotificationRead = markNotificationRead;
exports.markAllNotificationsRead = markAllNotificationsRead;
exports.sseStream = sseStream;
const prisma_1 = require("../utils/prisma");
const response_1 = require("../utils/response");
const sse_service_1 = require("../services/sse.service");
const db_errors_1 = require("../utils/db-errors");
// ─── Dashboard Overview ─────────────────────────────────────────────────────
async function getDashboardOverview(req, res) {
    try {
        const [rfqStatusGroups, activeQuotations, totalPOs, pendingVendors, totalVendors,] = await Promise.all([
            prisma_1.prisma.rFQ.groupBy({ by: ['status'], _count: { _all: true } }),
            prisma_1.prisma.quotation.count({ where: { status: 'SUBMITTED' } }),
            prisma_1.prisma.purchaseOrder.count(),
            prisma_1.prisma.vendor.count({ where: { status: 'PENDING_APPROVAL', hasAcceptedInvitation: true } }),
            prisma_1.prisma.vendor.count({ where: { isActive: true } }),
        ]);
        const rfqCountByStatus = new Map(rfqStatusGroups.map((g) => [g.status, g._count._all]));
        const totalRFQs = rfqStatusGroups.reduce((sum, g) => sum + g._count._all, 0);
        const draftRFQs = rfqCountByStatus.get('DRAFT') ?? 0;
        const sentRFQs = rfqCountByStatus.get('SENT') ?? 0;
        const pendingApprovals = rfqCountByStatus.get('UNDER_EVALUATION') ?? 0;
        (0, response_1.sendSuccess)(res, {
            rfqs: { total: totalRFQs, draft: draftRFQs, sent: sentRFQs, pendingApproval: pendingApprovals },
            quotations: { active: activeQuotations },
            purchaseOrders: { total: totalPOs },
            vendors: { total: totalVendors, pendingApproval: pendingVendors },
            sseClients: sse_service_1.sseService.getConnectedCount(),
        });
    }
    catch (err) {
        if ((0, db_errors_1.isDatabaseConnectionError)(err)) {
            res.status(503).json({ success: false, error: (0, db_errors_1.databaseUnavailableMessage)(), code: 'DATABASE_UNAVAILABLE' });
            return;
        }
        throw err;
    }
}
// ─── My Tasks ────────────────────────────────────────────────────────────────
async function getMyTasks(req, res) {
    const userId = req.user.id;
    const roles = req.user.roles;
    const tasks = [];
    if (roles.includes('purchase_clerk') || roles.includes('admin')) {
        const [pendingVendors, rfqsToSend, quotationsToEval] = await Promise.all([
            prisma_1.prisma.vendor.count({ where: { status: 'PENDING_APPROVAL', hasAcceptedInvitation: true } }),
            prisma_1.prisma.rFQ.count({ where: { status: 'DRAFT', createdBy: userId } }),
            prisma_1.prisma.rFQ.count({ where: { status: 'QUOTATIONS_RECEIVED' } }),
        ]);
        if (pendingVendors > 0)
            tasks.push({ type: 'VENDOR_APPROVAL', count: pendingVendors, label: 'Vendors pending approval', link: '/procurement/vendor-approval-queue' });
        if (rfqsToSend > 0)
            tasks.push({ type: 'RFQ_DRAFT', count: rfqsToSend, label: 'Draft RFQs to send', link: '/rfqs?status=DRAFT' });
        if (quotationsToEval > 0)
            tasks.push({ type: 'QUOTATION_EVAL', count: quotationsToEval, label: 'RFQs with quotations to evaluate', link: '/rfqs?status=QUOTATIONS_RECEIVED' });
    }
    if (roles.includes('finance_approver') || roles.includes('admin')) {
        const pendingApproval = await prisma_1.prisma.rFQ.count({ where: { status: 'UNDER_EVALUATION', approvedById: null } });
        if (pendingApproval > 0)
            tasks.push({ type: 'RFQ_APPROVAL', count: pendingApproval, label: 'RFQs awaiting finance approval', link: '/rfqs?status=UNDER_EVALUATION' });
    }
    // Unread notifications
    const unreadCount = await prisma_1.prisma.notification.count({ where: { userId, isRead: false } });
    if (unreadCount > 0)
        tasks.push({ type: 'NOTIFICATION', count: unreadCount, label: 'Unread notifications', link: '/notifications' });
    (0, response_1.sendSuccess)(res, { tasks, taskCount: tasks.length });
}
// ─── RFQ Status Report ───────────────────────────────────────────────────────
async function getRFQStatusReport(req, res) {
    try {
        const statuses = ['DRAFT', 'SENT', 'QUOTATIONS_RECEIVED', 'UNDER_EVALUATION', 'PO_CREATED', 'CLOSED'];
        const [statusGroups, recent] = await Promise.all([
            prisma_1.prisma.rFQ.groupBy({ by: ['status'], _count: { _all: true } }),
            prisma_1.prisma.rFQ.findMany({
                take: 10,
                orderBy: { createdAt: 'desc' },
                include: { creator: { select: { fullName: true } }, _count: { select: { quotations: true } } },
            }),
        ]);
        const countByStatus = new Map(statusGroups.map((g) => [g.status, g._count._all]));
        const counts = statuses.map((status) => ({
            status,
            count: countByStatus.get(status) ?? 0,
        }));
        (0, response_1.sendSuccess)(res, { distribution: counts, recentRFQs: recent });
    }
    catch (err) {
        if ((0, db_errors_1.isDatabaseConnectionError)(err)) {
            res.status(503).json({ success: false, error: (0, db_errors_1.databaseUnavailableMessage)(), code: 'DATABASE_UNAVAILABLE' });
            return;
        }
        throw err;
    }
}
// ─── Spend Overview (Dynamic) ───────────────────────────────────────────────
async function getSpendOverview(req, res) {
    // Last 6 months (including current month)
    const now = new Date();
    const monthsBack = 5;
    const start = new Date(now.getFullYear(), now.getMonth() - monthsBack, 1);
    // Use a fixed month label set (en-IN)
    const monthLabels = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
    const spendRows = await prisma_1.prisma.$queryRaw `
    SELECT
      DATE_TRUNC('month', po."createdAt") AS month,
      r."department" AS department,
      SUM(po."totalAmount") AS total
    FROM "PurchaseOrder" po
    LEFT JOIN "RFQ" r ON r."id" = po."rfqId"
    WHERE po."createdAt" >= ${start}
      AND po."status" NOT IN ('DRAFT', 'PENDING_APPROVAL')
    GROUP BY 1, 2
  `;
    const monthBuckets = [];
    for (let i = 0; i <= monthsBack; i++) {
        const d = new Date(now.getFullYear(), now.getMonth() - (monthsBack - i), 1);
        monthBuckets.push({ month: monthLabels[d.getMonth()], value: 0 });
    }
    const monthIndex = (date) => {
        const diffMonths = (date.getFullYear() - start.getFullYear()) * 12 + (date.getMonth() - start.getMonth());
        return diffMonths >= 0 && diffMonths <= monthsBack ? diffMonths : -1;
    };
    const categoryMap = new Map();
    for (const row of spendRows) {
        const poAmount = Number(row.total);
        const dept = row.department?.trim() || 'General';
        const idx = monthIndex(new Date(row.month));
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
    (0, response_1.sendSuccess)(res, {
        monthlyTrend: monthBuckets,
        categories,
    });
}
// ─── Notifications ───────────────────────────────────────────────────────────
async function getNotifications(req, res) {
    const userId = req.user.id;
    const notifications = await prisma_1.prisma.notification.findMany({
        where: { userId },
        orderBy: { createdAt: 'desc' },
        take: 50,
    });
    (0, response_1.sendSuccess)(res, notifications);
}
async function markNotificationRead(req, res) {
    const { id } = req.params;
    await prisma_1.prisma.notification.updateMany({
        where: { id: parseInt(id), userId: req.user.id },
        data: { isRead: true },
    });
    (0, response_1.sendSuccess)(res, null, 'Marked as read');
}
async function markAllNotificationsRead(req, res) {
    await prisma_1.prisma.notification.updateMany({
        where: { userId: req.user.id, isRead: false },
        data: { isRead: true },
    });
    (0, response_1.sendSuccess)(res, null, 'All notifications marked as read');
}
// ─── SSE Stream Endpoint ─────────────────────────────────────────────────────
async function sseStream(req, res) {
    sse_service_1.sseService.addClient(req.user.id, res);
}
//# sourceMappingURL=dashboard.controller.js.map