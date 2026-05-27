"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.auditLog = auditLog;
exports.createAuditEntry = createAuditEntry;
const prisma_1 = require("../utils/prisma");
const logger_1 = require("../utils/logger");
function auditLog(action, module) {
    return async (req, res, next) => {
        next();
        // Log after response
        setImmediate(async () => {
            try {
                await prisma_1.prisma.auditTrail.create({
                    data: {
                        userId: req.user?.id || null,
                        action,
                        module: module || null,
                    },
                });
            }
            catch (err) {
                logger_1.logger.error(`Audit log failed: ${String(err)}`);
            }
        });
    };
}
async function createAuditEntry(userId, action, module) {
    try {
        await prisma_1.prisma.auditTrail.create({ data: { userId, action, module: module || null } });
    }
    catch (err) {
        logger_1.logger.error(`Audit entry failed: ${String(err)}`);
    }
}
//# sourceMappingURL=audit.middleware.js.map