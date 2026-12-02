import "server-only";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { connection } from "next/server";
import { cache } from "react";
import { isProductionRuntime, isWellFormedSessionToken, sessionCookieName } from "@/server/auth/cookies";
import { type AuthenticatedAdmin, validateSessionToken } from "@/server/auth/session";
import { getDb } from "@/server/db";

/**
 * Session lookup for Server Components (pages and layouts).
 *
 * This is the real security boundary for pages: it validates the session
 * against the database. `proxy.ts` only checks that a cookie exists, for faster
 * redirects. Deduplicated per request with React `cache`.
 *
 * Under Cache Components, callers must render inside a <Suspense> boundary
 * because this reads request cookies.
 */
export const getCurrentAdmin = cache(async (): Promise<AuthenticatedAdmin | null> => {
  // Session validity depends on the current time and the database, so it is
  // always decided at request time, never in a prerender or prefetch.
  await connection();
  const cookieStore = await cookies();
  const token = cookieStore.get(sessionCookieName(isProductionRuntime()))?.value;
  if (!token || !isWellFormedSessionToken(token)) return null;
  return validateSessionToken(getDb(), token);
});

/** Returns the signed-in administrator or redirects to /login. */
export async function requireAdmin(): Promise<AuthenticatedAdmin> {
  const admin = await getCurrentAdmin();
  if (!admin) redirect("/login");
  return admin;
}
