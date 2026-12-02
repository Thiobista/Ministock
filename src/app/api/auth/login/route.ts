import { getEnv } from "@/lib/env";
import { loginSchema } from "@/lib/validation/auth";
import { getClientIp } from "@/server/auth/client-ip";
import { isProductionRuntime, readSessionToken, serializeSessionCookie } from "@/server/auth/cookies";
import { attemptLogin } from "@/server/auth/login";
import { getDb } from "@/server/db";
import { apiRoute } from "@/server/http/api-route";
import { readJsonBody } from "@/server/http/body";
import { ApiError, jsonData } from "@/server/http/responses";

/** Same message for unknown email and wrong password. */
const INVALID_CREDENTIALS = "Invalid email or password.";

export const POST = apiRoute({ auth: "public" }, async ({ request }) => {
  const input = await readJsonBody(request, loginSchema);
  const isProduction = isProductionRuntime();

  const result = await attemptLogin(getDb(), {
    email: input.email,
    password: input.password,
    ip: getClientIp(request.headers, getEnv().TRUSTED_PROXY_HOPS),
    userAgent: request.headers.get("user-agent"),
    previousToken: readSessionToken(request.headers.get("cookie"), isProduction),
  });

  if (!result.ok) {
    if (result.reason === "throttled") {
      throw new ApiError(
        429,
        "TOO_MANY_ATTEMPTS",
        `Too many sign-in attempts. Try again in ${result.retryAfterSeconds} seconds.`,
        { details: { retryAfterSeconds: result.retryAfterSeconds }, headers: { "Retry-After": String(result.retryAfterSeconds) } },
      );
    }
    throw new ApiError(401, "INVALID_CREDENTIALS", INVALID_CREDENTIALS);
  }

  return jsonData(
    { user: result.user, expiresAt: result.session.expiresAt.toISOString() },
    { headers: { "Set-Cookie": serializeSessionCookie(result.session.token, result.session.expiresAt, isProduction) } },
  );
});
