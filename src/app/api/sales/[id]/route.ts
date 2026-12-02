import { apiRoute } from "@/server/http/api-route";
import { readIdParam } from "@/server/http/query";
import { jsonData } from "@/server/http/responses";
import { getSale } from "@/server/transactions/sales";

type Ctx = RouteContext<"/api/sales/[id]">;

/**
 * GET /api/sales/:id: the sale with its recorded items (historical price and
 * cost snapshots). Sales are permanent: there is no PATCH or DELETE.
 */
export const GET = apiRoute({ auth: "admin" }, async (_ctx, { params }: Ctx) => {
  return jsonData(await getSale(await readIdParam(params, "Sale")));
});
