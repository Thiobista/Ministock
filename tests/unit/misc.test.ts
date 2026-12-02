import { describe, expect, it } from "vitest";
import { scramSha256Verifier } from "../../scripts/db/scram";
import { formatBusinessDateTime } from "@/lib/dates";
import { describeError } from "@/server/log";

describe("scramSha256Verifier", () => {
  it("produces a PostgreSQL SCRAM-SHA-256 verifier without the plaintext", () => {
    const verifier = scramSha256Verifier("app-password-123");
    expect(verifier).toMatch(/^SCRAM-SHA-256\$4096:[A-Za-z0-9+/=]{24}\$[A-Za-z0-9+/=]{44}:[A-Za-z0-9+/=]{44}$/);
    expect(verifier).not.toContain("app-password-123");
  });

  it("is deterministic for a given salt and differs per salt", () => {
    const salt = Buffer.alloc(16, 7);
    expect(scramSha256Verifier("pw-123456789", 4096, salt)).toBe(scramSha256Verifier("pw-123456789", 4096, salt));
    expect(scramSha256Verifier("pw-123456789")).not.toBe(scramSha256Verifier("pw-123456789"));
  });

  it("rejects passwords that PostgreSQL would SASLprep-normalize", () => {
    expect(() => scramSha256Verifier("pässwörd-123")).toThrow(/printable ASCII/);
    expect(() => scramSha256Verifier("has space 123")).toThrow(/printable ASCII/);
  });
});

describe("formatBusinessDateTime", () => {
  it("renders in Africa/Addis_Ababa (UTC+3, crossing midnight)", () => {
    expect(formatBusinessDateTime(new Date("2026-12-01T21:30:00Z"))).toBe("02 Dec 2026, 00:30");
    expect(formatBusinessDateTime(new Date("2026-12-02T05:00:00Z"))).toBe("02 Dec 2026, 08:00");
  });
});

describe("describeError", () => {
  it("keeps only the name and a safe code", () => {
    const error = Object.assign(new Error("password authentication failed for postgresql://u:SECRET@h/db"), {
      code: "28P01",
    });
    expect(describeError(error)).toEqual({ name: "Error", code: "28P01" });
    expect(JSON.stringify(describeError(error))).not.toContain("SECRET");
  });

  it("finds codes on nested causes and Prisma adapter metadata", () => {
    const nested = new Error("outer", { cause: Object.assign(new Error("inner"), { code: "ECONNREFUSED" }) });
    expect(describeError(nested)).toEqual({ name: "Error", code: "ECONNREFUSED" });
    const prismaLike = Object.assign(new Error("x"), {
      meta: { driverAdapterError: { cause: { originalCode: "57P01" } } },
    });
    expect(describeError(prismaLike)).toEqual({ name: "Error", code: "57P01" });
  });

  it("ignores codes that are not short identifiers", () => {
    expect(describeError(Object.assign(new Error("x"), { code: "contains spaces and secrets" }))).toEqual({
      name: "Error",
    });
  });
});
