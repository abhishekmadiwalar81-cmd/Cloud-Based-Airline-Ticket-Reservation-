import type { Request, Response, NextFunction } from 'express';
import { eq } from 'drizzle-orm';
import { db } from '../db/index.ts';
import { users, auditEvents } from '../db/schema.ts';
import { adminAuth } from '../lib/firebase-admin.ts';
import { verifySessionToken } from './security.ts';

export type AppUserRole = 'traveler' | 'staff' | 'admin';

export interface AuthenticatedUser {
  id: number;
  uid: string;
  email: string;
  fullName: string;
  phone: string | null;
  role: AppUserRole;
  isActive: boolean;
}

export interface AuthRequest extends Request {
  authUser?: AuthenticatedUser;
}

const INITIAL_ADMIN_EMAILS = new Set(
  [
    process.env['INITIAL_ADMIN_EMAIL']?.toLowerCase().trim(),
    'abhishekmadiwalar81@gmail.com',
  ].filter(Boolean) as string[],
);

export async function syncFirebaseUser(uid: string, email: string, name?: string): Promise<AuthenticatedUser> {
  const normalizedEmail = email.toLowerCase().trim();
  const shouldBeAdmin = INITIAL_ADMIN_EMAILS.has(normalizedEmail);
  const existing = await db.select().from(users).where(eq(users.email, normalizedEmail));

  if (existing.length > 0) {
    const row = existing[0]!;
    const nextRole: AppUserRole = shouldBeAdmin ? 'admin' : row.role;
    const [updated] = await db
      .update(users)
      .set({
        uid,
        fullName: row.fullName === 'Traveler' && name ? name : row.fullName,
        role: nextRole,
        updatedAt: new Date(),
      })
      .where(eq(users.id, row.id))
      .returning();
    return {
      id: updated!.id,
      uid: updated!.uid,
      email: updated!.email,
      fullName: updated!.fullName,
      phone: updated!.phone,
      role: updated!.role,
      isActive: updated!.isActive,
    };
  }

  const [created] = await db
    .insert(users)
    .values({
      uid,
      email: normalizedEmail,
      fullName: name?.trim() || normalizedEmail.split('@')[0] || 'Traveler',
      role: shouldBeAdmin ? 'admin' : 'traveler',
      isActive: true,
    })
    .onConflictDoUpdate({
      target: users.uid,
      set: { email: normalizedEmail, updatedAt: new Date() },
    })
    .returning();

  return {
    id: created!.id,
    uid: created!.uid,
    email: created!.email,
    fullName: created!.fullName,
    phone: created!.phone,
    role: created!.role,
    isActive: created!.isActive,
  };
}

async function resolveBearerUser(req: Request): Promise<AuthenticatedUser | null> {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) return null;
  const token = authHeader.slice('Bearer '.length).trim();
  if (!token) return null;

  // Path 1: Custom server-signed session token (email/password auth)
  if (token.startsWith('ma.')) {
    const payload = verifySessionToken(token);
    if (!payload) return null;
    const [row] = await db.select().from(users).where(eq(users.uid, payload.uid));
    if (!row || !row.isActive) return null;
    return {
      id: row.id,
      uid: row.uid,
      email: row.email,
      fullName: row.fullName,
      phone: row.phone,
      role: row.role,
      isActive: row.isActive,
    };
  }

  // Path 2: Cryptographically verified Firebase ID token
  try {
    const decoded = await adminAuth.verifyIdToken(token);
    const email = decoded.email;
    if (!email) return null;
    const user = await syncFirebaseUser(decoded.uid, email, decoded.name);
    if (!user.isActive) return null;
    return user;
  } catch {
    return null;
  }
}

export async function optionalAuth(req: AuthRequest, _res: Response, next: NextFunction) {
  try {
    const user = await resolveBearerUser(req);
    if (user) req.authUser = user;
  } catch {
    // Non-fatal on optional auth endpoints
  }
  next();
}

export async function requireAuth(req: AuthRequest, res: Response, next: NextFunction) {
  try {
    const user = await resolveBearerUser(req);
    if (!user) {
      res.status(401).json({
        error: 'Authentication required',
        code: 'UNAUTHORIZED',
        message: 'Please sign in with a valid account token to continue.',
      });
      return;
    }
    req.authUser = user;
    next();
  } catch (err) {
    console.error('Auth verification error:', err);
    res.status(401).json({ error: 'Authentication failed', code: 'UNAUTHORIZED' });
  }
}

export function requireRole(...allowedRoles: AppUserRole[]) {
  return (req: AuthRequest, res: Response, next: NextFunction) => {
    if (!req.authUser) {
      res.status(401).json({ error: 'Authentication required', code: 'UNAUTHORIZED' });
      return;
    }
    if (!allowedRoles.includes(req.authUser.role)) {
      res.status(403).json({
        error: 'Forbidden',
        code: 'FORBIDDEN',
        message: `Requires one of the following roles: ${allowedRoles.join(', ')}.`,
      });
      return;
    }
    next();
  };
}

export async function logAuditEvent(params: {
  actor?: AuthenticatedUser | null;
  actorEmail?: string;
  action: string;
  entityType: string;
  entityId: string | number;
  details?: Record<string, unknown>;
  ipAddress?: string | undefined;
}) {
  try {
    await db.insert(auditEvents).values({
      actorUserId: params.actor?.id ?? null,
      actorEmail: params.actor?.email ?? params.actorEmail ?? 'system',
      action: params.action,
      entityType: params.entityType,
      entityId: String(params.entityId),
      details: params.details ?? {},
      ipAddress: params.ipAddress ?? null,
    });
  } catch (err) {
    console.error('Failed to record audit event:', err);
  }
}
