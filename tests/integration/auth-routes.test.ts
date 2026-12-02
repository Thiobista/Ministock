import { beforeEach, describe, expect, it } from "vitest";
import { POST as login } from "@/app/api/auth/login/route";
import { POST as logout } from "@/app/api/auth/logout/route";
import { GET as me } from "@/app/api/auth/me/route";
import { createSession, hashSessionToken, SESSION_TTL_MS } from "@/server/auth/session";
import { getDb } from "@/server/db";
import { ADMIN_EMAIL, ADMIN_PASSWORD, apiRequest, cookieFromResponse, createAdmin, readJson, resetDatabase } from "./helpers";

type ErrorBody = { error: { code: string; message: string; details?: unknown } };

async function signIn(body: unknown = { email: ADMIN_EMAIL, password: ADMIN_PASSWORD }) {
  return login(apiRequest("/api/auth/login", { body }), undefined);
}

describe("POST /api/auth/login", () => {
  beforeEach(async () => {
    await resetDatabase();
    await createAdmin();
  });

  it("signs in with valid credentials and sets a secure session cookie", async () => {
    const response = await signIn();
    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe("no-store");

    const body = await readJson<{ data: { user: { email: string; id: string }; expiresAt: string } }>(response);
    expect(body.data.user.email).toBe(ADMIN_EMAIL);
    expect(Object.keys(body.data.user).sort()).toEqual(["email", "id"]); // no hash or other fields

    const setCookie = response.headers.get("set-cookie") ?? "";
    expect(setCookie).toMatch(/^ministock_session=[A-Za-z0-9_-]{43}; /);
    expect(setCookie).toContain("HttpOnly");
    expect(setCookie).toContain("SameSite=Lax");
    expect(setCookie).toContain("Path=/");
    expect(setCookie).not.toMatch(/Domain=/i);

    const token = cookieFromResponse(response)?.split("=")[1] ?? "";
    const session = await getDb().session.findUniqueOrThrow({ where: { tokenHash: hashSessionToken(token) } });
    expect(session.userAgent).toBeNull(); // no UA header in this request
    expect(await getDb().loginAttempt.count({ where: { success: true, email: ADMIN_EMAIL } })).toBe(1);
  });

  it("normalizes the submitted email", async () => {
    const response = await signIn({ email: `  ${ADMIN_EMAIL.toUpperCase()} `, password: ADMIN_PASSWORD });
    expect(response.status).toBe(200);
  });

  it("returns the same generic 401 for a wrong password and an unknown email", async () => {
    const wrongPassword = await signIn({ email: ADMIN_EMAIL, password: "wrong password" });
    const unknownEmail = await signIn({ email: "nobody@ministock.test", password: ADMIN_PASSWORD });

    expect(wrongPassword.status).toBe(401);
    expect(unknownEmail.status).toBe(401);
    const a = await readJson<ErrorBody>(wrongPassword);
    const b = await readJson<ErrorBody>(unknownEmail);
    expect(a).toEqual(b);
    expect(a.error).toEqual({ code: "INVALID_CREDENTIALS", message: "Invalid email or password." });
    expect(wrongPassword.headers.get("set-cookie")).toBeNull();

    // Both are recorded as failed attempts under the normalized email.
    expect(await getDb().loginAttempt.count({ where: { success: false } })).toBe(2);
  });

  it("rejects invalid input with 422 field errors and records nothing", async () => {
    const response = await signIn({ email: "not-an-email", password: "" });
    expect(response.status).toBe(422);
    const body = await readJson<{ error: { code: string; details: { fieldErrors: Record<string, string[]> } } }>(
      response,
    );
    expect(body.error.code).toBe("VALIDATION_FAILED");
    expect(Object.keys(body.error.details.fieldErrors).sort()).toEqual(["email", "password"]);
    expect(await getDb().loginAttempt.count()).toBe(0);
  });

  it("rejects non-JSON bodies and malformed JSON", async () => {
    const form = await login(
      apiRequest("/api/auth/login", {
        headers: { "content-type": "application/x-www-form-urlencoded" },
        body: "email=a",
      }),
      undefined,
    );
    expect(form.status).toBe(415);

    const malformed = await login(
      new Request("http://localhost:3000/api/auth/login", {
        method: "POST",
        headers: { origin: "http://localhost:3000", "content-type": "application/json" },
        body: "{not json",
      }),
      undefined,
    );
    expect(malformed.status).toBe(400);
  });

  it("revokes the previous session when signing in again", async () => {
    const first = cookieFromResponse(await signIn());
    const second = await login(apiRequest("/api/auth/login", { body: { email: ADMIN_EMAIL, password: ADMIN_PASSWORD }, cookie: first }), undefined);
    expect(second.status).toBe(200);
    expect(await getDb().session.count()).toBe(1);
    expect((await me(apiRequest("/api/auth/me", { method: "GET", cookie: first }), undefined)).status).toBe(401);
  });
});

