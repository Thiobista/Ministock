import { apiRoute } from "@/server/http/api-route";
import { readIdParam } from "@/server/http/query";
import { jsonData } from "@/server/http/responses";
import { getPurchase } from "@/server/transactions/purchases";

type Ctx = RouteContext<"/api/purchases/[id]">;

/**
 * GET /api/purchases/:id: the purchase with its recorded items (historical
 * cost snapshots). Purchases are permanent: there is no PATCH or DELETE.
 */
export const GET = apiRoute({ auth: "admin" }, async (_ctx, { params }: Ctx) => {
  return jsonData(await getPurchase(await readIdParam(params, "Purchase")));
});
