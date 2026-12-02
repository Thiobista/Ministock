import { spawnSync } from "node:child_process";
import { createRequire } from "node:module";
import { config } from "dotenv";
import { requireTestDatabaseUrl } from "./test-database";

/**
 * Runs once before the integration suite: applies migrations to the test
 * database with `prisma migrate deploy` (non-destructive: it only applies
 * pending migrations and never resets or drops anything).
 */
export default function setup(): void {
  config({ quiet: true });
  const testUrl = requireTestDatabaseUrl();

  const prismaCli = createRequire(import.meta.url).resolve("prisma/build/index.js");
  const result = spawnSync(process.execPath, [prismaCli, "migrate", "deploy"], {
    env: { ...process.env, DATABASE_URL: testUrl },
    encoding: "utf8",
  });
  if (result.status !== 0) {
    // Prisma's output contains host/database names but not passwords.
    throw new Error(`prisma migrate deploy failed for the test database:\n${result.stdout}\n${result.stderr}`);
  }
}
