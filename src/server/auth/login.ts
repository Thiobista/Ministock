import type { PrismaClient } from "@/generated/prisma/client";
import { verifyPasswordOrDummy } from "@/server/auth/password";
import { createSession, deleteExpiredSessions, revokeSessionToken } from "@/server/auth/session";
import { evaluateLoginThrottle, loadThrottleState } from "@/server/auth/throttle";

export type LoginResult =
  | { ok: true; user: { id: string; email: string }; session: { token: string; expiresAt: Date } }
  | { ok: false; reason: "invalid_credentials" }
  | { ok: false; reason: "throttled"; retryAfterSeconds: number };

export interface LoginInput {
  /** Already normalized (trimmed, lowercase). */
  email: string;
  password: string;
  ip: string | null;
  userAgent: string | null;
  /** Session token the browser already holds; revoked on successful login. */
  previousToken?: string | null;
}

const ATTEMPT_RETENTION_MS = 30 * 24 * 60 * 60 * 1000;

/**
 * Checks credentials and creates a session, atomically.
 *
 * Attempts for the same email are serialized with a transaction-scoped
 * PostgreSQL advisory lock, so parallel guesses cannot all pass the throttle
 * check before any failure is recorded. The throttle check, the credential
 * check, the LoginAttempt record and the new session commit together.
 *
 * Unknown emails and wrong passwords take the same path (full Argon2id
 * verification, an attempt record) and produce the same result.
 */
export async function attemptLogin(
  db: PrismaClient,
  input: LoginInput,
  clock: () => Date = () => new Date(),
): Promise<LoginResult> {
  const { email, password, ip, userAgent, previousToken } = input;

  return db.$transaction(
    async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`ministock:login:${email}`}))`;

      // Read the clock after acquiring the lock so waiting requests see
      // the failures recorded by the ones before them.
      const now = clock();

      const decision = evaluateLoginThrottle(await loadThrottleState(tx, { email, ip, now }), now);
      if (!decision.allowed) {
        return {
          ok: false as const,
          reason: "throttled" as const,
          retryAfterSeconds: Math.max(1, Math.ceil(decision.retryAfterMs / 1000)),
        };
      }

      const user = await tx.user.findUnique({
        where: { email },
        select: { id: true, email: true, passwordHash: true },
      });
      const passwordValid = await verifyPasswordOrDummy(user?.passwordHash ?? null, password);
      const success = user !== null && passwordValid;

      await tx.loginAttempt.create({ data: { email, ip, success, createdAt: now } });

      if (!success) return { ok: false as const, reason: "invalid_credentials" as const };

      if (previousToken) await revokeSessionToken(tx, previousToken);
      await deleteExpiredSessions(tx, now);
      await tx.loginAttempt.deleteMany({
        where: { createdAt: { lt: new Date(now.getTime() - ATTEMPT_RETENTION_MS) } },
      });

      const session = await createSession(tx, { userId: user.id, userAgent, now });
      return {
        ok: true as const,
        user: { id: user.id, email: user.email },
        session: { token: session.token, expiresAt: session.expiresAt },
      };
    },
    { maxWait: 10_000, timeout: 20_000 },
  );
}
