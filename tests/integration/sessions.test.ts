import { beforeEach, describe, expect, it } from "vitest";
import {
  createSession,
  generateSessionToken,
  hashSessionToken,
  revokeSessionToken,
  SESSION_TTL_MS,
  validateSessionToken,
} from "@/server/auth/session";
import { getDb } from "@/server/db";
import { createAdmin, resetDatabase } from "./helpers";

describe("database-backed sessions", () => {
  beforeEach(resetDatabase);

  it("creates a 12-hour session and persists only the token hash", async () => {
    const admin = await createAdmin();
    const now = new Date();
    const { token, expiresAt, sessionId } = await createSession(getDb(), {
      userId: admin.id,
      userAgent: "vitest",
      now,
    });

    expect(expiresAt.getTime() - now.getTime()).toBe(SESSION_TTL_MS);
    const row = await getDb().session.findUniqueOrThrow({ where: { id: sessionId } });
    expect(row.tokenHash).toBe(hashSessionToken(token));
    expect(row.tokenHash).not.toContain(token);
    // The raw token appears nowhere in the table.
    const raw = await getDb().$queryRaw<{ n: bigint }[]>`
      SELECT count(*) AS n FROM "Session" s WHERE position(${token} in s::text) > 0`;
    expect(Number(raw[0]?.n)).toBe(0);
  });

  it("resolves a valid token to the administrator", async () => {
    const admin = await createAdmin();
    const { token } = await createSession(getDb(), { userId: admin.id, userAgent: null, now: new Date() });
    await expect(validateSessionToken(getDb(), token)).resolves.toMatchObject({ id: admin.id, email: admin.email });
  });

  it("rejects unknown and malformed tokens", async () => {
    await expect(validateSessionToken(getDb(), generateSessionToken())).resolves.toBeNull();
    await expect(validateSessionToken(getDb(), "nope")).resolves.toBeNull();
  });

  it("rejects an expired session and deletes it", async () => {
    const admin = await createAdmin();
    const issuedAt = new Date(Date.now() - SESSION_TTL_MS - 1000);
    const { token, sessionId } = await createSession(getDb(), { userId: admin.id, userAgent: null, now: issuedAt });

    await expect(validateSessionToken(getDb(), token)).resolves.toBeNull();
    await expect(getDb().session.findUnique({ where: { id: sessionId } })).resolves.toBeNull();
  });

  it("treats the exact expiry instant as expired", async () => {
    const admin = await createAdmin();
    const now = new Date();
    const { token, expiresAt } = await createSession(getDb(), { userId: admin.id, userAgent: null, now });
    await expect(validateSessionToken(getDb(), token, new Date(expiresAt.getTime() - 1))).resolves.not.toBeNull();
    await expect(validateSessionToken(getDb(), token, expiresAt)).resolves.toBeNull();
  });

  it("revocation makes the token unusable", async () => {
    const admin = await createAdmin();
    const { token } = await createSession(getDb(), { userId: admin.id, userAgent: null, now: new Date() });
    await expect(revokeSessionToken(getDb(), token)).resolves.toBe(true);
    await expect(validateSessionToken(getDb(), token)).resolves.toBeNull();
    await expect(revokeSessionToken(getDb(), token)).resolves.toBe(false);
  });

  it("deleting the user cascades to their sessions", async () => {
    const admin = await createAdmin();
    await createSession(getDb(), { userId: admin.id, userAgent: null, now: new Date() });
    await getDb().user.delete({ where: { id: admin.id } });
    await expect(getDb().session.count()).resolves.toBe(0);
  });
});
