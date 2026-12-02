import { describe, expect, it } from "vitest";
import { accountDelayMs, evaluateLoginThrottle, LOGIN_THROTTLE, type ThrottleState } from "@/server/auth/throttle";

const NOW = new Date("2026-12-02T08:00:00.000Z");
const ago = (ms: number) => new Date(NOW.getTime() - ms);
const SEC = 1000;
const MIN = 60 * SEC;

function state(partial: Partial<ThrottleState> = {}): ThrottleState {
  return { ipRecentFailures: [], accountConsecutiveFailures: 0, accountLastFailureAt: null, ...partial };
}

describe("accountDelayMs (progressive, capped)", () => {
  it.each([
    [0, 0],
    [4, 0],
    [5, 30 * SEC],
    [6, 1 * MIN],
    [7, 2 * MIN],
    [8, 4 * MIN],
    [9, 8 * MIN],
    [10, 15 * MIN],
    [50, 15 * MIN],
  ])("%i consecutive failures → %i ms", (failures, expected) => {
    expect(accountDelayMs(failures)).toBe(expected);
  });
});

describe("evaluateLoginThrottle: account", () => {
  it("allows the first four failures without delay", () => {
    expect(evaluateLoginThrottle(state({ accountConsecutiveFailures: 4, accountLastFailureAt: NOW }), NOW)).toEqual({
      allowed: true,
    });
  });

  it("blocks after the fifth failure until 30 s have passed (boundary)", () => {
    const justBefore = state({ accountConsecutiveFailures: 5, accountLastFailureAt: ago(30 * SEC - 1) });
    expect(evaluateLoginThrottle(justBefore, NOW)).toEqual({ allowed: false, scope: "account", retryAfterMs: 1 });

    const exactly = state({ accountConsecutiveFailures: 5, accountLastFailureAt: ago(30 * SEC) });
    expect(evaluateLoginThrottle(exactly, NOW)).toEqual({ allowed: true });
  });

  it("never locks permanently: even after many failures, 15 minutes later is allowed", () => {
    const many = state({ accountConsecutiveFailures: 500, accountLastFailureAt: ago(15 * MIN - SEC) });
    expect(evaluateLoginThrottle(many, NOW)).toMatchObject({ allowed: false, retryAfterMs: SEC });
    expect(evaluateLoginThrottle({ ...many, accountLastFailureAt: ago(15 * MIN) }, NOW)).toEqual({ allowed: true });
  });
});

describe("evaluateLoginThrottle: IP", () => {
  const failures = (count: number, spacingMs = SEC) => Array.from({ length: count }, (_, i) => ago(i * spacingMs));

  it("allows up to ipMaxFailures - 1 failures in the window", () => {
    expect(evaluateLoginThrottle(state({ ipRecentFailures: failures(LOGIN_THROTTLE.ipMaxFailures - 1) }), NOW)).toEqual({
      allowed: true,
    });
  });

  it("blocks at ipMaxFailures until the oldest counted failure leaves the window", () => {
    const recent = failures(LOGIN_THROTTLE.ipMaxFailures, MIN); // newest now, oldest 9 min ago
    const decision = evaluateLoginThrottle(state({ ipRecentFailures: recent }), NOW);
    expect(decision).toEqual({ allowed: false, scope: "ip", retryAfterMs: 6 * MIN });
  });

  it("allows again exactly when the window has passed (boundary)", () => {
    const recent = failures(LOGIN_THROTTLE.ipMaxFailures, SEC).map(
      (d) => new Date(d.getTime() - (LOGIN_THROTTLE.ipWindowMs - 9 * SEC)),
    );
    expect(evaluateLoginThrottle(state({ ipRecentFailures: recent }), NOW)).toEqual({ allowed: true });
  });
});

describe("evaluateLoginThrottle: combined", () => {
  it("reports the longer restriction when both apply", () => {
    const decision = evaluateLoginThrottle(
      state({
        ipRecentFailures: failures(LOGIN_THROTTLE.ipMaxFailures),
        accountConsecutiveFailures: 10,
        accountLastFailureAt: NOW,
      }),
      NOW,
    );
    expect(decision).toEqual({ allowed: false, scope: "account", retryAfterMs: 15 * MIN });
  });

  function failures(count: number) {
    return Array.from({ length: count }, (_, i) => ago(i * SEC));
  }
});
