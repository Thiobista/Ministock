import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { afterAll, describe, expect, it, vi } from "vitest";

/**
 * Guard rail: every API Route Handler must be created with apiRoute(), which
 * forces an explicit auth mode and applies CSRF checks. A plain
 * `export async function POST` would bypass both, so it fails this test.
 */
const API_DIR = path.resolve(import.meta.dirname, "../../src/app/api");
const HTTP_METHODS = ["GET", "HEAD", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"];

function findRouteFiles(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) return findRouteFiles(full);
    return /^route\.(ts|tsx|js)$/.test(entry.name) ? [full] : [];
  });
}

const routeFiles = findRouteFiles(API_DIR);

describe("API route handlers", () => {
  it("exist", () => {
    expect(routeFiles.length).toBeGreaterThan(0);
  });

  it.each(routeFiles.map((file) => [path.relative(API_DIR, file), file]))(
    "%s exports every HTTP method through apiRoute()",
    (_name, file) => {
      const source = readFileSync(file, "utf8");
      const exportedMethods = [...source.matchAll(/export\s+(?:async\s+)?(?:const|function|let|var)\s+([A-Z]+)/g)]
        .map((match) => match[1])
        .filter((name): name is string => !!name && HTTP_METHODS.includes(name));
      expect(exportedMethods.length).toBeGreaterThan(0);

      for (const method of exportedMethods) {
        expect(source).toMatch(new RegExp(`export const ${method} = apiRoute\\(\\{ auth: "(admin|public)" \\}`));
      }
      expect(source).not.toMatch(/export\s+(async\s+)?function\s+(GET|HEAD|POST|PUT|PATCH|DELETE|OPTIONS)\b/);
      expect(source).not.toMatch(/export\s*\{[^}]*\b(GET|POST|PUT|PATCH|DELETE)\b/);
    },
  );

  describe("modules import without runtime configuration (build-safe)", () => {
    afterAll(() => vi.unstubAllEnvs());

    it.each(routeFiles.map((file) => [path.relative(API_DIR, file), file]))("%s", async (_name, file) => {
      vi.resetModules();
      for (const name of ["DATABASE_URL", "APP_URL", "CRON_SECRET"]) vi.stubEnv(name, undefined);
      const mod = (await import(file)) as Record<string, unknown>;
      const handlers = Object.keys(mod).filter((key) => HTTP_METHODS.includes(key));
      expect(handlers.length).toBeGreaterThan(0);
    });
  });
});
