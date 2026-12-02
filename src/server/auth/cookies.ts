/**
 * Session cookie naming, serialization and parsing.
 *
 * Pure functions (no env access, no `server-only`) so `proxy.ts` and unit tests
 * can use them. Callers pass `isProduction` explicitly.
 *
 * Production uses the `__Host-` prefix: browsers only accept such a cookie when
 * it is Secure, has Path=/ and no Domain, so it cannot be set or shadowed by a
 * sibling subdomain or over plain HTTP.
 */

export const DEV_SESSION_COOKIE_NAME = "ministock_session";
export const PROD_SESSION_COOKIE_NAME = "__Host-ministock_session";

/** 32 random bytes, base64url without padding. */
const TOKEN_FORMAT = /^[A-Za-z0-9_-]{43}$/;

export function isProductionRuntime(): boolean {
  return process.env.NODE_ENV === "production";
}

export function sessionCookieName(isProduction: boolean): string {
  return isProduction ? PROD_SESSION_COOKIE_NAME : DEV_SESSION_COOKIE_NAME;
}

export function isWellFormedSessionToken(token: string): boolean {
  return TOKEN_FORMAT.test(token);
}

function baseAttributes(isProduction: boolean): string[] {
  // No Domain attribute: the cookie is bound to the exact host.
  const attributes = ["Path=/", "HttpOnly", "SameSite=Lax"];
  if (isProduction) attributes.push("Secure");
  return attributes;
}

export function serializeSessionCookie(token: string, expiresAt: Date, isProduction: boolean): string {
  const maxAgeSeconds = Math.max(0, Math.floor((expiresAt.getTime() - Date.now()) / 1000));
  return [
    `${sessionCookieName(isProduction)}=${token}`,
    ...baseAttributes(isProduction),
    `Max-Age=${maxAgeSeconds}`,
    `Expires=${expiresAt.toUTCString()}`,
  ].join("; ");
}

export function serializeClearedSessionCookie(isProduction: boolean): string {
  return [
    `${sessionCookieName(isProduction)}=`,
    ...baseAttributes(isProduction),
    "Max-Age=0",
    "Expires=Thu, 01 Jan 1970 00:00:00 GMT",
  ].join("; ");
}

export function parseCookieHeader(header: string | null): Map<string, string> {
  const cookies = new Map<string, string>();
  if (!header) return cookies;
  for (const part of header.split(";")) {
    const index = part.indexOf("=");
    if (index <= 0) continue;
    const name = part.slice(0, index).trim();
    const value = part.slice(index + 1).trim();
    // First occurrence wins (most specific path per RFC 6265 ordering).
    if (name && !cookies.has(name)) cookies.set(name, value);
  }
  return cookies;
}

/** Returns the session token from a Cookie header, or null if absent/malformed. */
export function readSessionToken(cookieHeader: string | null, isProduction: boolean): string | null {
  const token = parseCookieHeader(cookieHeader).get(sessionCookieName(isProduction));
  return token && isWellFormedSessionToken(token) ? token : null;
}
