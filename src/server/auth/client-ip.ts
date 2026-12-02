import { isIP } from "node:net";

/**
 * Resolves the client IP from X-Forwarded-For using a fixed number of trusted
 * proxy hops (TRUSTED_PROXY_HOPS).
 *
 * Each trusted proxy appends the address it received the request from, so the
 * real client is the entry `hops` positions from the RIGHT. Entries further left
 * were supplied by the client and are ignored, which makes spoofing via a forged
 * X-Forwarded-For header ineffective.
 *
 *   hops = 0 → forwarding headers are ignored; IP is unknown (null)
 *   hops = 1 → one trusted proxy (e.g. Vercel, or a single nginx)
 *
 * Returns null when the header is missing, too short, or not a valid IP.
 */
export function getClientIp(headers: Headers, trustedProxyHops: number): string | null {
  if (trustedProxyHops < 1) return null;

  const header = headers.get("x-forwarded-for");
  if (!header) return null;

  const entries = header
    .split(",")
    .map((entry) => entry.trim())
    .filter((entry) => entry.length > 0);

  const candidate = entries[entries.length - trustedProxyHops];
  if (!candidate || isIP(candidate) === 0) return null;
  return candidate;
}
