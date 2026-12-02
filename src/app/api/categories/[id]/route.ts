import { categoryUpdateSchema } from "@/lib/validation/inventory";
import { apiRoute } from "@/server/http/api-route";
import { readJsonBody } from "@/server/http/body";
import { readIdParam } from "@/server/http/query";
import { jsonData } from "@/server/http/responses";
import { deleteCategory, getCategory, updateCategory } from "@/server/inventory/categories";

type Ctx = RouteContext<"/api/categories/[id]">;

export const GET = apiRoute({ auth: "admin" }, async (_ctx, { params }: Ctx) => {
  return jsonData(await getCategory(await readIdParam(params, "Category")));
});

/** PATCH /api/categories/:id { name?, description? } */
export const PATCH = apiRoute({ auth: "admin" }, async ({ request }, { params }: Ctx) => {
  const id = await readIdParam(params, "Category");
  const input = await readJsonBody(request, categoryUpdateSchema);
  return jsonData(await updateCategory(id, input));
});

/** DELETE /api/categories/:id: only for categories never linked to a product (409 otherwise). */
export const DELETE = apiRoute({ auth: "admin" }, async (_ctx, { params }: Ctx) => {
  await deleteCategory(await readIdParam(params, "Category"));
  return jsonData({ deleted: true });
});
