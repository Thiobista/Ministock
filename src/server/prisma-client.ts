import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "@/generated/prisma/client";

/**
 * Builds a PrismaClient on the node-postgres driver adapter (Prisma 7).
 *
 * Deliberately free of `server-only` and of env access so standalone scripts
 * (seed, tests) can create their own client with an explicit URL. Application
 * code must use `getDb()` from `@/server/db` instead.
 */
export function createPrismaClient(connectionString: string): PrismaClient {
  const adapter = new PrismaPg({ connectionString });
  return new PrismaClient({ adapter });
}
