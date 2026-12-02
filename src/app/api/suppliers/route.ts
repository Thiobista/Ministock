import { supplierCreateSchema, supplierListQuerySchema } from "@/lib/validation/inventory";
import { apiRoute } from "@/server/http/api-route";
import { readJsonBody } from "@/server/http/body";
import { readQuery } from "@/server/http/query";
import { jsonData } from "@/server/http/responses";
import { createSupplier, listSuppliers } from "@/server/inventory/suppliers";

/** GET /api/suppliers?q=&status=&page=&pageSize= */
export const GET = apiRoute({ auth: "admin" }, async ({ request }) => {
  return jsonData(await listSuppliers(readQuery(request, supplierListQuerySchema)));
});

/** POST /api/suppliers { name, contactPerson?, phone?, email?, address?, notes? } */
export const POST = apiRoute({ auth: "admin" }, async ({ request }) => {
  const input = await readJsonBody(request, supplierCreateSchema);
  return jsonData(await createSupplier(input), { status: 201 });
});
