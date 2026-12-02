import { describe, expect, it } from "vitest";
import { checkRequestOrigin, isUnsafeMethod } from "@/server/auth/csrf";

const TRUSTED = "https://ministock.example.com";
const headers = (init: Record<string, string>) => new Headers(init);

describe("isUnsafeMethod", () => {
  it.each(["POST", "PUT", "PATCH", "DELETE", "post"])("%s is unsafe", (m) => expect(isUnsafeMethod(m)).toBe(true));
  it.each(["GET", "HEAD", "OPTIONS"])("%s is safe", (m) => expect(isUnsafeMethod(m)).toBe(false));
});

describe("checkRequestOrigin", () => {
  it("accepts the trusted origin", () => {
    expect(checkRequestOrigin(headers({ origin: TRUSTED }), TRUSTED)).toEqual({ ok: true });
    expect(checkRequestOrigin(headers({ origin: TRUSTED, "sec-fetch-site": "same-origin" }), TRUSTED)).toEqual({
      ok: true,
    });
  });

  it("rejects a missing or empty Origin", () => {
    expect(checkRequestOrigin(headers({}), TRUSTED)).toEqual({ ok: false, reason: "missing-origin" });
    expect(checkRequestOrigin(headers({ origin: "" }), TRUSTED)).toEqual({ ok: false, reason: "missing-origin" });
  });

  it.each([
    "https://evil.example",
    "http://ministock.example.com", // scheme differs
    "https://ministock.example.com:8443", // port differs
    "https://sub.ministock.example.com",
    "null",
  ])("rejects origin %s", (origin) => {
    expect(checkRequestOrigin(headers({ origin }), TRUSTED)).toEqual({ ok: false, reason: "origin-mismatch" });
  });

  it("does not trust the Host header", () => {
    const h = headers({ origin: "https://attacker.test", host: "attacker.test" });
    expect(checkRequestOrigin(h, TRUSTED).ok).toBe(false);
  });

  it.each(["cross-site", "same-site", "none"])("rejects Sec-Fetch-Site: %s even with a matching Origin", (site) => {
    expect(checkRequestOrigin(headers({ origin: TRUSTED, "sec-fetch-site": site }), TRUSTED)).toEqual({
      ok: false,
      reason: "cross-site-request",
    });
  });
});
