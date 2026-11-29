import { createHash, randomBytes } from 'node:crypto';
import { prisma } from './prisma.js';
import { config } from '../config.js';
import { isSessionExpired } from '../domain/auth.js';

export function hashToken(token) {
  return createHash('sha256').update(token).digest('hex');
}

export async function createSession(userId, absoluteMinutes = config.sessionAbsoluteMinutes) {
  const token = randomBytes(32).toString('base64url');
  const now = new Date();
  const expiresAt = new Date(now.getTime() + absoluteMinutes * 60_000);
  const session = await prisma.session.create({
    data: {
      userId,
      tokenHash: hashToken(token),
      createdAt: now,
      lastActivityAt: now,
      expiresAt,
    },
  });
  return { token, session };
}

export async function findValidSession(token) {
  if (typeof token !== 'string' || token === '') return null;
  const session = await prisma.session.findUnique({
    where: { tokenHash: hashToken(token) },
    include: { user: true },
  });
  if (!session) return null;
  if (session.revokedAt !== null) return null;

  // Backward compatibility with direct expiresAt overrides
  if (session.expiresAt && session.expiresAt.getTime() <= Date.now()) return null;

  const now = new Date();
  if (
    isSessionExpired(session, {
      now,
      idleMinutes: config.sessionIdleMinutes,
      absoluteMinutes: config.sessionAbsoluteMinutes,
    })
  ) {
    return null;
  }

  // Sliding idle renewal: update last_activity_at on every successful authenticated request
  await prisma.session.update({
    where: { id: session.id },
    data: { lastActivityAt: now },
  });
  session.lastActivityAt = now;

  return session;
}

export async function revokeSession(sessionId) {
  return prisma.session.update({
    where: { id: sessionId },
    data: { revokedAt: new Date() },
  });
}