describe("CSRF protection on unsafe requests", () => {
  beforeEach(async () => {
    await resetDatabase();
    await createAdmin();
  });

  it("rejects a login without Origin", async () => {
    const response = await login(
      apiRequest("/api/auth/login", { origin: null, body: { email: ADMIN_EMAIL, password: ADMIN_PASSWORD } }),
      undefined,
    );
    expect(response.status).toBe(403);
    expect((await readJson<ErrorBody>(response)).error.code).toBe("CSRF_REJECTED");
    expect(await getDb().loginAttempt.count()).toBe(0); // rejected before any credential check
  });

  it("rejects a foreign Origin", async () => {
    const response = await login(
      apiRequest("/api/auth/login", { origin: "https://evil.example", body: { email: ADMIN_EMAIL, password: ADMIN_PASSWORD } }),
      undefined,
    );
    expect(response.status).toBe(403);
  });

  it("rejects cross-site Fetch Metadata even with a correct Origin", async () => {
    const response = await login(
      apiRequest("/api/auth/login", {
        headers: { "sec-fetch-site": "cross-site" },
        body: { email: ADMIN_EMAIL, password: ADMIN_PASSWORD },
      }),
      undefined,
    );
    expect(response.status).toBe(403);
  });

  it("rejects a cross-site logout, leaving the session intact", async () => {
    const cookie = cookieFromResponse(await signIn());
    const response = await logout(apiRequest("/api/auth/logout", { origin: "https://evil.example", cookie, body: {} }), undefined);
    expect(response.status).toBe(403);
    expect((await me(apiRequest("/api/auth/me", { method: "GET", cookie }), undefined)).status).toBe(200);
  });

  it("accepts the trusted origin", async () => {
    const response = await login(
      apiRequest("/api/auth/login", {
        headers: { "sec-fetch-site": "same-origin" },
        body: { email: ADMIN_EMAIL, password: ADMIN_PASSWORD },
      }),
      undefined,
    );
    expect(response.status).toBe(200);
  });
});

describe("GET /api/auth/me and POST /api/auth/logout", () => {
  beforeEach(async () => {
    await resetDatabase();
    await createAdmin();
  });

  it("returns 401 without a session", async () => {
    const response = await me(apiRequest("/api/auth/me", { method: "GET" }), undefined);
    expect(response.status).toBe(401);
    expect((await readJson<ErrorBody>(response)).error.code).toBe("UNAUTHENTICATED");
  });

  it("returns 401 for a forged token", async () => {
    const response = await me(
      apiRequest("/api/auth/me", { method: "GET", cookie: `ministock_session=${"A".repeat(43)}` }),
      undefined,
    );
    expect(response.status).toBe(401);
    expect(response.headers.get("set-cookie")).toMatch(/Max-Age=0/); // stale cookie is cleared
  });

  it("returns 401 for an expired session", async () => {
    const admin = await getDb().user.findUniqueOrThrow({ where: { email: ADMIN_EMAIL } });
    const { token } = await createSession(getDb(), {
      userId: admin.id,
      userAgent: null,
      now: new Date(Date.now() - SESSION_TTL_MS - 1000),
    });
    const response = await me(apiRequest("/api/auth/me", { method: "GET", cookie: `ministock_session=${token}` }), undefined);
    expect(response.status).toBe(401);
  });

  it("returns the administrator for a valid session", async () => {
    const cookie = cookieFromResponse(await signIn());
    const response = await me(apiRequest("/api/auth/me", { method: "GET", cookie }), undefined);
    expect(response.status).toBe(200);
    const body = await readJson<{ data: { user: { email: string } } }>(response);
    expect(body.data.user.email).toBe(ADMIN_EMAIL);
  });

  it("logout revokes the session in the database, clears the cookie, and the old token stops working", async () => {
    const cookie = cookieFromResponse(await signIn());
    expect(await getDb().session.count()).toBe(1);

    const response = await logout(apiRequest("/api/auth/logout", { cookie, body: {} }), undefined);
    expect(response.status).toBe(200);
    expect(await readJson(response)).toEqual({ data: { loggedOut: true, revoked: true } });
    expect(response.headers.get("set-cookie")).toMatch(/^ministock_session=; .*Max-Age=0/);
    expect(await getDb().session.count()).toBe(0);

    // Replaying the old cookie no longer works.
    expect((await me(apiRequest("/api/auth/me", { method: "GET", cookie }), undefined)).status).toBe(401);
  });

  it("logout without a session still succeeds and clears the cookie", async () => {
    const response = await logout(apiRequest("/api/auth/logout", { body: {} }), undefined);
    expect(response.status).toBe(200);
    expect(await readJson(response)).toEqual({ data: { loggedOut: true, revoked: false } });
  });
});
