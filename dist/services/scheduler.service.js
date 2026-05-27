"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.startScheduler = startScheduler;
exports.stopScheduler = stopScheduler;
const approval_workflow_service_1 = require("./approval-workflow.service");
const logger_1 = require("../utils/logger");
const CHECK_INTERVAL_MS = 5 * 60 * 1000; // 5 minutes
let schedulerInterval = null;
/**
 * Start the approval deadline scheduler.
 * Runs every 5 minutes to check for expired approvals and auto-forward them.
 */
function startScheduler() {
    if (schedulerInterval) {
        logger_1.logger.warn('Scheduler already running');
        return;
    }
    logger_1.logger.info(`⏰ Approval deadline scheduler started (interval: ${CHECK_INTERVAL_MS / 1000}s)`);
    schedulerInterval = setInterval(async () => {
        try {
            const forwarded = await (0, approval_workflow_service_1.checkExpiredApprovals)();
            if (forwarded > 0) {
                logger_1.logger.info(`⏰ Scheduler tick: ${forwarded} approval(s) auto-forwarded`);
            }
        }
        catch (err) {
            logger_1.logger.error(`⏰ Scheduler error: ${String(err)}`);
        }
    }, CHECK_INTERVAL_MS);
    // Also run once immediately on start
    (0, approval_workflow_service_1.checkExpiredApprovals)().catch((err) => {
        logger_1.logger.error(`⏰ Initial scheduler check failed: ${String(err)}`);
    });
}
/**
 * Stop the scheduler (for graceful shutdown).
 */
function stopScheduler() {
    if (schedulerInterval) {
        clearInterval(schedulerInterval);
        schedulerInterval = null;
        logger_1.logger.info('⏰ Approval deadline scheduler stopped');
    }
}
//# sourceMappingURL=scheduler.service.js.map