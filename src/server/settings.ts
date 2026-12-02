import "server-only";
import type { Setting } from "@/generated/prisma/client";
import { getDb } from "@/server/db";

export const SETTINGS_ID = 1;

/** The singleton settings row, or null if the database has not been seeded. */
export async function getSettings(): Promise<Setting | null> {
  return getDb().setting.findUnique({ where: { id: SETTINGS_ID } });
}
