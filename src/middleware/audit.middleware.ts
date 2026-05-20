import { Response, NextFunction } from 'express';
import { AuthRequest } from '../types';
import { prisma } from '../utils/prisma';
import { logger } from '../utils/logger';

export function auditLog(action: string, module?: string) {
  return async (req: AuthRequest, res: Response, next: NextFunction): Promise<void> => {
    next();

    // Log after response
    setImmediate(async () => {
      try {
        await prisma.auditTrail.create({
          data: {
            userId: req.user?.id || null,
            action,
            module: module || null,
          },
        });
      } catch (err) {
        logger.error(`Audit log failed: ${String(err)}`);
      }
    });
  };
}

export async function createAuditEntry(
  userId: number | null,
  action: string,
  module?: string
): Promise<void> {
  try {
    await prisma.auditTrail.create({ data: { userId, action, module: module || null } });
  } catch (err) {
    logger.error(`Audit entry failed: ${String(err)}`);
  }
}
