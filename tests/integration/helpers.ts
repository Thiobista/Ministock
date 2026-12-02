import { getDb } from "@/server/db";
import { hashPassword } from "@/server/auth/password";
import { assertTestDatabaseName } from "./test-database";

export const ORIGIN = "http://localhost:3000";
export const ADMIN_EMAIL = "admin@ministock.test";
export const ADMIN_PASSWORD = "correct horse battery staple";

/**
 * Empties all tables. Verifies against the live connection that the current
 * database is a *_test database before truncating anything.
 */
export async function resetDatabase(): Promise<void> {
  const db = getDb();
  const rows = await db.$queryRaw<{ name: string }[]>`SELECT current_database() AS name`;
  const name = rows[0]?.name;
  if (!name) throw new Error("could not determine the current database");
  assertTestDatabaseName(name);
  // TRUNCATE does not fire the row-level append-only trigger on StockMovement.
  await db.$executeRaw`TRUNCATE TABLE "ExpenseRevision", "Expense", "StockMovement", "SaleItem", "Sale", "PurchaseItem", "Purchase", "Product", "Category", "Supplier", "Session", "LoginAttempt", "User", "Setting", "ExpenseCategory" RESTART IDENTITY CASCADE`;
}

/** Signs in through the real login route and returns the Cookie header value. */
export async function signInAsAdmin(): Promise<string> {
  const { POST } = await import("@/app/api/auth/login/route");
  const response = await POST(apiRequest("/api/auth/login", { body: { email: ADMIN_EMAIL, password: ADMIN_PASSWORD } }), undefined);
  const cookie = cookieFromResponse(response);
  if (response.status !== 200 || !cookie) throw new Error(`test sign-in failed with status ${response.status}`);
  return cookie;
}

/** Route context for dynamic `[id]` handlers, as Next.js passes it. */
export function routeParams<T extends Record<string, string>>(params: T): { params: Promise<T> } {
  return { params: Promise.resolve(params) };
}

export async function createAdmin(email = ADMIN_EMAIL, password = ADMIN_PASSWORD) {
  return getDb().user.create({ data: { email, passwordHash: await hashPassword(password) } });
}

interface RequestOptions {
  method?: string;
  body?: unknown;
  cookie?: string | null;
  origin?: string | null;
  ip?: string;
  headers?: Record<string, string>;
}

/** Builds a Request as a same-origin browser fetch would send it. */
export function apiRequest(path: string, options: RequestOptions = {}): Request {
  const method = options.method ?? "POST";
  const headers = new Headers(options.headers);
  if (options.origin !== null) headers.set("origin", options.origin ?? ORIGIN);
  if (options.cookie) headers.set("cookie", options.cookie);
  headers.set("x-forwarded-for", options.ip ?? "203.0.113.10");
  let body: string | undefined;
  if (options.body !== undefined) {
    body = JSON.stringify(options.body);
    if (!headers.has("content-type")) headers.set("content-type", "application/json");
  }
  return new Request(`${ORIGIN}${path}`, { method, headers, body });
}

/** "name=value" from a Set-Cookie response header, for sending back as Cookie. */
export function cookieFromResponse(response: Response): string | null {
  const setCookie = response.headers.get("set-cookie");
  if (!setCookie) return null;
  const pair = setCookie.split(";")[0];
  return pair ?? null;
}

export async function readJson<T = Record<string, unknown>>(response: Response): Promise<T> {
  return (await response.json()) as T;
}
