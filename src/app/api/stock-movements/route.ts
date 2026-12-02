import { movementListQuerySchema } from "@/lib/validation/inventory";
import { apiRoute } from "@/server/http/api-route";
import { readQuery } from "@/server/http/query";
import { jsonData } from "@/server/http/responses";
import { listMovements } from "@/server/inventory/stock";

/**
 * GET /api/stock-movements?productId=&type=&page=&pageSize=
 * Read-only: the ledger has no update or delete endpoints (and the database
 * rejects UPDATE/DELETE on movement rows).
 */
export const GET = apiRoute({ auth: "admin" }, async ({ request }) => {
  return jsonData(await listMovements(readQuery(request, movementListQuerySchema)));
});
