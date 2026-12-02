import "server-only";
import type { PrismaClient } from "@/generated/prisma/client";
import { getEnv } from "@/lib/env";
import { createPrismaClient } from "@/server/prisma-client";

export type Db = PrismaClient;

/**
 * Lazily created, process-wide PrismaClient.
 *
 * - Importing this module has no side effects: no env validation, no client,
 *   no connection. `next build` can therefore import routes without secrets.
 * - The first `getDb()` call validates runtime configuration (throws a
 *   descriptive error naming invalid variables) and creates the client.
 *   PrismaClient itself connects on the first query.
 * - The instance is kept on globalThis so Next.js dev hot reload (which
 *   re-evaluates modules) reuses it instead of opening new connection pools.
 *   In production this is simply a per-process singleton.
 */
const globalForPrisma = globalThis as typeof globalThis & {
  __ministockPrisma?: PrismaClient;
};

export function getDb(): Db {
  globalForPrisma.__ministockPrisma ??= createPrismaClient(getEnv().DATABASE_URL);
  return globalForPrisma.__ministockPrisma;
}
