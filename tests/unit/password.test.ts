import { describe, expect, it } from "vitest";
import {
  getDummyPasswordHash,
  hashPassword,
  verifyPassword,
  verifyPasswordOrDummy,
} from "@/server/auth/password";

const PASSWORD = "a-Very-long-passphrase-42";
const OWASP_PREFIX = /^\$argon2id\$v=19\$m=19456,t=2,p=1\$/;

describe("password hashing (Argon2id)", () => {
  it("produces Argon2id hashes with OWASP parameters, never the plaintext", async () => {
    const hash = await hashPassword(PASSWORD);
    expect(hash).toMatch(OWASP_PREFIX);
    expect(hash).not.toContain(PASSWORD);
  });

  it("salts every hash", async () => {
    expect(await hashPassword(PASSWORD)).not.toBe(await hashPassword(PASSWORD));
  });

  it("verifies the correct password and rejects others", async () => {
    const hash = await hashPassword(PASSWORD);
    expect(await verifyPassword(hash, PASSWORD)).toBe(true);
    expect(await verifyPassword(hash, `${PASSWORD} `)).toBe(false);
    expect(await verifyPassword(hash, PASSWORD.toLowerCase())).toBe(false);
    expect(await verifyPassword(hash, "")).toBe(false);
  });

  it("treats a malformed stored hash as a failed verification", async () => {
    expect(await verifyPassword("not-a-hash", PASSWORD)).toBe(false);
    expect(await verifyPassword(PASSWORD, PASSWORD)).toBe(false); // plaintext in the column never "matches"
  });
});

describe("unknown-account (dummy hash) path", () => {
  it("uses a real Argon2id hash with the same parameters", async () => {
    expect(await getDummyPasswordHash()).toMatch(OWASP_PREFIX);
  });

  it("always fails", async () => {
    expect(await verifyPasswordOrDummy(null, PASSWORD)).toBe(false);
    expect(await verifyPasswordOrDummy(null, "")).toBe(false);
  });

  it("does a full verification, so it is not obviously faster than a real one", async () => {
    const realHash = await hashPassword(PASSWORD);
    await getDummyPasswordHash(); // exclude one-time dummy creation from timing

    async function medianMs(fn: () => Promise<unknown>): Promise<number> {
      const samples: number[] = [];
      for (let i = 0; i < 5; i++) {
        const start = performance.now();
        await fn();
        samples.push(performance.now() - start);
      }
      samples.sort((a, b) => a - b);
      return samples[2] ?? 0;
    }

    const known = await medianMs(() => verifyPasswordOrDummy(realHash, "wrong-password"));
    const unknown = await medianMs(() => verifyPasswordOrDummy(null, "wrong-password"));
    // Generous bound to stay stable on loaded machines; a skipped hash would be ~0 ms.
    expect(unknown).toBeGreaterThan(known * 0.4);
  });
});
