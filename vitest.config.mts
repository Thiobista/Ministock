import path from "node:path";
import { defineConfig } from "vitest/config";

export default defineConfig({
  resolve: {
    alias: {
      "@": path.resolve(import.meta.dirname, "src"),
      // `server-only` throws outside React Server Components; tests run in
      // plain Node, so resolve it to the package's own no-op entry.
      "server-only": path.resolve(import.meta.dirname, "node_modules/server-only/empty.js"),
    },
  },
  test: {
    environment: "node",
    setupFiles: ["tests/setup/next-request-scope.ts"],
    projects: [
      {
        extends: true,
        test: {
          name: "unit",
          include: ["tests/unit/**/*.test.ts"],
          // Some tests import route modules (and the large generated Prisma
          // client); a cold transform cache can exceed the 5 s default.
          testTimeout: 30_000,
        },
      },
      {
        extends: true,
        test: {
          name: "integration",
          include: ["tests/integration/**/*.test.ts"],
          // Real PostgreSQL database from DATABASE_URL_TEST (must end in _test).
          globalSetup: ["tests/integration/global-setup.ts"],
          setupFiles: ["tests/setup/next-request-scope.ts", "tests/integration/setup-env.ts"],
          // Files share one database: run them one at a time.
          fileParallelism: false,
          testTimeout: 30_000,
          hookTimeout: 60_000,
        },
      },
    ],
  },
});
