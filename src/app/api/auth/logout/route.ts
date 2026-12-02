import { isProductionRuntime, readSessionToken, serializeClearedSessionCookie } from "@/server/auth/cookies";
import { revokeSessionToken } from "@/server/auth/session";
import { getDb } from "@/server/db";
import { apiRoute } from "@/server/http/api-route";
import { jsonData } from "@/server/http/responses";

/**
 * Revokes the current session (deletes its database row) and clears the cookie.
 * Public + idempotent: logging out without a valid session still succeeds and
 * clears any cookie. Still CSRF-checked (POST), so another site cannot log the
 * administrator out.
 */
export const POST = apiRoute({ auth: "public" }, async ({ request }) => {
  const isProduction = isProductionRuntime();
  const token = readSessionToken(request.headers.get("cookie"), isProduction);
  const revoked = token ? await revokeSessionToken(getDb(), token) : false;

  return jsonData({ loggedOut: true, revoked }, { headers: { "Set-Cookie": serializeClearedSessionCookie(isProduction) } });
});
