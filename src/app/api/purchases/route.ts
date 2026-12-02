import { purchaseCreateSchema, purchaseListQuerySchema } from "@/lib/validation/transactions";
import { apiRoute } from "@/server/http/api-route";
import { readJsonBody } from "@/server/http/body";
import { readQuery } from "@/server/http/query";
import { jsonData } from "@/server/http/responses";
import { createPurchase, listPurchases } from "@/server/transactions/purchases";

/** GET /api/purchases?q=<reference>&from=YYYY-MM-DD&to=YYYY-MM-DD&supplierId=&sort=newest|oldest|total&page=&pageSize= */
export const GET = apiRoute({ auth: "admin" }, async ({ request }) => {
  return jsonData(await listPurchases(readQuery(request, purchaseListQuerySchema)));
});

/**
 * POST /api/purchases
 * { supplierId?, purchaseDate, notes?, items: [{ productId, quantity, unitCost }], clientRequestId }
 * Totals are calculated on the server (unknown keys such as totals are rejected).
 * 201 when recorded; 200 with replayed=true when clientRequestId was already recorded;
 * 422 for invalid input, unknown/archived supplier or product.
 */
export const POST = apiRoute({ auth: "admin" }, async ({ request, admin }) => {
  const input = await readJsonBody(request, purchaseCreateSchema);
  const result = await createPurchase(input, admin.id);
  return jsonData(result, { status: result.replayed ? 200 : 201 });
});
