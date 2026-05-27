"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.getDashboardOverview = getDashboardOverview;
exports.getMyTasks = getMyTasks;
exports.getRFQStatusReport = getRFQStatusReport;
exports.getNotifications = getNotifications;
exports.markNotificationRead = markNotificationRead;
exports.markAllNotificationsRead = markAllNotificationsRead;
exports.sseStream = sseStream;
const prisma_1 = require("../utils/prisma");
const response_1 = require("../utils/response");
const sse_service_1 = require("../services/sse.service");
// ─── Dashboard Overview ─────────────────────────────────────────────────────
async function getDashboardOverview(req, res) {
    const [totalRFQs, draftRFQs, sentRFQs, pendingApprovals, activeQuotations, totalPOs, pendingVendors, totalVendors,] = await Promise.all([
        prisma_1.prisma.rFQ.count(),
        prisma_1.prisma.rFQ.count({ where: { status: 'DRAFT' } }),
        prisma_1.prisma.rFQ.count({ where: { status: 'SENT' } }),
        prisma_1.prisma.rFQ.count({ where: { status: 'UNDER_EVALUATION' } }),
        prisma_1.prisma.quotation.count({ where: { status: 'SUBMITTED' } }),
        prisma_1.prisma.purchaseOrder.count(),
        prisma_1.prisma.vendor.count({ where: { status: 'PENDING_APPROVAL', hasAcceptedInvitation: true } }),
        prisma_1.prisma.vendor.count({ where: { isActive: true } }),
    ]);
    (0, response_1.sendSuccess)(res, {
        rfqs: { total: totalRFQs, draft: draftRFQs, sent: sentRFQs, pendingApproval: pendingApprovals },
        quotations: { active: activeQuotations },
        purchaseOrders: { total: totalPOs },
        vendors: { total: totalVendors, pendingApproval: pendingVendors },
        sseClients: sse_service_1.sseService.getConnectedCount(),
    });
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
    const statuses = ['DRAFT', 'SENT', 'QUOTATIONS_RECEIVED', 'UNDER_EVALUATION', 'PO_CREATED', 'CLOSED'];
    const counts = await Promise.all(statuses.map(async (status) => ({
        status,
        count: await prisma_1.prisma.rFQ.count({ where: { status } }),
    })));
    const recent = await prisma_1.prisma.rFQ.findMany({
        take: 10,
        orderBy: { createdAt: 'desc' },
        include: { creator: { select: { fullName: true } }, _count: { select: { quotations: true } } },
    });
    (0, response_1.sendSuccess)(res, { distribution: counts, recentRFQs: recent });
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