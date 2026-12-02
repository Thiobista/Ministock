import { saleCreateSchema, saleListQuerySchema } from "@/lib/validation/transactions";
import { apiRoute } from "@/server/http/api-route";
import { readJsonBody } from "@/server/http/body";
import { readQuery } from "@/server/http/query";
import { jsonData } from "@/server/http/responses";
import { createSale, listSales } from "@/server/transactions/sales";

/** GET /api/sales?q=<reference>&from=YYYY-MM-DD&to=YYYY-MM-DD&sort=newest|oldest|total&page=&pageSize= */
export const GET = apiRoute({ auth: "admin" }, async ({ request }) => {
  return jsonData(await listSales(readQuery(request, saleListQuerySchema)));
});

/**
 * POST /api/sales { saleDate, notes?, items: [{ productId, quantity }], clientRequestId }
 * Prices, costs and totals come from the database, never from the request.
 * 201 when recorded; 200 with replayed=true when clientRequestId was already recorded;
 * 422 INSUFFICIENT_STOCK (whole sale rejected) and other validation errors.
 */
export const POST = apiRoute({ auth: "admin" }, async ({ request, admin }) => {
  const input = await readJsonBody(request, saleCreateSchema);
  const result = await createSale(input, admin.id);
  return jsonData(result, { status: result.replayed ? 200 : 201 });
});
