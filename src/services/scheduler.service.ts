import { checkExpiredApprovals } from './approval-workflow.service';
import { logger } from '../utils/logger';

const CHECK_INTERVAL_MS = 5 * 60 * 1000; // 5 minutes

let schedulerInterval: ReturnType<typeof setInterval> | null = null;

/**
 * Start the approval deadline scheduler.
 * Runs every 5 minutes to check for expired approvals and auto-forward them.
 */
export function startScheduler(): void {
  if (schedulerInterval) {
    logger.warn('Scheduler already running');
    return;
  }

  logger.info(`⏰ Approval deadline scheduler started (interval: ${CHECK_INTERVAL_MS / 1000}s)`);

  schedulerInterval = setInterval(async () => {
    try {
      const forwarded = await checkExpiredApprovals();
      if (forwarded > 0) {
        logger.info(`⏰ Scheduler tick: ${forwarded} approval(s) auto-forwarded`);
      }
    } catch (err) {
      logger.error(`⏰ Scheduler error: ${String(err)}`);
    }
  }, CHECK_INTERVAL_MS);

  // Also run once immediately on start
  checkExpiredApprovals().catch((err) => {
    logger.error(`⏰ Initial scheduler check failed: ${String(err)}`);
  });
}

/**
 * Stop the scheduler (for graceful shutdown).
 */
export function stopScheduler(): void {
  if (schedulerInterval) {
    clearInterval(schedulerInterval);
    schedulerInterval = null;
    logger.info('⏰ Approval deadline scheduler stopped');
  }
}
