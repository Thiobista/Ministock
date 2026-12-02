import { supplierUpdateSchema } from "@/lib/validation/inventory";
import { apiRoute } from "@/server/http/api-route";
import { readJsonBody } from "@/server/http/body";
import { readIdParam } from "@/server/http/query";
import { jsonData } from "@/server/http/responses";
import { getSupplier, updateSupplier } from "@/server/inventory/suppliers";

type Ctx = RouteContext<"/api/suppliers/[id]">;

export const GET = apiRoute({ auth: "admin" }, async (_ctx, { params }: Ctx) => {
  return jsonData(await getSupplier(await readIdParam(params, "Supplier")));
});

/** PATCH /api/suppliers/:id. Suppliers are archived, never deleted (no DELETE). */
export const PATCH = apiRoute({ auth: "admin" }, async ({ request }, { params }: Ctx) => {
  const id = await readIdParam(params, "Supplier");
  const input = await readJsonBody(request, supplierUpdateSchema);
  return jsonData(await updateSupplier(id, input));
});
