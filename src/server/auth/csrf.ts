/**
 * CSRF defence for state-changing requests.
 *
 * Every unsafe request (POST/PUT/PATCH/DELETE) must:
 *   1. carry an `Origin` header exactly equal to the configured APP_URL origin
 *      (browsers always send Origin on cross-origin and same-origin unsafe
 *      fetches; a missing Origin is rejected), and
 *   2. if the browser sends Fetch Metadata, have `Sec-Fetch-Site: same-origin`
 *      (rejects cross-site and sibling-subdomain "same-site" requests).
 *
 * The trusted origin comes from configuration, never from the incoming Host
 * header, which a proxy or attacker can influence. SameSite=Lax cookies are an
 * additional layer, not the defence itself.
 */

export const UNSAFE_METHODS: ReadonlySet<string> = new Set(["POST", "PUT", "PATCH", "DELETE"]);

export type OriginCheck =
  | { ok: true }
  | { ok: false; reason: "missing-origin" | "origin-mismatch" | "cross-site-request" };

export function isUnsafeMethod(method: string): boolean {
  return UNSAFE_METHODS.has(method.toUpperCase());
}

export function checkRequestOrigin(headers: Headers, trustedOrigin: string): OriginCheck {
  const fetchSite = headers.get("sec-fetch-site");
  if (fetchSite !== null && fetchSite !== "same-origin") {
    return { ok: false, reason: "cross-site-request" };
  }

  const origin = headers.get("origin");
  if (origin === null || origin === "") return { ok: false, reason: "missing-origin" };
  if (origin !== trustedOrigin) return { ok: false, reason: "origin-mismatch" };

  return { ok: true };
}
