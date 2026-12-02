import { apiRoute } from "@/server/http/api-route";
import { readIdParam } from "@/server/http/query";
import { jsonData } from "@/server/http/responses";
import { getMovement } from "@/server/inventory/stock";

/** GET /api/stock-movements/:id */
export const GET = apiRoute({ auth: "admin" }, async (_ctx, { params }: RouteContext<"/api/stock-movements/[id]">) => {
  return jsonData(await getMovement(await readIdParam(params, "Stock movement")));
});
