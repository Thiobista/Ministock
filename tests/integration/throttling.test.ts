import { beforeEach, describe, expect, it } from "vitest";
import { POST as login } from "@/app/api/auth/login/route";
import { LOGIN_THROTTLE } from "@/server/auth/throttle";
import { getDb } from "@/server/db";
import { ADMIN_EMAIL, ADMIN_PASSWORD, apiRequest, createAdmin, readJson, resetDatabase } from "./helpers";

type ThrottledBody = { error: { code: string; message: string; details: { retryAfterSeconds: number } } };

function attempt(password: string, options: { email?: string; ip?: string } = {}) {
  return login(
    apiRequest("/api/auth/login", { ip: options.ip, body: { email: options.email ?? ADMIN_EMAIL, password } }),
    undefined,
  );
}

/** Moves every recorded attempt `ms` into the past (simulates waiting). */
async function ageAttempts(ms: number) {
  await getDb().$executeRaw`UPDATE "LoginAttempt" SET "createdAt" = "createdAt" - (${ms}::int * interval '1 millisecond')`;
}

describe("account-level progressive throttling", () => {
  beforeEach(async () => {
    await resetDatabase();
    await createAdmin();
  });

  it("allows 4 failures, then requires a 30 s cool-down, even for the correct password", async () => {
    for (let i = 0; i < 4; i++) expect((await attempt("wrong", { ip: `198.51.100.${i}` })).status).toBe(401);
    expect((await attempt("wrong", { ip: "198.51.100.9" })).status).toBe(401); // 5th failure is still checked

    const blocked = await attempt(ADMIN_PASSWORD, { ip: "198.51.100.10" });
    expect(blocked.status).toBe(429);
    const body = await readJson<ThrottledBody>(blocked);
    expect(body.error.code).toBe("TOO_MANY_ATTEMPTS");
    expect(body.error.details.retryAfterSeconds).toBeGreaterThan(25);
    expect(body.error.details.retryAfterSeconds).toBeLessThanOrEqual(30);
    expect(blocked.headers.get("retry-after")).toBe(String(body.error.details.retryAfterSeconds));
  });

  it("does not record throttled requests, so hammering does not extend the cool-down", async () => {
    for (let i = 0; i < 5; i++) await attempt("wrong", { ip: `198.51.100.${i}` });
    const recorded = await getDb().loginAttempt.count();
    for (let i = 0; i < 3; i++) expect((await attempt("wrong")).status).toBe(429);
    expect(await getDb().loginAttempt.count()).toBe(recorded);
  });

  it("lifts the restriction after the cool-down and grows it on further failures", async () => {
    for (let i = 0; i < 5; i++) await attempt("wrong", { ip: `198.51.100.${i}` });
    await ageAttempts(30_000);
    expect((await attempt("wrong")).status).toBe(401); // 6th failure allowed after 30 s

    const blocked = await attempt(ADMIN_PASSWORD);
    expect(blocked.status).toBe(429);
    const seconds = (await readJson<ThrottledBody>(blocked)).error.details.retryAfterSeconds;
    expect(seconds).toBeGreaterThan(55);
    expect(seconds).toBeLessThanOrEqual(60); // 6 failures → 1 minute
  });

  it("is never permanent: after 15 minutes even a long failure streak may retry", async () => {
    await getDb().loginAttempt.createMany({
      data: Array.from({ length: 40 }, () => ({ email: ADMIN_EMAIL, ip: null, success: false })),
    });
    expect((await attempt(ADMIN_PASSWORD)).status).toBe(429);
    await ageAttempts(LOGIN_THROTTLE.accountMaxDelayMs);
    expect((await attempt(ADMIN_PASSWORD)).status).toBe(200);
  });

  it("a successful login resets the consecutive-failure count", async () => {
    for (let i = 0; i < 4; i++) await attempt("wrong", { ip: `198.51.100.${i}` });
    expect((await attempt(ADMIN_PASSWORD)).status).toBe(200);
    for (let i = 0; i < 4; i++) expect((await attempt("wrong", { ip: `198.51.100.${i}` })).status).toBe(401);
  });

  it("applies to unknown emails identically (no account enumeration)", async () => {
    for (let i = 0; i < 5; i++) await attempt("wrong", { email: "ghost@ministock.test", ip: `198.51.100.${i}` });
    expect((await attempt("wrong", { email: "ghost@ministock.test" })).status).toBe(429);
    // The real account is unaffected by failures against another email.
    expect((await attempt(ADMIN_PASSWORD)).status).toBe(200);
  });

  it("serializes concurrent attempts: parallel guesses cannot bypass the limit", async () => {
    const statuses = await Promise.all(
      Array.from({ length: 8 }, (_, i) => attempt(`wrong-${i}`, { ip: `198.51.100.${i}` }).then((r) => r.status)),
    );
    expect(statuses.filter((s) => s === 401)).toHaveLength(5);
    expect(statuses.filter((s) => s === 429)).toHaveLength(3);
    expect(await getDb().loginAttempt.count({ where: { success: false } })).toBe(5);
  });
});

describe("per-IP throttling", () => {
  beforeEach(async () => {
    await resetDatabase();
    await createAdmin();
  });

  it(`blocks an IP after ${LOGIN_THROTTLE.ipMaxFailures} failures across different emails, without affecting other IPs`, async () => {
    const ip = "203.0.113.50";
    for (let i = 0; i < LOGIN_THROTTLE.ipMaxFailures; i++) {
      expect((await attempt("wrong", { ip, email: `user${i}@ministock.test` })).status).toBe(401);
    }
    const blocked = await attempt(ADMIN_PASSWORD, { ip });
    expect(blocked.status).toBe(429);

    expect((await attempt(ADMIN_PASSWORD, { ip: "203.0.113.51" })).status).toBe(200);
  });

  it("forgets failures once they leave the 15-minute window", async () => {
    const ip = "203.0.113.60";
    for (let i = 0; i < LOGIN_THROTTLE.ipMaxFailures; i++) await attempt("wrong", { ip, email: `u${i}@ministock.test` });
    expect((await attempt(ADMIN_PASSWORD, { ip })).status).toBe(429);
    await ageAttempts(LOGIN_THROTTLE.ipWindowMs);
    expect((await attempt(ADMIN_PASSWORD, { ip })).status).toBe(200);
  });

  it("does not trust a client-forged X-Forwarded-For prefix", async () => {
    const realIp = "203.0.113.70";
    for (let i = 0; i < LOGIN_THROTTLE.ipMaxFailures; i++) {
      await attempt("wrong", { ip: `10.9.9.${i}, ${realIp}`, email: `x${i}@ministock.test` });
    }
    // All failures were attributed to the proxy-appended (rightmost) address.
    expect(await getDb().loginAttempt.count({ where: { ip: realIp } })).toBe(LOGIN_THROTTLE.ipMaxFailures);
    expect((await attempt(ADMIN_PASSWORD, { ip: `1.1.1.1, ${realIp}` })).status).toBe(429);
  });
});
