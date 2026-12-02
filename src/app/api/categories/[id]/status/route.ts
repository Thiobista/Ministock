import { statusChangeSchema } from "@/lib/validation/common";
import { apiRoute } from "@/server/http/api-route";
import { readJsonBody } from "@/server/http/body";
import { readIdParam } from "@/server/http/query";
import { jsonData } from "@/server/http/responses";
import { setCategoryActive } from "@/server/inventory/categories";

/** PUT /api/categories/:id/status { isActive }. Deactivation requires no active products. */
export const PUT = apiRoute({ auth: "admin" }, async ({ request }, { params }: RouteContext<"/api/categories/[id]/status">) => {
  const id = await readIdParam(params, "Category");
  const { isActive } = await readJsonBody(request, statusChangeSchema);
  return jsonData(await setCategoryActive(id, isActive));
});
