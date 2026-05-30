export function isDatabaseConnectionError(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false;

  const maybeErr = err as { name?: string; code?: string; message?: string };
  const message = maybeErr.message || String(err);

  return (
    maybeErr.name === 'PrismaClientInitializationError' ||
    maybeErr.code === 'P1001' ||
    maybeErr.code === 'P1002' ||
    /can't reach database server/i.test(message) ||
    /server has closed the connection/i.test(message) ||
    /connection reset by peer/i.test(message) ||
    /connection terminated/i.test(message)
  );
}

export function databaseUnavailableMessage(): string {
  return 'Database is temporarily unavailable. Check the Neon database connection and try again.';
}
