import { createHash, randomBytes } from "node:crypto";
import type { Prisma, PrismaClient } from "@/generated/prisma/client";
import { isWellFormedSessionToken } from "@/server/auth/cookies";

/**
 * Database-backed sessions.
 *
 * The browser holds a random 32-byte token (HttpOnly cookie). The database
 * stores only SHA-256(token), so a database leak does not yield usable
 * session cookies. Sessions expire after a fixed 12 hours (no sliding renewal)
 * and are revoked by deleting the row.
 */

export type DbClient = PrismaClient | Prisma.TransactionClient;

export const SESSION_TTL_MS = 12 * 60 * 60 * 1000;
const USER_AGENT_MAX_LENGTH = 512;

export interface AuthenticatedAdmin {
  id: string;
  email: string;
  sessionId: string;
  sessionExpiresAt: Date;
}

export function generateSessionToken(): string {
  return randomBytes(32).toString("base64url");
}

export function hashSessionToken(token: string): string {
  return createHash("sha256").update(token, "utf8").digest("hex");
}

export async function createSession(
  db: DbClient,
  input: { userId: string; userAgent: string | null; now: Date },
): Promise<{ token: string; expiresAt: Date; sessionId: string }> {
  const token = generateSessionToken();
  const expiresAt = new Date(input.now.getTime() + SESSION_TTL_MS);
  const session = await db.session.create({
    data: {
      tokenHash: hashSessionToken(token),
      userId: input.userId,
      createdAt: input.now,
      expiresAt,
      userAgent: input.userAgent?.slice(0, USER_AGENT_MAX_LENGTH) || null,
    },
    select: { id: true },
  });
  return { token, expiresAt, sessionId: session.id };
}

/**
 * Resolves a raw session token to the administrator it belongs to.
 * Returns null for malformed, unknown or expired tokens; expired sessions are
 * deleted when encountered.
 */
export async function validateSessionToken(
  db: DbClient,
  token: string,
  now: Date = new Date(),
): Promise<AuthenticatedAdmin | null> {
  if (!isWellFormedSessionToken(token)) return null;

  const session = await db.session.findUnique({
    where: { tokenHash: hashSessionToken(token) },
    select: { id: true, expiresAt: true, user: { select: { id: true, email: true } } },
  });
  if (!session) return null;

  if (session.expiresAt.getTime() <= now.getTime()) {
    await db.session.deleteMany({ where: { id: session.id } });
    return null;
  }

  return {
    id: session.user.id,
    email: session.user.email,
    sessionId: session.id,
    sessionExpiresAt: session.expiresAt,
  };
}

/** Deletes the session for `token`. Returns true if a session was revoked. */
export async function revokeSessionToken(db: DbClient, token: string): Promise<boolean> {
  if (!isWellFormedSessionToken(token)) return false;
  const { count } = await db.session.deleteMany({ where: { tokenHash: hashSessionToken(token) } });
  return count > 0;
}

export async function deleteExpiredSessions(db: DbClient, now: Date): Promise<number> {
  const { count } = await db.session.deleteMany({ where: { expiresAt: { lte: now } } });
  return count;
}
