import { describe, expect, it } from "vitest";
import {
  DEV_SESSION_COOKIE_NAME,
  parseCookieHeader,
  PROD_SESSION_COOKIE_NAME,
  readSessionToken,
  serializeClearedSessionCookie,
  serializeSessionCookie,
} from "@/server/auth/cookies";
import { generateSessionToken } from "@/server/auth/session";

const attrs = (cookie: string) => cookie.split("; ").slice(1);

describe("session cookie attributes", () => {
  const token = generateSessionToken();
  const expiresAt = new Date(Date.now() + 12 * 60 * 60 * 1000);

  it("development: HttpOnly, SameSite=Lax, Path=/, no Secure, no Domain", () => {
    const cookie = serializeSessionCookie(token, expiresAt, false);
    expect(cookie.startsWith(`${DEV_SESSION_COOKIE_NAME}=${token}; `)).toBe(true);
    expect(attrs(cookie)).toEqual(expect.arrayContaining(["Path=/", "HttpOnly", "SameSite=Lax"]));
    expect(cookie).not.toMatch(/Secure/);
    expect(cookie).not.toMatch(/Domain=/i);
  });

  it("production: __Host- prefix, Secure, HttpOnly, SameSite=Lax, Path=/, no Domain", () => {
    const cookie = serializeSessionCookie(token, expiresAt, true);
    expect(cookie.startsWith(`${PROD_SESSION_COOKIE_NAME}=${token}; `)).toBe(true);
    expect(PROD_SESSION_COOKIE_NAME.startsWith("__Host-")).toBe(true);
    expect(attrs(cookie)).toEqual(expect.arrayContaining(["Path=/", "HttpOnly", "SameSite=Lax", "Secure"]));
    expect(cookie).not.toMatch(/Domain=/i);
  });

  it("expires with the session (12 h)", () => {
    const maxAge = Number(/Max-Age=(\d+)/.exec(serializeSessionCookie(token, expiresAt, true))?.[1]);
    expect(maxAge).toBeGreaterThan(12 * 3600 - 5);
    expect(maxAge).toBeLessThanOrEqual(12 * 3600);
  });

  it("clearing cookie empties the value and expires immediately, with matching attributes", () => {
    for (const isProduction of [false, true]) {
      const cookie = serializeClearedSessionCookie(isProduction);
      const name = isProduction ? PROD_SESSION_COOKIE_NAME : DEV_SESSION_COOKIE_NAME;
      expect(cookie.startsWith(`${name}=; `)).toBe(true);
      expect(cookie).toContain("Max-Age=0");
      expect(cookie.includes("Secure")).toBe(isProduction);
    }
  });
});

describe("cookie parsing", () => {
  it("parses a Cookie header", () => {
    const parsed = parseCookieHeader("a=1; ministock_session=abc; b = 2");
    expect(parsed.get("a")).toBe("1");
    expect(parsed.get("b")).toBe("2");
  });

  it("reads only well-formed session tokens", () => {
    const token = generateSessionToken();
    expect(readSessionToken(`${DEV_SESSION_COOKIE_NAME}=${token}`, false)).toBe(token);
    expect(readSessionToken(`${DEV_SESSION_COOKIE_NAME}=${token}`, true)).toBeNull(); // wrong name in prod
    expect(readSessionToken(`${DEV_SESSION_COOKIE_NAME}=short`, false)).toBeNull();
    expect(readSessionToken(`${DEV_SESSION_COOKIE_NAME}=${"x".repeat(42)}'`, false)).toBeNull();
    expect(readSessionToken(null, false)).toBeNull();
  });
});
