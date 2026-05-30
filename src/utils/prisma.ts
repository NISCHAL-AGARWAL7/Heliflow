import { Prisma, PrismaClient } from '@prisma/client';
import { logger } from './logger';
import { isDatabaseConnectionError } from './db-errors';

const globalForPrisma = globalThis as unknown as { prisma: PrismaClient };

const client =
  globalForPrisma.prisma ||
  new PrismaClient({
    log: process.env.NODE_ENV === 'development' ? ['warn', 'error'] : ['error'],
  });

// Auto-reconnect middleware: retries once on connection-drop errors
client.$use(async (params: Prisma.MiddlewareParams, next: (params: Prisma.MiddlewareParams) => Promise<unknown>) => {
  try {
    return await next(params);
  } catch (err) {
    const isConnectionErr =
      isDatabaseConnectionError(err) ||
      (err instanceof Prisma.PrismaClientKnownRequestError && (err.code === 'P2024' || err.code === 'P1017'));

    if (isConnectionErr) {
      logger.warn(`DB connection lost during ${params.model}.${params.action} — reconnecting and retrying…`);
      try {
        await client.$disconnect();
        await client.$connect();
        return await next(params);
      } catch (retryErr) {
        logger.error(`DB retry failed for ${params.model}.${params.action}: ${String(retryErr)}`);
        throw retryErr;
      }
    }
    throw err;
  }
});

export const prisma = client;

if (process.env.NODE_ENV !== 'production') globalForPrisma.prisma = prisma;

export async function connectDB(): Promise<boolean> {
  try {
    await prisma.$connect();
    logger.info('PostgreSQL connected via Prisma');
    return true;
  } catch (err) {
    logger.error(`Database connection failed: ${String(err)}`);
    if (isDatabaseConnectionError(err)) {
      logger.warn('Starting API without an active database connection. Requests that need the database will return 503 until it recovers.');
      return false;
    }
    throw err;
  }
}

