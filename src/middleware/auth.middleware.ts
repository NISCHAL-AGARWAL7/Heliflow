import { Request, Response, NextFunction } from 'express';
import jwt, { type SignOptions } from 'jsonwebtoken';
import { prisma } from '../utils/prisma';
import { AuthRequest, AuthUser, AuthVendor } from '../types';
import { sendError } from '../utils/response';
import { databaseUnavailableMessage, isDatabaseConnectionError } from '../utils/db-errors';

interface JWTPayload {
  sub: number;
  type: 'user' | 'vendor';
  roles?: string[];
  iat: number;
  exp: number;
}

// ─── Internal User Auth ─────────────────────────────────────────────────────
export async function authenticateUser(
  req: AuthRequest,
  res: Response,
  next: NextFunction
): Promise<void> {
  const authHeader = req.headers.authorization;
  if (!authHeader?.startsWith('Bearer ')) {
    sendError(res, 'Authorization token required', 'UNAUTHORIZED', 401);
    return;
  }

  const token = authHeader.split(' ')[1];

  try {
    const payload = jwt.verify(token, process.env.JWT_SECRET!) as unknown as JWTPayload;

    if (payload.type !== 'user') {
      sendError(res, 'Invalid token type', 'UNAUTHORIZED', 401);
      return;
    }

    // Check session validity
    const session = await prisma.session.findUnique({ where: { token } });
    if (!session || session.expiresAt < new Date()) {
      sendError(res, 'Session expired', 'SESSION_EXPIRED', 401);
      return;
    }

    const user = await prisma.user.findUnique({
      where: { id: payload.sub },
      include: { userRoles: { include: { role: true } } },
    });

    if (!user || !user.isActive) {
      sendError(res, 'User not found or inactive', 'UNAUTHORIZED', 401);
      return;
    }

    req.user = {
      id: user.id,
      username: user.username,
      email: user.email,
      fullName: user.fullName,
      companyCode: user.companyCode,
      roles: user.userRoles.map((ur) => ur.role.roleName),
    };

    next();
  } catch (err) {
    if (isDatabaseConnectionError(err)) {
      sendError(res, databaseUnavailableMessage(), 'DATABASE_UNAVAILABLE', 503);
      return;
    }
    sendError(res, 'Invalid or expired token', 'UNAUTHORIZED', 401);
  }
}

// ─── Vendor Auth ─────────────────────────────────────────────────────────────
export async function authenticateVendor(
  req: AuthRequest,
  res: Response,
  next: NextFunction
): Promise<void> {
  const authHeader = req.headers.authorization;
  if (!authHeader?.startsWith('Bearer ')) {
    sendError(res, 'Authorization token required', 'UNAUTHORIZED', 401);
    return;
  }

  const token = authHeader.split(' ')[1];

  try {
    const payload = jwt.verify(token, process.env.VENDOR_JWT_SECRET!) as unknown as JWTPayload;

    if (payload.type !== 'vendor') {
      sendError(res, 'Invalid token type', 'UNAUTHORIZED', 401);
      return;
    }

    const vendor = await prisma.vendor.findUnique({ where: { id: payload.sub } });
    if (!vendor || !vendor.isActive) {
      sendError(res, 'Vendor not found or inactive', 'UNAUTHORIZED', 401);
      return;
    }

    req.vendor = { id: vendor.id, email: vendor.email, name: vendor.name };
    next();
  } catch (err) {
    if (isDatabaseConnectionError(err)) {
      sendError(res, databaseUnavailableMessage(), 'DATABASE_UNAVAILABLE', 503);
      return;
    }
    sendError(res, 'Invalid or expired token', 'UNAUTHORIZED', 401);
  }
}

// UI role names (seed) + API guard names — both must pass requireRole()
const ROLE_ALIASES: Record<string, string[]> = {
  admin: ['admin', 'Super Admin', 'Administrator'],
  'Super Admin': ['Super Admin', 'admin'],
  Administrator: ['Administrator', 'admin'],
  purchase_clerk: ['purchase_clerk', 'Procurement Manager'],
  'Procurement Manager': ['Procurement Manager', 'purchase_clerk', 'Manager'],
  finance_approver: ['finance_approver', 'Finance Approver', 'Finance Manager'],
  'Finance Approver': ['Finance Approver', 'finance_approver'],
};

// ─── Role Guard ───────────────────────────────────────────────────────────────
export function requireRole(...roles: string[]) {
  return (req: AuthRequest, res: Response, next: NextFunction): void => {
    if (!req.user) {
      sendError(res, 'Unauthorized', 'UNAUTHORIZED', 401);
      return;
    }
    const allowed = new Set(
      roles.flatMap((r) => [r, ...(ROLE_ALIASES[r] || [])])
    );
    const hasRole = req.user!.roles.some((r) => allowed.has(r));
    if (!hasRole) {
      sendError(res, 'Insufficient permissions', 'FORBIDDEN', 403);
      return;
    }
    next();
  };
}

// ─── Magic Link Auth (vendor auto-login via token) ───────────────────────────
export async function authenticateMagicLink(
  req: AuthRequest,
  res: Response,
  next: NextFunction
): Promise<void> {
  const token = req.query.token as string;
  if (!token) {
    sendError(res, 'Magic link token required', 'UNAUTHORIZED', 401);
    return;
  }

  try {
    const payload = jwt.verify(token, process.env.VENDOR_JWT_SECRET!) as unknown as JWTPayload & { rfqId?: number };

    const vendor = await prisma.vendor.findUnique({ where: { id: payload.sub } });
    if (!vendor || !vendor.isActive) {
      sendError(res, 'Invalid magic link', 'UNAUTHORIZED', 401);
      return;
    }

    req.vendor = { id: vendor.id, email: vendor.email, name: vendor.name };
    next();
  } catch (err) {
    if (isDatabaseConnectionError(err)) {
      sendError(res, databaseUnavailableMessage(), 'DATABASE_UNAVAILABLE', 503);
      return;
    }
    sendError(res, 'Invalid or expired magic link', 'LINK_EXPIRED', 401);
  }
}

export function generateUserToken(userId: number, roles: string[]): string {
  const expiresIn = (process.env.JWT_EXPIRES_IN || '7d') as SignOptions['expiresIn'];
  return jwt.sign(
    { sub: userId, type: 'user', roles },
    process.env.JWT_SECRET!,
    { expiresIn }
  );
}

export function generateVendorToken(vendorId: number, rfqId?: number): string {
  const expiresIn = (process.env.VENDOR_JWT_EXPIRES_IN || '24h') as SignOptions['expiresIn'];
  return jwt.sign(
    { sub: vendorId, type: 'vendor', rfqId },
    process.env.VENDOR_JWT_SECRET!,
    { expiresIn }
  );
}
