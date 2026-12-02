import "server-only";
import { getEnv } from "@/lib/env";
import { isProductionRuntime, readSessionToken, serializeClearedSessionCookie } from "@/server/auth/cookies";
import { checkRequestOrigin, isUnsafeMethod } from "@/server/auth/csrf";
import { type AuthenticatedAdmin, validateSessionToken } from "@/server/auth/session";
import { getDb } from "@/server/db";
import { ApiError, apiErrorResponse, jsonError } from "@/server/http/responses";
import { logSafeError } from "@/server/log";

/**
 * The only way to define an API Route Handler in this project (enforced by a
 * test that scans src/app/api). Every route must state its auth mode:
 *
 *   apiRoute({ auth: "admin" }, async ({ request, admin }) => ...)
 *     → valid database session required, otherwise 401. `admin` is non-null.
 *
 *   apiRoute({ auth: "public" }, async ({ request }) => ...)
 *     → no session required (login, logout, health).
 *
 * For every unsafe method (POST/PUT/PATCH/DELETE), in both modes, the request
 * Origin must match APP_URL (CSRF protection) before anything else runs.
 *
 * Errors: ApiError → its status/code; anything else → 500 with a generic body
 * and a log line containing only the error name and code.
 * All responses get `Cache-Control: no-store`.
 */

export interface PublicRouteContext {
  request: Request;
}

export interface AdminRouteContext extends PublicRouteContext {
  admin: AuthenticatedAdmin;
}

type Handler<Ctx, RouteParams> = (ctx: Ctx, routeContext: RouteParams) => Promise<Response>;
type RouteHandler<RouteParams> = (request: Request, routeContext: RouteParams) => Promise<Response>;

export function apiRoute<RouteParams = unknown>(
  options: { auth: "admin" },
  handler: Handler<AdminRouteContext, RouteParams>,
): RouteHandler<RouteParams>;
export function apiRoute<RouteParams = unknown>(
  options: { auth: "public" },
  handler: Handler<PublicRouteContext, RouteParams>,
): RouteHandler<RouteParams>;
export function apiRoute<RouteParams = unknown>(
  options: { auth: "admin" | "public" },
  handler: Handler<AdminRouteContext, RouteParams> | Handler<PublicRouteContext, RouteParams>,
): RouteHandler<RouteParams> {
  return async (request, routeContext) => {
    let response: Response;
    try {
      if (isUnsafeMethod(request.method)) {
        const check = checkRequestOrigin(request.headers, getEnv().APP_URL);
        if (!check.ok) {
          throw new ApiError(403, "CSRF_REJECTED", "This request was rejected because of its origin.");
        }
      }

      if (options.auth === "admin") {
        const isProduction = isProductionRuntime();
        const token = readSessionToken(request.headers.get("cookie"), isProduction);
        const admin = token ? await validateSessionToken(getDb(), token) : null;
        if (!admin) {
          throw new ApiError(401, "UNAUTHENTICATED", "You must be signed in.", {
            // Drop a stale/expired cookie so the browser stops sending it.
            headers: token ? { "Set-Cookie": serializeClearedSessionCookie(isProduction) } : {},
          });
        }
        response = await (handler as Handler<AdminRouteContext, RouteParams>)({ request, admin }, routeContext);
      } else {
        response = await (handler as Handler<PublicRouteContext, RouteParams>)({ request }, routeContext);
      }
    } catch (error) {
      if (error instanceof ApiError) {
        response = apiErrorResponse(error);
      } else {
        logSafeError(`api ${request.method} ${new URL(request.url).pathname}`, error);
        response = jsonError(500, "INTERNAL_ERROR", "Something went wrong. Please try again.");
      }
    }

    response.headers.set("Cache-Control", "no-store");
    return response;
  };
}
