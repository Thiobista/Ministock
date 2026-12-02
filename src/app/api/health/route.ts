import { connection } from "next/server";
import { getDb } from "@/server/db";
import { apiRoute } from "@/server/http/api-route";
import { jsonData, jsonError } from "@/server/http/responses";
import { logSafeError } from "@/server/log";

/**
 * Liveness + database connectivity check. Public on purpose (uptime checks).
 * 200 {"data":{"status":"ok","database":"up"}} when a query succeeds,
 * 503 otherwise. The response never contains configuration or error details;
 * the server log gets only the error name and code.
 */
export const GET = apiRoute({ auth: "public" }, async () => {
  await connection(); // evaluate at request time, never prerender

  try {
    await getDb().$queryRaw`SELECT 1`;
    return jsonData({ status: "ok", database: "up" });
  } catch (error) {
    logSafeError("health", error);
    return jsonError(503, "DATABASE_UNAVAILABLE", "Database is unavailable.");
  }
});
