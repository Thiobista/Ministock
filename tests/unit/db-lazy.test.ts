import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

type GlobalWithPrisma = typeof globalThis & { __ministockPrisma?: { $disconnect(): Promise<void> } };
const g = globalThis as GlobalWithPrisma;

const REQUIRED_VARS = ["DATABASE_URL", "APP_URL", "CRON_SECRET"] as const;

function clearRuntimeEnv() {
  for (const name of REQUIRED_VARS) vi.stubEnv(name, undefined);
}

describe("lazy database initialization", () => {
  beforeEach(() => {
    vi.resetModules(); // fresh env cache + module state per test
    delete g.__ministockPrisma;
  });

  afterEach(async () => {
    await g.__ministockPrisma?.$disconnect();
    delete g.__ministockPrisma;
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
  });

  it("importing the db module needs no configuration and creates no client", async () => {
    clearRuntimeEnv();
    const db = await import("@/server/db");
    expect(typeof db.getDb).toBe("function");
    expect(g.__ministockPrisma).toBeUndefined();
  });

  it("validates configuration on first use and reports variable names only", async () => {
    clearRuntimeEnv();
    vi.stubEnv("DATABASE_URL", "mysql://root:TOPSECRET@db/x");
    const { getDb } = await import("@/server/db");
    let message = "";
    try {
      getDb();
    } catch (error) {
      message = (error as Error).message;
    }
    expect(message).toMatch(/Invalid server environment configuration/);
    expect(message).toMatch(/DATABASE_URL/);
    expect(message).toMatch(/APP_URL/);
    expect(message).not.toContain("TOPSECRET");
    expect(g.__ministockPrisma).toBeUndefined();
  });

  it("creates one client lazily, reuses it, and does not connect before a query", async () => {
    vi.stubEnv("DATABASE_URL", "postgresql://nobody:nothing@127.0.0.1:1/none");
    vi.stubEnv("APP_URL", "http://localhost:3000");
    vi.stubEnv("CRON_SECRET", "x".repeat(16));
    const { getDb } = await import("@/server/db");

    const first = getDb(); // port 1 is unreachable: this would throw if it connected eagerly
    const second = getDb();
    expect(second).toBe(first);
    expect(g.__ministockPrisma).toBe(first);
  });
});

describe("health endpoint without a reachable database", () => {
  afterEach(async () => {
    await g.__ministockPrisma?.$disconnect();
    delete g.__ministockPrisma;
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
  });

  it("imports without configuration", async () => {
    vi.resetModules();
    clearRuntimeEnv();
    const route = await import("@/app/api/health/route");
    expect(typeof route.GET).toBe("function");
  });

  it("returns 503 with a generic body and logs only safe diagnostics", async () => {
    vi.resetModules();
    delete g.__ministockPrisma;
    const secretPassword = "Sup3rSecretDbPassw0rd";
    vi.stubEnv("DATABASE_URL", `postgresql://ministock:${secretPassword}@127.0.0.1:1/ministock`);
    vi.stubEnv("APP_URL", "http://localhost:3000");
    vi.stubEnv("CRON_SECRET", "x".repeat(16));
    const logged: unknown[][] = [];
    vi.spyOn(console, "error").mockImplementation((...args: unknown[]) => {
      logged.push(args);
    });

    const { GET } = await import("@/app/api/health/route");
    const response = await GET(new Request("http://localhost:3000/api/health"), undefined);
    const text = await response.text();

    expect(response.status).toBe(503);
    expect(JSON.parse(text)).toEqual({
      error: { code: "DATABASE_UNAVAILABLE", message: "Database is unavailable." },
    });
    expect(response.headers.get("cache-control")).toBe("no-store");
    for (const forbidden of [secretPassword, "127.0.0.1", "postgresql://", "SELECT"]) {
      expect(text).not.toContain(forbidden);
      expect(JSON.stringify(logged)).not.toContain(forbidden);
    }
    expect(logged).toHaveLength(1);
    expect(logged[0]?.[0]).toBe("[health]");
  });
});
