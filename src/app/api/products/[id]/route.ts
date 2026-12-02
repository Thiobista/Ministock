import { productUpdateSchema } from "@/lib/validation/inventory";
import { apiRoute } from "@/server/http/api-route";
import { readJsonBody } from "@/server/http/body";
import { notFound } from "@/server/http/errors";
import { readIdParam } from "@/server/http/query";
import { jsonData } from "@/server/http/responses";
import { getProduct, updateProduct } from "@/server/inventory/products";

type Ctx = RouteContext<"/api/products/[id]">;

export const GET = apiRoute({ auth: "admin" }, async (_ctx, { params }: Ctx) => {
  const product = await getProduct(await readIdParam(params, "Product"));
  if (!product) throw notFound("Product");
  return jsonData(product);
});

/**
 * PATCH /api/products/:id { name?, sku?, description?, categoryId?, costPrice?, sellingPrice?, minStockLevel? }
 * Quantity is rejected here (422): use POST /api/products/:id/stock-movements.
 * No DELETE: products are archived via /status.
 */
export const PATCH = apiRoute({ auth: "admin" }, async ({ request }, { params }: Ctx) => {
  const id = await readIdParam(params, "Product");
  const input = await readJsonBody(request, productUpdateSchema);
  return jsonData(await updateProduct(id, input));
});
