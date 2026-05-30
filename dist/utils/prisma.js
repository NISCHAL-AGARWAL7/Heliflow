"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.prisma = void 0;
exports.connectDB = connectDB;
const client_1 = require("@prisma/client");
const logger_1 = require("./logger");
const db_errors_1 = require("./db-errors");
const globalForPrisma = globalThis;
const client = globalForPrisma.prisma ||
    new client_1.PrismaClient({
        log: process.env.NODE_ENV === 'development' ? ['warn', 'error'] : ['error'],
    });
// Auto-reconnect middleware: retries once on connection-drop errors
client.$use(async (params, next) => {
    try {
        return await next(params);
    }
    catch (err) {
        const isConnectionErr = (0, db_errors_1.isDatabaseConnectionError)(err) ||
            (err instanceof client_1.Prisma.PrismaClientKnownRequestError && (err.code === 'P2024' || err.code === 'P1017'));
        if (isConnectionErr) {
            logger_1.logger.warn(`DB connection lost during ${params.model}.${params.action} — reconnecting and retrying…`);
            try {
                await client.$disconnect();
                await client.$connect();
                return await next(params);
            }
            catch (retryErr) {
                logger_1.logger.error(`DB retry failed for ${params.model}.${params.action}: ${String(retryErr)}`);
                throw retryErr;
            }
        }
        throw err;
    }
});
exports.prisma = client;
if (process.env.NODE_ENV !== 'production')
    globalForPrisma.prisma = exports.prisma;
async function connectDB() {
    try {
        await exports.prisma.$connect();
        logger_1.logger.info('PostgreSQL connected via Prisma');
        return true;
    }
    catch (err) {
        logger_1.logger.error(`Database connection failed: ${String(err)}`);
        if ((0, db_errors_1.isDatabaseConnectionError)(err)) {
            logger_1.logger.warn('Starting API without an active database connection. Requests that need the database will return 503 until it recovers.');
            return false;
        }
        throw err;
    }
}
//# sourceMappingURL=prisma.js.map