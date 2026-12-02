import { statusChangeSchema } from "@/lib/validation/common";
import { apiRoute } from "@/server/http/api-route";
import { readJsonBody } from "@/server/http/body";
import { readIdParam } from "@/server/http/query";
import { jsonData } from "@/server/http/responses";
import { setSupplierActive } from "@/server/inventory/suppliers";

/** PUT /api/suppliers/:id/status { isActive } */
export const PUT = apiRoute({ auth: "admin" }, async ({ request }, { params }: RouteContext<"/api/suppliers/[id]/status">) => {
  const id = await readIdParam(params, "Supplier");
  const { isActive } = await readJsonBody(request, statusChangeSchema);
  return jsonData(await setSupplierActive(id, isActive));
});
