import type { DbClient } from "@/server/auth/session";

/**
 * Database-backed login throttling (works across serverless instances).
 *
 * Two independent limits; a request is refused if either applies:
 *
 * 1. Per IP (only when the client IP is known via a trusted proxy):
 *    at most IP_MAX_FAILURES failed checks in a sliding IP_WINDOW.
 *
 * 2. Per account (normalized email), progressive:
 *    consecutive failures since the last successful login (looking back at most
 *    ACCOUNT_LOOKBACK) earn a growing cool-down after the most recent failure:
 *      1–4 failures → none, 5 → 30 s, 6 → 1 min, 7 → 2 min, 8 → 4 min,
 *      9 → 8 min, 10+ → 15 min (cap).
 *    There is never a permanent lock-out: the administrator can always retry
 *    after at most 15 minutes, so an attacker cannot deny access indefinitely.
 *
 * Refused (throttled) requests are not recorded, so hammering a blocked account
 * does not extend its cool-down.
 */
export const LOGIN_THROTTLE = Object.freeze({
  ipWindowMs: 15 * 60 * 1000,
  ipMaxFailures: 10,
  accountLookbackMs: 24 * 60 * 60 * 1000,
  accountFreeFailures: 4,
  accountBaseDelayMs: 30 * 1000,
  accountMaxDelayMs: 15 * 60 * 1000,
});

export interface ThrottleState {
  /** Most recent failed attempts from this IP inside the window, newest first (≤ ipMaxFailures). */
  ipRecentFailures: Date[];
  /** Failed attempts for this email since its last success (within the lookback). */
  accountConsecutiveFailures: number;
  accountLastFailureAt: Date | null;
}

export type ThrottleDecision =
  | { allowed: true }
  | { allowed: false; scope: "ip" | "account"; retryAfterMs: number };

export function accountDelayMs(consecutiveFailures: number): number {
  const { accountFreeFailures, accountBaseDelayMs, accountMaxDelayMs } = LOGIN_THROTTLE;
  if (consecutiveFailures <= accountFreeFailures) return 0;
  const exponent = consecutiveFailures - accountFreeFailures - 1;
  return Math.min(accountMaxDelayMs, accountBaseDelayMs * 2 ** exponent);
}

/** Pure decision function; all inputs explicit for deterministic tests. */
export function evaluateLoginThrottle(state: ThrottleState, now: Date): ThrottleDecision {
  const blocks: { scope: "ip" | "account"; retryAfterMs: number }[] = [];

  if (state.ipRecentFailures.length >= LOGIN_THROTTLE.ipMaxFailures) {
    // The window frees up when the oldest of the counted failures ages out.
    const oldestCounted = state.ipRecentFailures[LOGIN_THROTTLE.ipMaxFailures - 1];
    if (oldestCounted) {
      const retryAfterMs = oldestCounted.getTime() + LOGIN_THROTTLE.ipWindowMs - now.getTime();
      if (retryAfterMs > 0) blocks.push({ scope: "ip", retryAfterMs });
    }
  }

  const delay = accountDelayMs(state.accountConsecutiveFailures);
  if (delay > 0 && state.accountLastFailureAt) {
    const retryAfterMs = state.accountLastFailureAt.getTime() + delay - now.getTime();
    if (retryAfterMs > 0) blocks.push({ scope: "account", retryAfterMs });
  }

  if (blocks.length === 0) return { allowed: true };
  const longest = blocks.reduce((a, b) => (b.retryAfterMs > a.retryAfterMs ? b : a));
  return { allowed: false, ...longest };
}

export async function loadThrottleState(
  db: DbClient,
  input: { email: string; ip: string | null; now: Date },
): Promise<ThrottleState> {
  const { email, ip, now } = input;

  const ipRecentFailures = ip
    ? (
        await db.loginAttempt.findMany({
          where: { ip, success: false, createdAt: { gt: new Date(now.getTime() - LOGIN_THROTTLE.ipWindowMs) } },
          orderBy: { createdAt: "desc" },
          take: LOGIN_THROTTLE.ipMaxFailures,
          select: { createdAt: true },
        })
      ).map((attempt) => attempt.createdAt)
    : [];

  const lastSuccess = await db.loginAttempt.findFirst({
    where: { email, success: true },
    orderBy: { createdAt: "desc" },
    select: { createdAt: true },
  });
  const lookbackStart = now.getTime() - LOGIN_THROTTLE.accountLookbackMs;
  const since = new Date(Math.max(lookbackStart, lastSuccess?.createdAt.getTime() ?? 0));

  const failures = await db.loginAttempt.aggregate({
    where: { email, success: false, createdAt: { gt: since } },
    _count: { _all: true },
    _max: { createdAt: true },
  });

  return {
    ipRecentFailures,
    accountConsecutiveFailures: failures._count._all,
    accountLastFailureAt: failures._max.createdAt,
  };
}
