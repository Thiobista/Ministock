import { statusChangeSchema } from "@/lib/validation/common";
import { apiRoute } from "@/server/http/api-route";
import { readJsonBody } from "@/server/http/body";
import { readIdParam } from "@/server/http/query";
import { jsonData } from "@/server/http/responses";
import { setProductActive } from "@/server/inventory/products";

/** PUT /api/products/:id/status { isActive }: archive or reactivate (needs an active category). */
export const PUT = apiRoute({ auth: "admin" }, async ({ request }, { params }: RouteContext<"/api/products/[id]/status">) => {
  const id = await readIdParam(params, "Product");
  const { isActive } = await readJsonBody(request, statusChangeSchema);
  return jsonData(await setProductActive(id, isActive));
});
