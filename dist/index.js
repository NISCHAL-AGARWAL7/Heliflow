"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
require("dotenv/config");
const express_1 = __importDefault(require("express"));
const cors_1 = __importDefault(require("cors"));
const helmet_1 = __importDefault(require("helmet"));
const path_1 = __importDefault(require("path"));
const prisma_1 = require("./utils/prisma");
const logger_1 = require("./utils/logger");
const rate_limit_middleware_1 = require("./middleware/rate-limit.middleware");
// ── Routes ─────────────────────────────────────────────────────────────────
const auth_routes_1 = __importDefault(require("./routes/auth.routes"));
const rfq_routes_1 = __importDefault(require("./routes/rfq.routes"));
const vendor_routes_1 = __importDefault(require("./routes/vendor.routes"));
const procurement_routes_1 = __importDefault(require("./routes/procurement.routes"));
const purchase_order_routes_1 = __importDefault(require("./routes/purchase-order.routes"));
const dashboard_routes_1 = __importDefault(require("./routes/dashboard.routes"));
const webhook_routes_1 = __importDefault(require("./routes/webhook.routes"));
const admin_routes_1 = __importDefault(require("./routes/admin.routes"));
const approvals_routes_1 = __importDefault(require("./routes/approvals.routes"));
const quotation_routes_1 = __importDefault(require("./routes/quotation.routes"));
const notification_routes_1 = __importDefault(require("./routes/notification.routes"));
const invoice_routes_1 = __importDefault(require("./routes/invoice.routes"));
const signature_routes_1 = __importDefault(require("./routes/signature.routes"));
const erp_routes_1 = __importDefault(require("./routes/erp.routes"));
const syspro_sync_service_1 = require("./erp/syspro/syspro-sync.service");
const email_service_1 = require("./services/email.service");
// ── Services ────────────────────────────────────────────────────────────────
const scheduler_service_1 = require("./services/scheduler.service");
const app = (0, express_1.default)();
const PORT = parseInt(process.env.PORT || '3000');
// ── Security & Parsing ─────────────────────────────────────────────────────
app.use((0, helmet_1.default)());
app.use((0, cors_1.default)({
    origin: [
        process.env.FRONTEND_URL || 'http://localhost:5173',
        process.env.VENDOR_PORTAL_URL || 'http://localhost:5174',
    ],
    credentials: true,
}));
app.use(express_1.default.json({ limit: '10mb' }));
app.use(express_1.default.urlencoded({ extended: true }));
// ── Rate Limiting ──────────────────────────────────────────────────────────
app.use('/api/', rate_limit_middleware_1.generalLimiter);
// ── Static Uploads ─────────────────────────────────────────────────────────
app.use('/uploads', express_1.default.static(path_1.default.join(process.cwd(), 'uploads')));
// ── API Routes ─────────────────────────────────────────────────────────────
app.use('/api/auth', auth_routes_1.default);
app.use('/api/rfqs', rfq_routes_1.default);
app.use('/api/vendors', vendor_routes_1.default);
app.use('/api/procurement', procurement_routes_1.default);
app.use('/api/purchase-orders', purchase_order_routes_1.default);
app.use('/api/dashboard', dashboard_routes_1.default);
app.use('/api/reports', dashboard_routes_1.default);
app.use('/api/notifications', notification_routes_1.default);
app.use('/api/quotations', quotation_routes_1.default);
app.use('/api/webhooks', webhook_routes_1.default);
app.use('/api/admin', admin_routes_1.default);
app.use('/api/approvals', approvals_routes_1.default);
app.use('/api/invoices', invoice_routes_1.default);
app.use('/api/signatures', signature_routes_1.default);
app.use('/api/erp', erp_routes_1.default);
// ── Health Check ────────────────────────────────────────────────────────────
app.get('/health', (_, res) => {
    res.json({
        status: 'ok',
        service: 'Heliflow API',
        version: '1.0.0',
        timestamp: new Date().toISOString(),
        erp: process.env.ACTIVE_ERP || 'none',
    });
});
// ── 404 Handler ─────────────────────────────────────────────────────────────
app.use('*', (req, res) => {
    res.status(404).json({ success: false, error: `Route not found: ${req.originalUrl}`, code: 'NOT_FOUND' });
});
// ── Global Error Handler ────────────────────────────────────────────────────
app.use((err, req, res, _next) => {
    logger_1.logger.error(`Unhandled error: ${err.message}`, err);
    res.status(500).json({ success: false, error: 'Internal server error', code: 'SERVER_ERROR' });
});
// ── Bootstrap ────────────────────────────────────────────────────────────────
async function maybeSyncSysproOnStart() {
    if (process.env.ACTIVE_ERP !== 'syspro' || process.env.SYSPRO_SYNC_ON_START !== 'true') {
        return;
    }
    try {
        const result = await (0, syspro_sync_service_1.syncSysproToHeliflow)();
        logger_1.logger.info(`✅ SYSPRO mock → Heliflow sync on startup: ${JSON.stringify(result)}`);
    }
    catch (err) {
        logger_1.logger.warn(`SYSPRO startup sync skipped: ${err instanceof Error ? err.message : String(err)}`);
    }
}
async function bootstrap() {
    await (0, prisma_1.connectDB)();
    await (0, email_service_1.verifyEmailTransport)();
    await maybeSyncSysproOnStart();
    // Start the approval deadline scheduler
    (0, scheduler_service_1.startScheduler)();
    app.listen(PORT, () => {
        logger_1.logger.info(`🚀 Heliflow API running on http://localhost:${PORT}`);
        logger_1.logger.info(`📡 Active ERP: ${(process.env.ACTIVE_ERP || 'none').toUpperCase()}`);
        logger_1.logger.info(`🌐 Frontend: ${process.env.FRONTEND_URL}`);
        logger_1.logger.info(`🏪 Vendor Portal: ${process.env.VENDOR_PORTAL_URL}`);
    });
}
bootstrap().catch((err) => {
    logger_1.logger.error('Failed to start server:', err);
    process.exit(1);
});
exports.default = app;
//# sourceMappingURL=index.js.map