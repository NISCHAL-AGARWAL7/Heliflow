import dotenv from 'dotenv';
import path from 'path';

dotenv.config({ path: path.resolve(__dirname, '..', '.env') });

import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import { connectDB, prisma } from './utils/prisma';
import { logger } from './utils/logger';
import { generalLimiter } from './middleware/rate-limit.middleware';
import { databaseUnavailableMessage, isDatabaseConnectionError } from './utils/db-errors';

// ── Routes ─────────────────────────────────────────────────────────────────
import authRoutes from './routes/auth.routes';
import rfqRoutes from './routes/rfq.routes';
import vendorRoutes from './routes/vendor.routes';
import procurementRoutes from './routes/procurement.routes';
import purchaseOrderRoutes from './routes/purchase-order.routes';
import dashboardRoutes from './routes/dashboard.routes';
import webhookRoutes from './routes/webhook.routes';
import adminRoutes from './routes/admin.routes';
import approvalsRoutes from './routes/approvals.routes';
import quotationRoutes from './routes/quotation.routes';
import notificationRoutes from './routes/notification.routes';
import invoiceRoutes from './routes/invoice.routes';
import signatureRoutes from './routes/signature.routes';
import erpRoutes from './routes/erp.routes';
import paymentRoutes from './routes/payment.routes';
import salesOrderRoutes from './routes/sales-order.routes';
import { syncSysproToHeliflow } from './erp/syspro/syspro-sync.service';
import { verifyEmailTransport } from './services/email.service';

// ── Services ────────────────────────────────────────────────────────────────
import { startScheduler } from './services/scheduler.service';

const app = express();
const PORT = parseInt(process.env.PORT || '3000');

// ── Security & Parsing ─────────────────────────────────────────────────────
app.use(helmet());
app.use(cors({
  origin: [
    process.env.FRONTEND_URL || 'http://localhost:5173',
    process.env.VENDOR_PORTAL_URL || 'http://localhost:5174',
    'http://localhost:5174',
  ],
  credentials: true,
}));
app.use(express.json({ limit: '10mb' }));
app.use(express.urlencoded({ extended: true }));

// ── Rate Limiting ──────────────────────────────────────────────────────────
app.use('/api/', generalLimiter);

// ── Static Uploads ─────────────────────────────────────────────────────────
app.use('/uploads', express.static(path.join(process.cwd(), 'uploads')));

// ── API Routes ─────────────────────────────────────────────────────────────
app.use('/api/auth', authRoutes);
app.use('/api/rfqs', rfqRoutes);
app.use('/api/vendors', vendorRoutes);
app.use('/api/procurement', procurementRoutes);
app.use('/api/purchase-orders', purchaseOrderRoutes);
app.use('/api/dashboard', dashboardRoutes);
app.use('/api/reports', dashboardRoutes);
app.use('/api/notifications', notificationRoutes);
app.use('/api/quotations', quotationRoutes);
app.use('/api/webhooks', webhookRoutes);
app.use('/api/admin', adminRoutes);
app.use('/api/approvals', approvalsRoutes);
app.use('/api/invoices', invoiceRoutes);
app.use('/api/signatures', signatureRoutes);
app.use('/api/erp', erpRoutes);
app.use('/api/payments', paymentRoutes);
app.use('/api/sales-orders', salesOrderRoutes);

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

app.get('/health/db', async (_, res) => {
  try {
    await prisma.$queryRaw`SELECT 1`;
    res.json({ success: true, status: 'ok', database: 'connected' });
  } catch (err) {
    const status = isDatabaseConnectionError(err) ? 503 : 500;
    res.status(status).json({
      success: false,
      status: 'error',
      database: 'unavailable',
      code: status === 503 ? 'DATABASE_UNAVAILABLE' : 'DATABASE_ERROR',
      error: status === 503 ? databaseUnavailableMessage() : 'Database health check failed',
    });
  }
});

// ── 404 Handler ─────────────────────────────────────────────────────────────
app.use('*', (req, res) => {
  res.status(404).json({ success: false, error: `Route not found: ${req.originalUrl}`, code: 'NOT_FOUND' });
});

// ── Global Error Handler ────────────────────────────────────────────────────
app.use((err: Error, req: express.Request, res: express.Response, _next: express.NextFunction) => {
  logger.error(`Unhandled error: ${err.message}`, err);
  res.status(500).json({ success: false, error: 'Internal server error', code: 'SERVER_ERROR' });
});

// ── Bootstrap ────────────────────────────────────────────────────────────────
async function maybeSyncSysproOnStart(): Promise<void> {
  if (process.env.ACTIVE_ERP !== 'syspro' || process.env.SYSPRO_SYNC_ON_START !== 'true') {
    return;
  }
  try {
    const result = await syncSysproToHeliflow();
    logger.info(`✅ SYSPRO mock → Heliflow sync on startup: ${JSON.stringify(result)}`);
  } catch (err) {
    logger.warn(`SYSPRO startup sync skipped: ${err instanceof Error ? err.message : String(err)}`);
  }
}

async function runStartupChecks(): Promise<void> {
  const databaseConnected = await connectDB();

  await verifyEmailTransport();
  await maybeSyncSysproOnStart();

  if (databaseConnected) {
    // Start the approval deadline scheduler only after the initial DB check passes.
    startScheduler();
  } else {
    logger.warn('Approval deadline scheduler not started because the database is unavailable.');
  }
}

async function bootstrap() {
  app.listen(PORT, () => {
    logger.info(`🚀 Heliflow API running on http://localhost:${PORT}`);
    logger.info(`📡 Active ERP: ${(process.env.ACTIVE_ERP || 'none').toUpperCase()}`);
    logger.info(`🌐 Frontend: ${process.env.FRONTEND_URL}`);
    logger.info(`🏪 Vendor Portal: ${process.env.VENDOR_PORTAL_URL}`);
  });

  runStartupChecks().catch((err) => {
    logger.error('Startup checks failed:', err);
  });
}

bootstrap().catch((err) => {
  logger.error('Failed to start server:', err);
  process.exit(1);
});

export default app;
