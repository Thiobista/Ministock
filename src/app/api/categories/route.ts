import { categoryCreateSchema, categoryListQuerySchema } from "@/lib/validation/inventory";
import { apiRoute } from "@/server/http/api-route";
import { readJsonBody } from "@/server/http/body";
import { readQuery } from "@/server/http/query";
import { jsonData } from "@/server/http/responses";
import { createCategory, listCategories } from "@/server/inventory/categories";

/** GET /api/categories?q=&status=active|archived|all&page=&pageSize= */
export const GET = apiRoute({ auth: "admin" }, async ({ request }) => {
  return jsonData(await listCategories(readQuery(request, categoryListQuerySchema)));
});

/** POST /api/categories { name, description? } */
export const POST = apiRoute({ auth: "admin" }, async ({ request }) => {
  const input = await readJsonBody(request, categoryCreateSchema);
  return jsonData(await createCategory(input), { status: 201 });
});
