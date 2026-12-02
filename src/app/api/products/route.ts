import { productCreateSchema, productListQuerySchema } from "@/lib/validation/inventory";
import { apiRoute } from "@/server/http/api-route";
import { readJsonBody } from "@/server/http/body";
import { readQuery } from "@/server/http/query";
import { jsonData } from "@/server/http/responses";
import { createProduct, listProducts } from "@/server/inventory/products";

/** GET /api/products?q=&categoryId=&stock=all|in|low|out&status=&sort=&page=&pageSize= */
export const GET = apiRoute({ auth: "admin" }, async ({ request }) => {
  return jsonData(await listProducts(readQuery(request, productListQuerySchema)));
});

/**
 * POST /api/products
 * { name, sku, description?, categoryId, costPrice, sellingPrice, minStockLevel, openingQuantity }
 * Creates the product and its OPENING stock movement atomically.
 */
export const POST = apiRoute({ auth: "admin" }, async ({ request, admin }) => {
  const input = await readJsonBody(request, productCreateSchema);
  return jsonData(await createProduct(input, admin.id), { status: 201 });
});
