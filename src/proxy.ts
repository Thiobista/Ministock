import { type NextRequest, NextResponse } from "next/server";
import { sessionCookieName } from "@/server/auth/cookies";

/**
 * Navigation helper only, NOT a security boundary: redirects page requests
 * without a session cookie to /login before rendering. Whether the cookie
 * holds a valid session is decided on the server by requireAdmin() (pages)
 * and apiRoute (API), both of which check the database.
 *
 * API routes, /login and static assets are excluded by the matcher.
 */
export function proxy(request: NextRequest) {
  const cookieName = sessionCookieName(process.env.NODE_ENV === "production");
  if (!request.cookies.has(cookieName)) {
    return NextResponse.redirect(new URL("/login", request.url));
  }
  return NextResponse.next();
}

export const config = {
  matcher: ["/((?!api/|login|_next/static|_next/image|favicon\\.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp|ico)$).*)"],
};
