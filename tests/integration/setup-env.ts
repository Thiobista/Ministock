import { config } from "dotenv";
import { afterAll } from "vitest";
import { requireTestDatabaseUrl } from "./test-database";

/**
 * Per-worker environment for integration tests. Points the application's own
 * configuration at the test database, so tests exercise the real code paths
 * (getDb, getEnv, route handlers) rather than mocks.
 */
config({ quiet: true });

export const TEST_APP_ORIGIN = "http://localhost:3000";

process.env.DATABASE_URL = requireTestDatabaseUrl();
process.env.APP_URL = TEST_APP_ORIGIN;
process.env.TRUSTED_PROXY_HOPS = "1";
process.env.CRON_SECRET = "integration-test-cron-secret-0123456789";

afterAll(async () => {
  const { getDb } = await import("@/server/db");
  await getDb().$disconnect();
});
