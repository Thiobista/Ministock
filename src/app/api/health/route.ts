import { connection } from "next/server";
import { prisma } from "@/server/db";

/**
 * Liveness + database connectivity check. Public on purpose (used by
 * uptime checks); returns no configuration or data.
 */
export async function GET() {
  await connection(); // always evaluate at request time, never prerender

  try {
    await prisma.$queryRaw`SELECT 1`;
    return Response.json({ status: "ok", database: "up" });
  } catch (error) {
    console.error("[health] database check failed", error);
    return Response.json({ status: "error", database: "down" }, { status: 503 });
  }
}
